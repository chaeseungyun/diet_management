import {
  INPUT_OVERHEAD_TOKENS,
  budgetMonthStart,
  costUsd,
  imageTokens,
  isKnownAiModel,
  textTokensUpperBound,
  upperBoundUsd,
} from './ai-cost';

describe('ai-cost (DEC-108)', () => {
  it('counts image tokens as 28 px patches, capped per image', () => {
    // 보관본 1600×1200 → 58 × 43
    expect(imageTokens(1600, 1200)).toBe(2494);
    expect(imageTokens(1067, 1600)).toBe(39 * 58);
    expect(imageTokens(1000, 1000)).toBe(1296);
    // 한 장의 최대치를 넘지 않는다
    expect(imageTokens(8000, 8000)).toBe(4784);
    expect(imageTokens(1, 1)).toBe(1);
  });

  it('bounds text tokens by UTF-8 bytes', () => {
    expect(textTokensUpperBound('abc')).toBe(3);
    expect(textTokensUpperBound('김치찌개')).toBe(12);
    expect(textTokensUpperBound('')).toBe(0);
  });

  it('prices tokens per model and rounds up to a millionth of a dollar', () => {
    expect(costUsd('claude-opus-5-5', { inputTokens: 3000, outputTokens: 1000 })).toBe(0.032);
    expect(costUsd('claude-haiku-5-5', { inputTokens: 3000, outputTokens: 1000 })).toBe(0.0008);
    // 100만분의 1달러보다 작은 금액도 0 으로 버리지 않는다
    expect(costUsd('claude-haiku-5-5', { inputTokens: 1, outputTokens: 0 })).toBe(0.000001);
    expect(costUsd('claude-opus-5-5', { inputTokens: 0, outputTokens: 0 })).toBe(0);
  });

  it('refuses an unknown model instead of guessing a price', () => {
    expect(isKnownAiModel('claude-opus-5-5')).toBe(true);
    expect(isKnownAiModel('gpt-6-luna')).toBe(false);
    expect(isKnownAiModel('toString')).toBe(false);
    expect(() => costUsd('gpt-6-luna', { inputTokens: 1, outputTokens: 1 })).toThrow(/unknown/);
  });

  it('reserves an upper bound that the real cost cannot exceed', () => {
    const photos = [
      { width: 1600, height: 1200 },
      { width: 1200, height: 1600 },
    ];
    const texts = ['지시문', '밥은 반만 먹었어요'];
    const bound = upperBoundUsd('claude-opus-5-5', { photos, texts, maxOutputTokens: 8000 });
    const inputTokens =
      2494 * 2 + Buffer.byteLength(texts.join(''), 'utf8') + INPUT_OVERHEAD_TOKENS;
    expect(bound).toBe(costUsd('claude-opus-5-5', { inputTokens, outputTokens: 8000 }));
    // 실제 사용량(글은 바이트보다 훨씬 적은 토큰, 출력은 max_tokens 이하)은 상한 아래다
    const actual = costUsd('claude-opus-5-5', { inputTokens: 2494 * 2 + 300, outputTokens: 900 });
    expect(actual).toBeLessThan(bound);
  });

  it('bounds a hint-only request too', () => {
    const bound = upperBoundUsd('claude-opus-5-5', {
      photos: [],
      texts: ['김치찌개 1인분'],
      maxOutputTokens: 8000,
    });
    expect(bound).toBeGreaterThan(0.16);
    expect(bound).toBeLessThan(0.17);
  });

  it('starts the budget month at midnight in Seoul', () => {
    // 2026-12-31 15:00 UTC = 2027-01-01 00:00 서울 → 1월 예산
    expect(budgetMonthStart(new Date('2026-12-31T15:00:00Z')).toISOString()).toBe(
      '2026-12-31T15:00:00.000Z',
    );
    // 그 1초 전은 아직 12월 예산
    expect(budgetMonthStart(new Date('2026-12-31T14:59:59Z')).toISOString()).toBe(
      '2026-11-30T15:00:00.000Z',
    );
    expect(budgetMonthStart(new Date('2026-12-21T03:00:00Z')).toISOString()).toBe(
      '2026-11-30T15:00:00.000Z',
    );
  });
});
