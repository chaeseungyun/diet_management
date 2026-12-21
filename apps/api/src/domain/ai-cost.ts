/**
 * AI 호출 비용 계산 (단계 6, DEC-108). 순수 함수.
 * 호출 전에는 "이보다 더 들 수 없는" 상한을 예약하고, 끝나면 응답의 실제 토큰 수로 정산한다.
 * 금액은 USD, 소수 여섯째 자리(100만분의 1달러)까지 올림한다.
 */

/** 100만 토큰당 USD. 단가가 바뀌면 여기만 고친다 (공급자 가격표 기준, 2026-12-21 확인) */
export interface AiModelPrice {
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
}

/**
 * 쓸 수 있는 모델과 단가. 여기 없는 모델은 비용을 계산할 수 없으므로 환경 변수 검증에서 부팅을 거부한다.
 * Haiku 5.5 단가는 프롬프트 10만 토큰 이하 기준이며 이 기능의 요청은 그보다 훨씬 작다.
 */
export const AI_MODEL_PRICES: Readonly<Record<string, AiModelPrice>> = {
  'claude-opus-5-5': { inputUsdPerMTok: 4, outputUsdPerMTok: 20 },
  'claude-haiku-5-5': { inputUsdPerMTok: 0.1, outputUsdPerMTok: 0.5 },
};

export function isKnownAiModel(model: string): boolean {
  return Object.prototype.hasOwnProperty.call(AI_MODEL_PRICES, model);
}

/** 이미지 한 조각(28×28 px)이 1 토큰이다 */
const IMAGE_PATCH_PX = 28;
/** 모델이 한 장에 쓰는 최대 토큰. 이보다 큰 사진은 공급자가 줄여서 본다 */
const IMAGE_MAX_TOKENS = 4784;

/** 사진 한 장의 입력 토큰 수 */
export function imageTokens(width: number, height: number): number {
  const patches = Math.ceil(width / IMAGE_PATCH_PX) * Math.ceil(height / IMAGE_PATCH_PX);
  return Math.min(Math.max(patches, 1), IMAGE_MAX_TOKENS);
}

/**
 * 글의 토큰 수 상한. 토큰 하나는 적어도 1바이트를 차지하므로 UTF-8 바이트 수를 넘지 않는다.
 * 실제로는 이보다 훨씬 적지만(한글 한 글자 3바이트 ≈ 1~2 토큰) 예약은 넘지 않는 쪽으로 잡는다.
 */
export function textTokensUpperBound(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** 출력 형식(JSON 스키마)·메시지 틀처럼 우리가 세지 못하는 입력 토큰의 여유분 */
export const INPUT_OVERHEAD_TOKENS = 1500;

export interface AiTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/** 부동소수 오차로 한 칸 더 올라가지 않게 아주 조금 빼고 올림한다. 0 은 0 이다 */
const round6Up = (usd: number): number =>
  Math.max(0, Math.ceil(usd * 1_000_000 - 1e-9)) / 1_000_000;

/** 토큰 수 → USD */
export function costUsd(model: string, usage: AiTokenUsage): number {
  const price = AI_MODEL_PRICES[model];
  if (!price) throw new Error(`unknown AI model: ${model}`);
  const usd =
    (usage.inputTokens * price.inputUsdPerMTok + usage.outputTokens * price.outputUsdPerMTok) /
    1_000_000;
  return round6Up(usd);
}

/**
 * 호출 한 번의 상한 비용: 사진 전부 + 글의 바이트 수 + 여유분을 입력으로, max_tokens 를 출력으로 본다.
 * 재시도를 끄고 호출하므로(한 번의 예약 = 한 번의 호출) 이 값을 넘지 않는다.
 */
export function upperBoundUsd(
  model: string,
  input: { photos: { width: number; height: number }[]; texts: string[]; maxOutputTokens: number },
): number {
  const inputTokens =
    input.photos.reduce((sum, p) => sum + imageTokens(p.width, p.height), 0) +
    input.texts.reduce((sum, t) => sum + textTokensUpperBound(t), 0) +
    INPUT_OVERHEAD_TOKENS;
  return costUsd(model, { inputTokens, outputTokens: input.maxOutputTokens });
}

/** 예산 달의 시작 시각. 서버 전체 예산이라 사용자 시간대가 아니라 Asia/Seoul(UTC+9, 서머타임 없음) 고정이다 */
export function budgetMonthStart(now: Date): Date {
  const seoul = new Date(now.getTime() + 9 * 3600_000);
  return new Date(Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth(), 1) - 9 * 3600_000);
}
