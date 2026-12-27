import { resolve } from 'node:path';
import { z } from 'zod';
import { isKnownAiModel } from '../domain/ai-cost';

/**
 * 환경 변수 검증. 잘못된 값이면 부팅 자체를 실패시켜 운영 중 오동작을 막는다(NFR-05).
 * 비밀 값은 로그에 남기지 않는다(NFR-04).
 */
const boolFromString = z
  .enum(['true', 'false', ''])
  .optional()
  .transform((v) => (v === '' || v === undefined ? undefined : v === 'true'));

/** 비어 있으면(docker compose 의 `${VAR:-}`) 기본값을 쓴다 */
const emptyAsUndefined = (v: unknown) => (v === '' ? undefined : v);

/** 공급자가 받는 effort 값 (DEC-108). 기본 low 로 시작하고 평가에서 조정한다 */
export const AI_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_TTL_DAYS: z.coerce.number().int().positive().max(90).default(7),
  KAKAO_CLIENT_ID: z.string().min(1),
  KAKAO_CLIENT_SECRET: z.string().optional().default(''),
  KAKAO_REDIRECT_URI: z.string().url(),
  WEB_ORIGIN: z.string().url(),
  COOKIE_SECURE: boolFromString,
  /** 개발·테스트용 로그인(GET /auth/dev). production 에서는 켤 수 없다 */
  DEV_LOGIN_ENABLED: boolFromString,
  /**
   * 체험 계정 (DEC-113): 로그인 없이 예시 데이터가 든 일회용 계정을 만들어 준다(POST /auth/demo).
   * 운영에서도 켤 수 있다. 꺼져 있으면 라우트가 없는 것처럼 404
   */
  DEMO_ENABLED: boolFromString,
  /** 체험 계정이 살아 있는 시간. 지나면 요청을 거부하고 다음 정리 작업이 지운다 */
  DEMO_TTL_HOURS: z.preprocess(
    emptyAsUndefined,
    z.coerce.number().int().min(1).max(168).default(24),
  ),
  /** 동시에 살아 있을 수 있는 체험 계정 수. 넘으면 새로 만들지 않는다 */
  DEMO_MAX_ACTIVE: z.preprocess(emptyAsUndefined, z.coerce.number().int().min(0).default(100)),
  /** Web Push VAPID 키(base64url, DEC-072·074). 비어 있으면 푸시 기능이 꺼진다. 개인키는 비밀 */
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  /** 푸시 서비스가 연락할 주소. mailto: 또는 https: (RFC 8292) */
  VAPID_SUBJECT: z.string().optional().default(''),
  /** 알림 스케줄러(매분 판정·발송). 켜려면 VAPID 3개가 모두 있어야 한다 */
  NOTIFICATIONS_ENABLED: boolFromString,
  /** 식사 사진 저장 폴더 (DEC-069·086). 상대 경로는 실행 위치 기준. 운영은 VM 폴더를 연결한 볼륨 */
  PHOTOS_DIR: z
    .string()
    .optional()
    .transform((v) => v || './data/photos'),
  /** Anthropic API 키 (단계 6 식사 사진 AI 추정, DEC-108). 비어 있으면 AI 기능이 꺼진다. 비밀 */
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  /** 추정에 쓰는 모델. 단가표(domain/ai-cost)에 있는 것만 받는다 */
  AI_MEAL_MODEL: z.preprocess(emptyAsUndefined, z.string().default('claude-opus-5-5')),
  AI_MEAL_EFFORT: z.preprocess(emptyAsUndefined, z.enum(AI_EFFORTS).default('low')),
  /** 서버 전체의 한 달(Asia/Seoul) AI 지출 상한, USD. 예약 포함해서 넘지 못한다 */
  AI_MONTHLY_BUDGET_USD: z.preprocess(emptyAsUndefined, z.coerce.number().min(0).default(30)),
  /** 사용자 한 명의 하루 AI 호출 상한(사용자 시간대) */
  AI_DAILY_LIMIT_PER_USER: z.preprocess(
    emptyAsUndefined,
    z.coerce.number().int().min(0).default(20),
  ),
  /** 공급자 호출 한 번의 제한 시간(ms). 재시도는 하지 않는다 */
  AI_TIMEOUT_MS: z.preprocess(
    emptyAsUndefined,
    z.coerce.number().int().min(1000).max(300_000).default(60_000),
  ),
});

export type Env = z.infer<typeof schema> & {
  cookieSecure: boolean;
  devLoginEnabled: boolean;
  demoEnabled: boolean;
  /** VAPID 3개가 모두 유효하면 true */
  pushEnabled: boolean;
  notificationsEnabled: boolean;
  /** PHOTOS_DIR 의 절대 경로 */
  photosDir: string;
  /** ANTHROPIC_API_KEY 가 있으면 true */
  aiEnabled: boolean;
};

/** base64url 로 인코딩된 바이트 길이 검사 (P-256 공개키 65바이트, 개인키 32바이트) */
function base64urlBytes(s: string): number | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  return Buffer.from(s, 'base64url').length;
}

function checkVapid(env: z.infer<typeof schema>): boolean {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: sub } = env;
  if (!pub && !priv && !sub) return false;
  if (!pub || !priv || !sub) {
    throw new Error(
      'Invalid environment: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT must be set together',
    );
  }
  if (base64urlBytes(pub) !== 65)
    throw new Error('Invalid environment: VAPID_PUBLIC_KEY must be a base64url P-256 public key');
  if (base64urlBytes(priv) !== 32)
    throw new Error('Invalid environment: VAPID_PRIVATE_KEY must be a base64url P-256 private key');
  if (!sub.startsWith('mailto:') && !sub.startsWith('https://'))
    throw new Error('Invalid environment: VAPID_SUBJECT must start with mailto: or https://');
  return true;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && env.DEV_LOGIN_ENABLED) {
    throw new Error('Invalid environment: DEV_LOGIN_ENABLED must not be set in production');
  }
  const pushEnabled = checkVapid(env);
  if (env.NOTIFICATIONS_ENABLED && !pushEnabled) {
    throw new Error('Invalid environment: NOTIFICATIONS_ENABLED requires VAPID keys');
  }
  // 단가표에 없는 모델로는 비용을 계산할 수 없다. 예산 없이 도는 것보다 뜨지 않는 편이 낫다 (DEC-108)
  if (!isKnownAiModel(env.AI_MEAL_MODEL)) {
    throw new Error('Invalid environment: AI_MEAL_MODEL is not in the price table');
  }
  // WEB_ORIGIN은 오리진만 남긴다(경로·슬래시 제거) → Origin 헤더와 그대로 비교
  const webOrigin = new URL(env.WEB_ORIGIN).origin;
  return {
    ...env,
    WEB_ORIGIN: webOrigin,
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    devLoginEnabled: env.DEV_LOGIN_ENABLED ?? false,
    demoEnabled: env.DEMO_ENABLED ?? false,
    pushEnabled,
    notificationsEnabled: env.NOTIFICATIONS_ENABLED ?? false,
    photosDir: resolve(env.PHOTOS_DIR),
    aiEnabled: env.ANTHROPIC_API_KEY !== '',
  };
}

/** DI 토큰 */
export const ENV = Symbol('ENV');
