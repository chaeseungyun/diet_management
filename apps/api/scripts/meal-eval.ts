/**
 * 식사 사진 AI 추정의 연결 확인과 평가 (단계 6a, DEC-107·108). 실제 AI 를 부르므로 크레딧이 든다.
 *
 *   pnpm --filter @diet/api ai:smoke              연결 확인: 글만 1번 + 음식 없는 그림 1번 (몇 센트)
 *   pnpm --filter @diet/api eval:meal             평가 계획만 출력 (호출 없음: 샘플 수·설정·최대 비용)
 *   pnpm --filter @diet/api eval:meal -- --yes    평가 실행
 *
 * 평가 샘플은 `apps/api/eval/meals/` 에 둔다(gitignore, 커밋하지 않는다):
 *   bibimbap.jpg                 사진 (jpg·jpeg·png·webp)
 *   bibimbap.json                { "kcal": 620, "carbG": 95, "proteinG": 22, "fatG": 15, "hint": "선택" }
 * json 의 값은 저울로 잰 그 끼니 전체의 값이다. kcal 만 있어도 되고 모르는 칸은 뺀다.
 * 결과는 `apps/api/eval/meals/results/<시각>.json` 에 남는다.
 *
 * 설정을 바꾸려면: --configs claude-opus-5-5:low,claude-opus-5-5:medium,claude-haiku-5-5:medium
 * 키는 apps/api/.env 의 ANTHROPIC_API_KEY 를 쓰며 출력하지 않는다.
 */
import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { PHOTO_VIEW_PX } from '@diet/shared';
import { AnthropicMealEstimator } from '../src/ai/anthropic-meal-estimator';
import { mealEstimateTexts } from '../src/ai/meal-estimate-prompt';
import {
  MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
  type MealEstimateInput,
  type MealEstimatePhoto,
  type MealEstimateResult,
} from '../src/ai/meal-estimator';
import { AI_EFFORTS, loadEnv, type AiEffort, type Env } from '../src/config/env';
import { costUsd, isKnownAiModel, upperBoundUsd } from '../src/domain/ai-cost';
import { normalizeEstimate, type EstimatedItem } from '../src/domain/meal-estimate';

const SAMPLES_DIR = resolve(__dirname, '../eval/meals');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const NUTRIENTS = ['kcal', 'carbG', 'proteinG', 'fatG'] as const;
type Nutrient = (typeof NUTRIENTS)[number];
type Totals = Record<Nutrient, number | null>;
type Config = { model: string; effort: AiEffort };

const DEFAULT_CONFIGS = 'claude-opus-5-5:low,claude-opus-5-5:medium,claude-haiku-5-5:medium';

/** 앱의 보관본과 같은 변환(긴 변 1600 px, JPEG 80, 방향 굽기). `PhotosService` 와 맞춰 둔다 */
async function toStoredCopy(input: Buffer): Promise<MealEstimatePhoto> {
  const out = await sharp(input)
    .rotate()
    .resize(PHOTO_VIEW_PX, PHOTO_VIEW_PX, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}

function totals(items: EstimatedItem[]): Totals {
  const sum = (k: Nutrient): number | null =>
    // 한 줄이라도 미상이면 합계도 미상이다(null 은 0 이 아니다)
    items.length > 0 && items.every((i) => i[k] !== null)
      ? items.reduce((s, i) => s + (i[k] as number), 0)
      : null;
  return { kcal: sum('kcal'), carbG: sum('carbG'), proteinG: sum('proteinG'), fatG: sum('fatG') };
}

function parseConfigs(raw: string): Config[] {
  return raw.split(',').map((part) => {
    const [model, effort] = part.trim().split(':');
    if (!model || !isKnownAiModel(model)) throw new Error(`unknown model in --configs: ${model}`);
    if (!AI_EFFORTS.includes(effort as AiEffort)) {
      throw new Error(`unknown effort in --configs: ${effort}`);
    }
    return { model, effort: effort as AiEffort };
  });
}

function estimatorFor(env: Env, c: Config): AnthropicMealEstimator {
  return new AnthropicMealEstimator({ ...env, AI_MEAL_MODEL: c.model, AI_MEAL_EFFORT: c.effort });
}

const bound = (model: string, input: MealEstimateInput): number =>
  upperBoundUsd(model, {
    photos: input.photos,
    texts: mealEstimateTexts(input),
    maxOutputTokens: MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
  });

async function call(env: Env, c: Config, input: MealEstimateInput) {
  const started = Date.now();
  const result: MealEstimateResult = await estimatorFor(env, c).estimate(input);
  const ms = Date.now() - started;
  const usd = result.usage ? costUsd(c.model, result.usage) : null;
  return { result, ms, usd };
}

const fmt = (n: number | null, digits = 0): string => (n === null ? '-' : n.toFixed(digits));

/** 연결 확인: 키·모델·구조화 출력·사진 입력이 되는지와 실제 토큰 수가 예약 상한 아래인지 본다 */
async function smoke(env: Env): Promise<void> {
  const c: Config = { model: env.AI_MEAL_MODEL, effort: env.AI_MEAL_EFFORT };
  const blank = await toStoredCopy(
    await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#8899aa' } })
      .jpeg()
      .toBuffer(),
  );
  const cases: { label: string; input: MealEstimateInput }[] = [
    { label: '글만', input: { photos: [], hint: '김치찌개 1인분이랑 공깃밥 한 공기' } },
    { label: '음식 없는 그림', input: { photos: [blank] } },
  ];
  console.log(`model=${c.model} effort=${c.effort} timeout=${env.AI_TIMEOUT_MS}ms`);
  for (const { label, input } of cases) {
    const reserved = bound(c.model, input);
    const { result, ms, usd } = await call(env, c, input);
    console.log(`\n[${label}] ${ms}ms`);
    if (result.kind === 'failed') {
      console.log(`  실패: ${result.reason} (${result.detail})`);
    } else {
      const items = normalizeEstimate(result.estimate);
      console.log(`  foodFound=${result.estimate.foodFound} 줄=${items.length}`);
      for (const i of items) {
        console.log(
          `  - ${i.name}: ${fmt(i.kcal)} kcal, 탄 ${fmt(i.carbG)} 단 ${fmt(i.proteinG)} 지 ${fmt(i.fatG)}`,
        );
      }
    }
    if (result.usage) {
      console.log(
        `  토큰 in=${result.usage.inputTokens} out=${result.usage.outputTokens} 비용=$${usd} 예약 상한=$${reserved}`,
      );
      if (usd !== null && usd > reserved) console.log('  !! 실제 비용이 예약 상한을 넘었습니다');
    }
  }
}

type Sample = { name: string; photo: string; truth: Partial<Totals>; hint?: string };

function loadSamples(): Sample[] {
  if (!existsSync(SAMPLES_DIR)) return [];
  const out: Sample[] = [];
  for (const file of readdirSync(SAMPLES_DIR).sort()) {
    if (!IMAGE_EXT.has(extname(file).toLowerCase())) continue;
    const name = basename(file, extname(file));
    const truthFile = join(SAMPLES_DIR, `${name}.json`);
    if (!existsSync(truthFile)) {
      console.log(`건너뜀: ${file} (${name}.json 없음)`);
      continue;
    }
    const raw = JSON.parse(readFileSync(truthFile, 'utf8')) as Record<string, unknown>;
    const truth: Partial<Totals> = {};
    for (const k of NUTRIENTS) if (typeof raw[k] === 'number') truth[k] = raw[k] as number;
    if (typeof truth.kcal !== 'number') {
      console.log(`건너뜀: ${file} (json 에 kcal 없음)`);
      continue;
    }
    out.push({
      name,
      photo: join(SAMPLES_DIR, file),
      truth,
      hint: typeof raw.hint === 'string' ? raw.hint : undefined,
    });
  }
  return out;
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;

async function evaluate(env: Env, configs: Config[], run: boolean): Promise<void> {
  const samples = loadSamples();
  if (samples.length === 0) {
    console.log(`샘플이 없습니다. ${SAMPLES_DIR} 에 사진과 같은 이름의 json 을 넣어 주세요.`);
    return;
  }
  const inputs: { sample: Sample; input: MealEstimateInput }[] = [];
  for (const sample of samples) {
    const photo = await toStoredCopy(readFileSync(sample.photo));
    inputs.push({ sample, input: { photos: [photo], hint: sample.hint } });
  }
  const maxUsd = configs.reduce(
    (sum, c) => sum + inputs.reduce((s, x) => s + bound(c.model, x.input), 0),
    0,
  );
  console.log(
    `샘플 ${samples.length}개 × 설정 ${configs.length}개 = 호출 ${samples.length * configs.length}번`,
  );
  console.log(`설정: ${configs.map((c) => `${c.model}:${c.effort}`).join(', ')}`);
  console.log(`최대 비용(예약 상한 합): $${maxUsd.toFixed(2)} — 실제는 보통 이보다 훨씬 적습니다`);
  if (!run) {
    console.log('\n호출하지 않았습니다. 실행하려면 뒤에 -- --yes 를 붙여 주세요.');
    return;
  }

  type Row = {
    sample: string;
    config: string;
    status: string;
    ms: number;
    usd: number | null;
    truth: Partial<Totals>;
    estimate: Totals | null;
    items: EstimatedItem[];
    /** (추정 − 실제) / 실제. 실제 값이 없거나 추정이 미상이면 null */
    error: Record<Nutrient, number | null>;
  };
  const rows: Row[] = [];
  for (const c of configs) {
    const config = `${c.model}:${c.effort}`;
    console.log(`\n== ${config}`);
    for (const { sample, input } of inputs) {
      const { result, ms, usd } = await call(env, c, input);
      const items = result.kind === 'ok' ? normalizeEstimate(result.estimate) : [];
      const estimate = items.length > 0 ? totals(items) : null;
      const error = Object.fromEntries(
        NUTRIENTS.map((k) => {
          const t = sample.truth[k];
          const e = estimate?.[k] ?? null;
          return [k, typeof t === 'number' && t > 0 && e !== null ? (e - t) / t : null];
        }),
      ) as Record<Nutrient, number | null>;
      const status =
        result.kind === 'failed' ? result.reason : items.length === 0 ? 'no_food' : 'ok';
      rows.push({
        sample: sample.name,
        config,
        status,
        ms,
        usd,
        truth: sample.truth,
        estimate,
        items,
        error,
      });
      console.log(
        `  ${sample.name}: ${status} ${ms}ms kcal ${fmt(estimate?.kcal ?? null)} / 실제 ${fmt(sample.truth.kcal ?? null)}` +
          (error.kcal === null
            ? ''
            : ` (${error.kcal >= 0 ? '+' : ''}${(error.kcal * 100).toFixed(0)}%)`),
      );
    }
  }

  console.log('\n== 요약 (오차 = |추정 − 실제| / 실제)');
  const summary = configs.map((c) => {
    const config = `${c.model}:${c.effort}`;
    const mine = rows.filter((r) => r.config === config);
    const abs = (k: Nutrient) =>
      mine
        .map((r) => r.error[k])
        .filter((e): e is number => e !== null)
        .map(Math.abs);
    const kcal = abs('kcal');
    const s = {
      config,
      calls: mine.length,
      ok: mine.filter((r) => r.status === 'ok').length,
      kcalMedianPct: median(kcal),
      kcalMeanPct: mean(kcal),
      kcalWithin20Pct: kcal.length ? kcal.filter((e) => e <= 0.2).length / kcal.length : null,
      carbMedianPct: median(abs('carbG')),
      proteinMedianPct: median(abs('proteinG')),
      fatMedianPct: median(abs('fatG')),
      msMean: mean(mine.map((r) => r.ms)),
      msMax: Math.max(...mine.map((r) => r.ms)),
      usdMean: mean(mine.map((r) => r.usd).filter((u): u is number => u !== null)),
      usdTotal: mine.reduce((sum, r) => sum + (r.usd ?? 0), 0),
    };
    const pct = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(0)}%`);
    console.log(
      `${config}\n  성공 ${s.ok}/${s.calls} · kcal 오차 중앙 ${pct(s.kcalMedianPct)} 평균 ${pct(s.kcalMeanPct)} · ±20% 안 ${pct(s.kcalWithin20Pct)}` +
        `\n  탄 ${pct(s.carbMedianPct)} 단 ${pct(s.proteinMedianPct)} 지 ${pct(s.fatMedianPct)} (중앙)` +
        `\n  시간 평균 ${fmt(s.msMean)}ms 최대 ${s.msMax}ms · 비용 평균 $${fmt(s.usdMean, 4)} 합 $${s.usdTotal.toFixed(4)}`,
    );
    return s;
  });

  const resultsDir = join(SAMPLES_DIR, 'results');
  mkdirSync(resultsDir, { recursive: true });
  const file = join(resultsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ summary, rows }, null, 2));
  console.log(`\n결과 파일: ${file}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  // 이 스크립트는 푸시를 보내지 않는다. 로컬 .env 의 푸시 설정이 덜 채워져 있어도 돌 수 있게 그 부분은 보지 않는다
  const env = loadEnv({
    ...process.env,
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    VAPID_SUBJECT: '',
    NOTIFICATIONS_ENABLED: 'false',
  });
  if (!env.aiEnabled) {
    throw new Error('ANTHROPIC_API_KEY 가 비어 있습니다 (apps/api/.env)');
  }
  if (args.includes('--smoke')) {
    await smoke(env);
    return;
  }
  const at = args.indexOf('--configs');
  const configs = parseConfigs(at >= 0 ? (args[at + 1] ?? '') : DEFAULT_CONFIGS);
  await evaluate(env, configs, args.includes('--yes'));
}

main().catch((e: unknown) => {
  // 키나 요청 내용이 섞이지 않게 메시지만 낸다
  console.error(e instanceof Error ? e.message : 'failed');
  process.exit(1);
});
