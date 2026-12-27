/**
 * @diet/shared — 웹·API가 공유하는 상수와 순수 함수.
 * 업무 규칙(재고·식단 계산)은 여기 두지 않는다(NFR-07). API 응답 타입은 OpenAPI 산출물에서 생성한다(D-05).
 */

/** API 접두사 (api.md §0) */
export const API_PREFIX = '/api/v1';

/** 사용자 기본 시간대 (NFR-02, D-21) */
export const DEFAULT_TIMEZONE = 'Asia/Seoul';

/** 인증 쿠키 이름 (D-07) */
export const SESSION_COOKIE = 'session';

/** 식사 사진 상한 (DEC-069·086): 올리는 파일 10 MB, 사용자당 하루 10장, 기록 1건당 5장, 보관 7~30일 */
export const PHOTO_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PHOTO_MAX_PER_DAY = 10;
/** 지운 사진까지 센 하루 올리기 횟수 상한: 올리고 지우기를 되풀이해 서버에 변환을 시키는 것을 막는다 (DEC-089) */
export const PHOTO_MAX_UPLOADS_PER_DAY = 30;
export const PHOTO_MAX_PER_RECORD = 5;
export const PHOTO_MAX_RETENTION_DAYS = 30;
export const PHOTO_MIN_RETENTION_DAYS = 7;
/** 보관하는 보기용 사진의 긴 변(px). 웹은 올리기 전에 이 크기로 줄여 보낸다 (DEC-088) */
export const PHOTO_VIEW_PX = 1600;

/** 끼니 공유 (sharing-plan, DEC-066·090) */
export const SHARE_VISIBILITIES = ['private', 'friends'] as const;
export type ShareVisibility = (typeof SHARE_VISIBILITIES)[number];
/** 초대 링크: 7일 뒤 만료, 1회 사용, 한 사람이 동시에 살려 둘 수 있는 링크 5개 */
export const FRIEND_INVITE_TTL_DAYS = 7;
export const FRIEND_INVITE_MAX_ACTIVE = 5;
/** 친구 수 상한 (친구 목록이 친구마다 오늘 요약을 계산한다) */
export const FRIEND_MAX = 50;
/** 끼니 반응 이모지 (DEC-092, 👎 는 DEC-102). 한 사람이 기록당 1개. 배열 순서가 화면 순서다 */
export const REACTION_EMOJIS = ['👍', '👎', '🔥', '😋', '👏', '💪', '❤️'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];
/** 끼니 댓글: 500자, 기록 하나에 100개까지(목록을 나누지 않고 한 번에 준다) */
export const COMMENT_MAX_LENGTH = 500;
export const COMMENT_MAX_PER_RECORD = 100;

/** 식사 슬롯 5종, 하루 순서대로 (api.md §0). 추가 간식은 EXTRA_SLOT (D-10) */
/** 하루 끼니(extra 제외). 사용자가 설정에서 쓰는 끼니를 고른다 (D-18) */
export const MEAL_SLOTS = [
  'breakfast',
  'lunch',
  'afternoon_snack',
  'dinner',
  'evening_snack',
] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];
export const EXTRA_SLOT = 'extra' as const;
export type AnySlot = MealSlot | typeof EXTRA_SLOT;

export const SLOT_LABELS: Record<AnySlot, string> = {
  breakfast: '아침',
  lunch: '점심',
  afternoon_snack: '오후 간식',
  dinner: '저녁',
  evening_snack: '저녁 간식',
  extra: '추가 간식',
};

/** 재고·섭취·영양 기준 단위 (D-02, D-11) */
/**
 * 끼니 알림을 켤 때 시각이 비어 있으면 채우는 제안 시각(하루 중 분, 사용자 시간대). 사용자가 바꾼다 (DEC-077)
 */
export const SUGGESTED_NOTIFY_MINUTES: Record<MealSlot, number> = {
  breakfast: 8 * 60,
  lunch: 12 * 60,
  afternoon_snack: 15 * 60 + 30,
  dinner: 18 * 60 + 30,
  evening_snack: 21 * 60,
};

export const STOCK_UNITS = ['g', 'ml', 'ea'] as const;
export type StockUnit = (typeof STOCK_UNITS)[number];

/** 계획 유형은 둘뿐 (D-19). '외부 식사 예정' 은 자유 끼니에 합쳐졌다 */
export const PLAN_TYPES = ['template', 'none'] as const;
export type PlanType = (typeof PLAN_TYPES)[number];
export const PLAN_TYPE_LABELS: Record<PlanType, string> = {
  template: '식단',
  none: '자유 끼니',
};

export const MEAL_STATUSES = ['unrecorded', 'eaten', 'skipped'] as const;
export type MealStatus = (typeof MEAL_STATUSES)[number];
export const MEAL_STATUS_LABELS: Record<MealStatus, string> = {
  unrecorded: '미기록',
  eaten: '먹었음',
  skipped: '안 먹음',
};

export const MEAL_KINDS = ['home', 'outside'] as const;
export type MealKind = (typeof MEAL_KINDS)[number];
/** home = 내 식품(재고 차감), outside = 식단 외 식사(배달·외식·본가 집밥처럼 내 식품을 안 쓴 식사, D-19) */
export const MEAL_KIND_LABELS: Record<MealKind, string> = {
  home: '내 식품',
  outside: '식단 외 식사',
};

export const NUTRITION_SOURCES = ['label', 'manual_estimate', 'ai_estimate'] as const;
export type NutritionSource = (typeof NUTRITION_SOURCES)[number];
export const NUTRITION_SOURCE_LABELS: Record<NutritionSource | 'backfill', string> = {
  label: '포장 표시값',
  manual_estimate: '직접 입력 추정',
  ai_estimate: 'AI 추정',
  backfill: '사후 보완',
};

export const PURCHASE_STATUSES = ['ordered', 'received', 'cancelled'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];
export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  ordered: '배송 중',
  received: '받았음',
  cancelled: '취소',
};

/** ISO 요일 1=월 … 7=일 (요구사항 §7-7) */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  1: '월',
  2: '화',
  3: '수',
  4: '목',
  5: '금',
  6: '토',
  7: '일',
};

/** 닉네임 길이 제한 (FR-01 최소 프로필) */
export const NICKNAME_MAX_LENGTH = 30;
/** 상태 메시지 길이 (DEC-104). 한 줄 */
export const STATUS_MESSAGE_MAX_LENGTH = 60;
/** 프로필 사진 (DEC-104): 보기용 긴 변, 썸네일 한 변(정사각), 하루 바꾸기 횟수 */
export const AVATAR_VIEW_PX = 800;
export const AVATAR_THUMB_PX = 160;
export const AVATAR_MAX_CHANGES_PER_DAY = 10;
export const NAME_MAX_LENGTH = 100;
/** 식단 외 식사 한 끼의 메뉴 줄 상한 (DEC-103) */
export const OUTSIDE_ITEMS_MAX = 20;
/** 메뉴 한 줄의 열량(kcal)·탄단지(g) 상한. 오타로 DB 자릿수를 넘기지 않게 막는다 */
export const OUTSIDE_NUTRITION_MAX = 100000;
export const NOTE_MAX_LENGTH = 500;

/**
 * 식사 사진 AI 추정 (단계 6, DEC-106~108).
 * 메뉴 줄의 출처: 없으면(null) 직접 입력, ai_estimate 는 AI 초안으로 채운 줄. 화면에는 표시하지 않는다.
 */
export const OUTSIDE_ITEM_SOURCES = ['ai_estimate'] as const;
export type OutsideItemSource = (typeof OUTSIDE_ITEM_SOURCES)[number];
/** 한 번의 추정에 보내는 사진 수 상한(기록당 사진 상한과 같다)과 '다시 추정' 힌트 길이 */
export const AI_ESTIMATE_MAX_PHOTOS = PHOTO_MAX_PER_RECORD;
export const AI_HINT_MAX_LENGTH = 200;

/** 멱등성 키 헤더 (api.md §0) */
export const IDEMPOTENCY_HEADER = 'idempotency-key';

/**
 * API 오류 코드 (DEC-079, api.md §0). 오류 본문은 `{ statusCode, code, message, fields? }`.
 * `message` 는 개발자용 영어이고 화면에 내지 않는다. 화면 문구는 웹 `error-messages.ts` 가 code 로 고른다.
 * 코드를 더하면 웹 문구 표가 타입 오류로 누락을 알려 준다.
 */
export const ERROR_CODES = [
  // 상태별 기본 (code 를 따로 주지 않은 예외)
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION_FAILED',
  'PAYLOAD_TOO_LARGE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL',
  // 공통
  'CSRF_REJECTED',
  'IDEMPOTENCY_KEY_REUSED',
  'FUTURE_DATE',
  // 식품·영양·재고
  'UNIT_LABEL_REQUIRED',
  'UNIT_NOT_ALLOWED',
  'STOCK_UNIT_LOCKED',
  'UNIT_SETTINGS_IN_USE',
  'PRODUCT_ARCHIVED',
  'PRODUCT_IN_TEMPLATE',
  'PRODUCT_NOT_STOCK_TRACKED',
  'NUTRITION_MISSING',
  'PURCHASE_NOT_ORDERED',
  // 식단·식단표
  'TEMPLATE_REQUIRED',
  'TEMPLATE_ARCHIVED',
  'TEMPLATE_IN_PLAN',
  // 식사 기록·하루 완료
  'RECORD_CONFLICT',
  'EMPTY_HOME_MEAL',
  'OUTSIDE_MENU_REQUIRED',
  'QUANTITY_REQUIRED',
  'DAY_HAS_UNRECORDED',
  'BEFORE_SIGNUP',
  // 식사 사진 (EXT-02a)
  'PHOTO_UNSUPPORTED',
  'PHOTO_DAILY_LIMIT',
  'PHOTO_RECORD_LIMIT',
  'PHOTO_RECORD_NOT_EATEN',
  'PHOTO_STORAGE_FULL',
  // AI 추정 (단계 6, DEC-106~108)
  'AI_UNAVAILABLE',
  'AI_CONSENT_REQUIRED',
  'AI_DAILY_LIMIT',
  'AI_BUDGET_EXCEEDED',
  'AI_UPSTREAM',
  'MEAL_PHOTO_UNREADABLE',
  // 끼니 공유 (DEC-066·090)
  'FRIEND_INVITE_OWN',
  'FRIEND_ALREADY',
  'FRIEND_INVITE_LIMIT',
  'FRIEND_LIMIT',
  'COMMENT_LIMIT',
  // 체중
  'WEIGHT_EXISTS',
  // 알림
  'NOTIFY_TIME_REQUIRED',
  'PUSH_ENDPOINT_INVALID',
  'PUSH_NOT_CONFIGURED',
  // 체험 계정 (DEC-113)
  'DEMO_NOT_ALLOWED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);
}

/** 상태 코드만 있을 때의 기본 code */
export function defaultErrorCode(status: number): ErrorCode {
  if (status === 401) return 'UNAUTHENTICATED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 413) return 'PAYLOAD_TOO_LARGE';
  if (status === 422) return 'VALIDATION_FAILED';
  if (status === 503) return 'SERVICE_UNAVAILABLE';
  if (status >= 400 && status < 500) return 'BAD_REQUEST';
  return 'INTERNAL';
}

/** YYYY-MM-DD */
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 달력에 존재하는 YYYY-MM-DD 인지 검사한다. */
export function isValidDateString(s: string): boolean {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** IANA 시간대 문자열인지 검사한다. 런타임의 ICU 데이터를 기준으로 한다. */
export function isValidTimezone(tz: string): boolean {
  if (typeof tz !== 'string' || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** 주어진 시간대의 오늘 날짜(YYYY-MM-DD). 서버 UTC 와 사용자 날짜 경계를 구분한다(NFR-02). */
export function todayIn(tz: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 표시용 수량. 소수 3자리까지, 뒤 0 제거. 화면에서만 반올림한다(NFR-02). */
export function formatQuantity(n: number | null | undefined, digits = 3): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–';
  return Number(n.toFixed(digits)).toString();
}

/** 식품의 표시 단위: g/ml 는 그대로, ea 는 unit_label(팩·개·통) (D-11) */
export function displayUnit(p: { stockUnit: StockUnit; unitLabel: string | null }): string {
  return p.stockUnit === 'ea' ? (p.unitLabel ?? '개') : p.stockUnit;
}
