import { OUTSIDE_ITEMS_MAX, OUTSIDE_NUTRITION_MAX } from '@diet/shared';
import { normalizeEstimate, outsideItemEdited, type RawMealEstimate } from './meal-estimate';

const item = (over: Partial<RawMealEstimate['items'][number]> = {}) => ({
  name: '김치찌개 1인분',
  kcal: 450,
  carbG: 20,
  proteinG: 25,
  fatG: 28,
  ...over,
});

describe('normalizeEstimate (DEC-106)', () => {
  it('keeps valid lines as they are', () => {
    expect(normalizeEstimate({ foodFound: true, items: [item()] })).toEqual([item()]);
  });

  it('returns nothing when the model found no food, even if it listed lines', () => {
    expect(normalizeEstimate({ foodFound: false, items: [item()] })).toEqual([]);
    expect(normalizeEstimate({ foodFound: true, items: [] })).toEqual([]);
  });

  it('leaves unknown values as null instead of inventing a number', () => {
    const [out] = normalizeEstimate({
      foodFound: true,
      items: [item({ kcal: null, fatG: null })],
    });
    expect(out).toMatchObject({ kcal: null, carbG: 20, proteinG: 25, fatG: null });
  });

  it('turns out-of-range or non-finite values into null', () => {
    const [out] = normalizeEstimate({
      foodFound: true,
      items: [
        item({
          kcal: -1,
          carbG: OUTSIDE_NUTRITION_MAX + 1,
          proteinG: Number.NaN,
          fatG: Number.POSITIVE_INFINITY,
        }),
      ],
    });
    expect(out).toMatchObject({ kcal: null, carbG: null, proteinG: null, fatG: null });
  });

  it('accepts zero and the maximum, and rounds to three decimals', () => {
    const [out] = normalizeEstimate({
      foodFound: true,
      items: [item({ kcal: 0, carbG: OUTSIDE_NUTRITION_MAX, proteinG: 12.34567, fatG: 0.0004 })],
    });
    expect(out).toMatchObject({ kcal: 0, carbG: OUTSIDE_NUTRITION_MAX, proteinG: 12.346, fatG: 0 });
  });

  it('cleans names: one line, trimmed, within the length limit', () => {
    const out = normalizeEstimate({
      foodFound: true,
      items: [item({ name: '  공깃밥\n 2/3공기  ' }), item({ name: 'ㄱ'.repeat(150) })],
    });
    expect(out[0]!.name).toBe('공깃밥 2/3공기');
    expect(out[1]!.name).toHaveLength(100);
  });

  it('drops lines without a name', () => {
    const out = normalizeEstimate({
      foodFound: true,
      items: [item({ name: '   ' }), item({ name: '계란말이' })],
    });
    expect(out.map((i) => i.name)).toEqual(['계란말이']);
    // 이름 있는 줄이 하나도 없으면 빈 결과
    expect(normalizeEstimate({ foodFound: true, items: [item({ name: '' })] })).toEqual([]);
  });

  it('keeps at most the line limit', () => {
    const items = Array.from({ length: OUTSIDE_ITEMS_MAX + 5 }, (_, i) =>
      item({ name: `반찬 ${i}` }),
    );
    const out = normalizeEstimate({ foodFound: true, items });
    expect(out).toHaveLength(OUTSIDE_ITEMS_MAX);
    expect(out[0]!.name).toBe('반찬 0');
  });
});

describe('outsideItemEdited', () => {
  const original = { name: '공깃밥 1공기', kcal: 300, carbG: 65, proteinG: 6, fatG: null };

  it('is false when nothing changed, ignoring surrounding spaces and null vs omitted', () => {
    expect(outsideItemEdited({ ...original }, original)).toBe(false);
    expect(
      outsideItemEdited({ name: ' 공깃밥 1공기 ', kcal: 300, carbG: 65, proteinG: 6 }, original),
    ).toBe(false);
  });

  it('is true when the name or any value changed', () => {
    expect(outsideItemEdited({ ...original, name: '공깃밥 반 공기' }, original)).toBe(true);
    expect(outsideItemEdited({ ...original, kcal: 150 }, original)).toBe(true);
    // 미상이던 칸을 채웠다 / 있던 값을 지웠다 / 0 은 미상과 다르다
    expect(outsideItemEdited({ ...original, fatG: 1 }, original)).toBe(true);
    expect(outsideItemEdited({ ...original, proteinG: null }, original)).toBe(true);
    expect(outsideItemEdited({ ...original, fatG: 0 }, original)).toBe(true);
  });
});
