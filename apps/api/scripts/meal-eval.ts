/**
 * 식사 사진 AI 추정의 연결 확인과 평가 (단계 6a, DEC-107·108). 실제 AI 를 부르므로 크레딧이 든다.
 *
 *   pnpm --filter @diet/api ai:smoke              연결 확인: 글만 1번 + 음식 없는 그림 1번 (몇 센트)
 *   pnpm --filter @diet/api eval:meal             평가 계획만 출력 (호출 없음: 샘플 수·설정·최대 비용)
 *   pnpm --filter @diet/api eval:meal -- --yes    평가 실행
 *
 * 평가 샘플은 `apps/api/eval/meals/` 에 둔다(gitignore, 커밋하지 않는다):
 *   bibimbap.jpg                 사진 (jpg·jpeg·png·webp). 없어도 된다(이름만 보내는 표본)
 *   bibimbap.json                { "kcal": 620, "carbG": 95, "proteinG": 22, "fatG": 15,
 *                                  "menuNames": ["돌솥비빔밥", "된장국"], "hint": "선택" }
 * json 의 값은 저울로 잰 그 끼니 전체의 값이다. kcal 만 있어도 되고 모르는 칸은 뺀다.
 * menuNames 는 사용자가 메뉴 줄에 적었을 이름이다(DEC-114). 그 끼니의 음식을 모두 적는다 — 이름만 보내는
 * 경우의 정답도 끼니 전체의 값이기 때문이다. 양을 아는 사람이 적듯 "공깃밥 반 공기" 처럼 적어도 된다.
 *
 * 표본 하나로 보낼 수 있는 경우를 모두 돌린다(화면이 보내는 것과 같은 입력이다):
 *   photo         사진만              사진이 있으면
 *   names         이름만              menuNames 가 있으면
 *   photo+names   사진과 이름 함께    둘 다 있으면
 * 일부만 돌리려면: --modes photo,names
 * 결과는 `apps/api/eval/meals/results/<시각>.json` 에 남는다. 이름이 줄로 제대로 옮겨졌는지(빠뜨림·합침·없는
 * 음식)는 줄 수만 견주므로 결과 파일의 줄 이름을 눈으로도 본다.
 *
 * 설정을 바꾸려면: --configs claude-opus-5-5:low,claude-opus-5-5:medium,claude-haiku-5-5:medium
 * 키는 apps/api/.env 의 ANTHROPIC_API_KEY 를 쓰며 출력하지 않는다.
 */
import 'dotenv/config';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { OUTSIDE_ITEMS_MAX, PHOTO_VIEW_PX } from '@diet/shared';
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
    { label: '글만', input: { photos: [], menuNames: ['김치찌개', '공깃밥 한 공기'] } },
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

/** 표본 하나를 어떤 입력으로 보내는가 (DEC-114: 화면의 버튼 하나가 있는 것을 함께 보낸다) */
const MODES = ['photo', 'names', 'photo+names'] as const;
type Mode = (typeof MODES)[number];
const MODE_LABEL: Record<Mode, string> = {
  photo: '사진만',
  names: '이름만',
  'photo+names': '사진+이름',
};

function parseModes(raw: string): Mode[] {
  const modes = raw.split(',').map((m) => m.trim());
  for (const m of modes) {
    if (!MODES.includes(m as Mode)) throw new Error(`unknown mode in --modes: ${m}`);
  }
  return MODES.filter((m) => modes.includes(m));
}

type Sample = {
  name: string;
  /** 사진 파일. 없으면 이름만 보내는 표본이다 */
  photo: string | null;
  truth: Partial<Totals>;
  hint?: string;
  /** 사용자가 메뉴 줄에 적었을 이름. 없으면 사진만 보낸다 */
  menuNames: string[];
};

function loadSamples(): Sample[] {
  if (!existsSync(SAMPLES_DIR)) return [];
  const files = readdirSync(SAMPLES_DIR).sort();
  const photos = new Map<string, string>();
  for (const file of files) {
    if (!IMAGE_EXT.has(extname(file).toLowerCase())) continue;
    const name = basename(file, extname(file));
    if (!files.includes(`${name}.json`)) console.log(`건너뜀: ${file} (${name}.json 없음)`);
    else if (!photos.has(name)) photos.set(name, join(SAMPLES_DIR, file));
  }
  const out: Sample[] = [];
  for (const file of files) {
    if (extname(file).toLowerCase() !== '.json') continue;
    const name = basename(file, extname(file));
    const raw = JSON.parse(readFileSync(join(SAMPLES_DIR, file), 'utf8')) as Record<
      string,
      unknown
    >;
    const truth: Partial<Totals> = {};
    for (const k of NUTRIENTS) if (typeof raw[k] === 'number') truth[k] = raw[k] as number;
    if (typeof truth.kcal !== 'number') {
      console.log(`건너뜀: ${file} (json 에 kcal 없음)`);
      continue;
    }
    // 서버가 하는 것과 같게 한 줄로 다듬고 빈 이름은 버린다
    const menuNames = (Array.isArray(raw.menuNames) ? raw.menuNames : [])
      .filter((n): n is string => typeof n === 'string')
      .map((n) => n.replace(/\s+/g, ' ').trim())
      .filter((n) => n !== '')
      .slice(0, OUTSIDE_ITEMS_MAX);
    const photo = photos.get(name) ?? null;
    if (!photo && menuNames.length === 0) {
      console.log(`건너뜀: ${file} (사진도 menuNames 도 없음)`);
      continue;
    }
    out.push({
      name,
      photo,
      truth,
      hint: typeof raw.hint === 'string' ? raw.hint : undefined,
      menuNames,
    });
  }
  return out;
}

/** 이 표본으로 보낼 수 있는 경우 */
const modesOf = (s: Sample): Mode[] =>
  MODES.filter((m) =>
    m === 'photo'
      ? s.photo !== null
      : m === 'names'
        ? s.menuNames.length > 0
        : s.photo !== null && s.menuNames.length > 0,
  );

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const mean = (xs: number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
const pct = (v: number | null): string => (v === null ? '-' : `${(v * 100).toFixed(0)}%`);

type Row = {
  sample: string;
  mode: Mode;
  config: string;
  status: string;
  ms: number;
  usd: number | null;
  truth: Partial<Totals>;
  estimate: Totals | null;
  items: EstimatedItem[];
  /** 보낸 이름 수. 이름을 보내지 않은 경우는 null */
  names: number | null;
  /** (추정 − 실제) / 실제. 실제 값이 없거나 추정이 미상이면 null */
  error: Record<Nutrient, number | null>;
};

/**
 * 적어 둔 메뉴가 줄로 옮겨졌는가를 줄 수로만 본다(거친 확인이다).
 * 이름만: 줄 수 = 이름 수(빠뜨리거나 없는 음식을 더하지 않음). 사진+이름: 줄 수 ≥ 이름 수(사진의 다른 음식은 더해도 된다)
 */
const linesMatch = (r: Row): boolean | null =>
  r.names === null || r.status !== 'ok'
    ? null
    : r.mode === 'names'
      ? r.items.length === r.names
      : r.items.length >= r.names;

function summarize(config: string, mode: Mode, mine: Row[]) {
  const abs = (k: Nutrient) =>
    mine
      .map((r) => r.error[k])
      .filter((e): e is number => e !== null)
      .map(Math.abs);
  const kcal = abs('kcal');
  const matches = mine.map(linesMatch).filter((m): m is boolean => m !== null);
  return {
    config,
    mode,
    calls: mine.length,
    ok: mine.filter((r) => r.status === 'ok').length,
    kcalMedianPct: median(kcal),
    kcalMeanPct: mean(kcal),
    kcalWithin20Pct: kcal.length ? kcal.filter((e) => e <= 0.2).length / kcal.length : null,
    carbMedianPct: median(abs('carbG')),
    proteinMedianPct: median(abs('proteinG')),
    fatMedianPct: median(abs('fatG')),
    /** 줄 수가 이름 수와 맞은 호출 / 이름을 보내 성공한 호출. 이름을 보내지 않는 경우는 null */
    linesMatched: matches.length ? matches.filter(Boolean).length : null,
    linesChecked: matches.length || null,
    msMean: mean(mine.map((r) => r.ms)),
    msMax: Math.max(...mine.map((r) => r.ms)),
    usdMean: mean(mine.map((r) => r.usd).filter((u): u is number => u !== null)),
    usdTotal: mine.reduce((sum, r) => sum + (r.usd ?? 0), 0),
  };
}

/** 두 경우를 같은 표본끼리 견준다: 둘 다 열량 오차가 나온 표본만 모아 중앙값을 낸다 */
function compare(config: string, rows: Row[], from: Mode, to: Mode) {
  const kcalOf = (mode: Mode) =>
    new Map(
      rows
        .filter((r) => r.config === config && r.mode === mode && r.error.kcal !== null)
        .map((r) => [r.sample, Math.abs(r.error.kcal as number)]),
    );
  const a = kcalOf(from);
  const b = kcalOf(to);
  const shared = [...a.keys()].filter((k) => b.has(k));
  if (shared.length === 0) return null;
  return {
    config,
    from,
    to,
    samples: shared.length,
    fromKcalMedianPct: median(shared.map((k) => a.get(k)!)),
    toKcalMedianPct: median(shared.map((k) => b.get(k)!)),
    /** to 쪽 오차가 더 작은 표본 수 */
    toBetter: shared.filter((k) => b.get(k)! < a.get(k)!).length,
  };
}

async function evaluate(env: Env, configs: Config[], modes: Mode[], run: boolean): Promise<void> {
  const samples = loadSamples();
  if (samples.length === 0) {
    console.log(
      `샘플이 없습니다. ${SAMPLES_DIR} 에 json 과 같은 이름의 사진(또는 json 의 menuNames)을 넣어 주세요.`,
    );
    return;
  }
  const cases: { sample: Sample; mode: Mode; input: MealEstimateInput }[] = [];
  for (const sample of samples) {
    const mine = modesOf(sample).filter((m) => modes.includes(m));
    if (mine.length === 0) continue;
    const photo =
      sample.photo && mine.some((m) => m !== 'names')
        ? await toStoredCopy(readFileSync(sample.photo))
        : null;
    for (const mode of mine) {
      cases.push({
        sample,
        mode,
        input: {
          photos: mode === 'names' || !photo ? [] : [photo],
          ...(mode === 'photo' ? {} : { menuNames: sample.menuNames }),
          hint: sample.hint,
        },
      });
    }
  }
  if (cases.length === 0) {
    console.log(`고른 경우(${modes.join(', ')})로 보낼 수 있는 표본이 없습니다.`);
    return;
  }
  const maxUsd = configs.reduce(
    (sum, c) => sum + cases.reduce((s, x) => s + bound(c.model, x.input), 0),
    0,
  );
  const perMode = MODES.filter((m) => cases.some((x) => x.mode === m))
    .map((m) => `${MODE_LABEL[m]} ${cases.filter((x) => x.mode === m).length}`)
    .join(', ');
  console.log(
    `샘플 ${samples.length}개 → 경우 ${cases.length}개(${perMode}) × 설정 ${configs.length}개 = 호출 ${cases.length * configs.length}번`,
  );
  console.log(`설정: ${configs.map((c) => `${c.model}:${c.effort}`).join(', ')}`);
  console.log(`최대 비용(예약 상한 합): $${maxUsd.toFixed(2)} — 실제는 보통 이보다 훨씬 적습니다`);
  if (!run) {
    console.log('\n호출하지 않았습니다. 실행하려면 뒤에 -- --yes 를 붙여 주세요.');
    return;
  }

  const rows: Row[] = [];
  for (const c of configs) {
    const config = `${c.model}:${c.effort}`;
    console.log(`\n== ${config}`);
    for (const { sample, mode, input } of cases) {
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
      const row: Row = {
        sample: sample.name,
        mode,
        config,
        status,
        ms,
        usd,
        truth: sample.truth,
        estimate,
        items,
        names: input.menuNames ? input.menuNames.length : null,
        error,
      };
      rows.push(row);
      console.log(
        `  ${sample.name} [${MODE_LABEL[mode]}]: ${status} ${ms}ms kcal ${fmt(estimate?.kcal ?? null)} / 실제 ${fmt(sample.truth.kcal ?? null)}` +
          (error.kcal === null
            ? ''
            : ` (${error.kcal >= 0 ? '+' : ''}${(error.kcal * 100).toFixed(0)}%)`) +
          (row.names === null || status !== 'ok'
            ? ''
            : ` · 줄 ${items.length}/이름 ${row.names}${linesMatch(row) ? '' : ' !!'}`),
      );
    }
  }

  console.log('\n== 요약 (오차 = |추정 − 실제| / 실제)');
  const summary = [];
  const comparisons = [];
  for (const c of configs) {
    const config = `${c.model}:${c.effort}`;
    console.log(config);
    for (const mode of MODES) {
      const mine = rows.filter((r) => r.config === config && r.mode === mode);
      if (mine.length === 0) continue;
      const s = summarize(config, mode, mine);
      summary.push(s);
      console.log(
        `  [${MODE_LABEL[mode]}] 성공 ${s.ok}/${s.calls} · kcal 오차 중앙 ${pct(s.kcalMedianPct)} 평균 ${pct(s.kcalMeanPct)} · ±20% 안 ${pct(s.kcalWithin20Pct)}` +
          `\n    탄 ${pct(s.carbMedianPct)} 단 ${pct(s.proteinMedianPct)} 지 ${pct(s.fatMedianPct)} (중앙)` +
          (s.linesChecked === null
            ? ''
            : ` · 줄 수가 이름 수와 맞음 ${s.linesMatched}/${s.linesChecked}`) +
          `\n    시간 평균 ${fmt(s.msMean)}ms 최대 ${s.msMax}ms · 비용 평균 $${fmt(s.usdMean, 4)} 합 $${s.usdTotal.toFixed(4)}`,
      );
    }
    // 표본마다 보낼 수 있는 경우가 달라 위 숫자는 표본 구성이 다르다. 같은 표본끼리만 다시 견준다
    for (const [from, to] of [
      ['photo', 'photo+names'],
      ['photo', 'names'],
    ] as const) {
      const cmp = compare(config, rows, from, to);
      if (!cmp) continue;
      comparisons.push(cmp);
      console.log(
        `  같은 표본 ${cmp.samples}개: kcal 오차 중앙 ${MODE_LABEL[from]} ${pct(cmp.fromKcalMedianPct)} → ${MODE_LABEL[to]} ${pct(cmp.toKcalMedianPct)} (${MODE_LABEL[to]} 쪽이 더 가까운 표본 ${cmp.toBetter}개)`,
      );
    }
  }

  const resultsDir = join(SAMPLES_DIR, 'results');
  mkdirSync(resultsDir, { recursive: true });
  const file = join(resultsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ summary, comparisons, rows }, null, 2));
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
  const modesAt = args.indexOf('--modes');
  const modes = modesAt >= 0 ? parseModes(args[modesAt + 1] ?? '') : [...MODES];
  await evaluate(env, configs, modes, args.includes('--yes'));
}

main().catch((e: unknown) => {
  // 키나 요청 내용이 섞이지 않게 메시지만 낸다
  console.error(e instanceof Error ? e.message : 'failed');
  process.exit(1);
});
