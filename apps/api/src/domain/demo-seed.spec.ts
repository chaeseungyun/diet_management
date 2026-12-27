import { MEAL_SLOTS } from '@diet/shared';
import { addDays, isoWeekday } from './dates';
import {
  DEMO_HISTORY_DAYS,
  DEMO_PRODUCTS,
  DEMO_RECEIPT_TIME,
  DEMO_SLOT_TIMES,
  DEMO_START_TIME,
  buildDemoPlan,
  type DemoPlan,
  type DemoProductKey,
} from './demo-seed';

/** 2026-12-21(월) 부터 7일: 오늘이 어느 요일이든 계획이 성립해야 한다 */
const NOONS = Array.from(
  { length: 7 },
  (_, i) => new Date(`${addDays('2026-12-21', i)}T12:00:00+09:00`),
);

/** 시간순 원장을 흉내 내어 제품별 최저 잔량과 마지막 잔량을 구한다 */
function simulateStock(plan: DemoPlan) {
  const byKey = new Map(DEMO_PRODUCTS.map((p) => [p.key, p]));
  const events: { at: string; product: DemoProductKey; delta: number }[] = [];
  for (const p of DEMO_PRODUCTS) {
    if (p.initialStock) {
      events.push({
        at: `${plan.startDate}T${DEMO_START_TIME}`,
        product: p.key,
        delta: p.initialStock,
      });
    }
  }
  for (const b of plan.purchases) {
    if (!b.received) continue;
    const p = byKey.get(b.product)!;
    events.push({
      at: `${b.date}T${DEMO_RECEIPT_TIME}`,
      product: b.product,
      delta: b.quantity * p.unitsPerPackage,
    });
  }
  for (const m of plan.meals) {
    if (m.status !== 'eaten' || m.kind !== 'home') continue;
    for (const i of m.items) {
      const p = byKey.get(i.product)!;
      if (p.isStockTracked === false) continue;
      // 계획은 재고 단위로만 적는다(환산이 필요한 단위를 쓰지 않는다)
      expect(i.unit).toBe(p.stockUnit);
      events.push({
        at: `${m.date}T${DEMO_SLOT_TIMES[m.slot]}`,
        product: i.product,
        delta: -i.quantity,
      });
    }
  }
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const balance = new Map<DemoProductKey, number>();
  const lowest = new Map<DemoProductKey, number>();
  for (const e of events) {
    const next = (balance.get(e.product) ?? 0) + e.delta;
    balance.set(e.product, next);
    lowest.set(e.product, Math.min(lowest.get(e.product) ?? next, next));
  }
  return { balance, lowest };
}

describe('buildDemoPlan (DEC-113)', () => {
  it('is deterministic for the same instant', () => {
    expect(buildDemoPlan(NOONS[0]!)).toEqual(buildDemoPlan(NOONS[0]!));
  });

  it.each(NOONS)('never drives stock negative and leaves something to try (%s)', (now) => {
    const plan = buildDemoPlan(now);
    const { balance, lowest } = simulateStock(plan);
    for (const p of DEMO_PRODUCTS) {
      if (p.isStockTracked === false) continue;
      expect([p.key, lowest.get(p.key)! >= 0]).toEqual([p.key, true]);
      expect([p.key, balance.get(p.key)! > 0]).toEqual([p.key, true]);
    }
  });

  it.each(NOONS)('fills the past and leaves today open (%s)', (now) => {
    const plan = buildDemoPlan(now);
    expect(plan.startDate).toBe(addDays(plan.today, -DEMO_HISTORY_DAYS));
    // 미래 기록을 만들지 않는다 (D-01)
    expect(plan.meals.every((m) => m.date <= plan.today)).toBe(true);
    expect(plan.meals.every((m) => m.date >= plan.startDate)).toBe(true);
    // 같은 날짜·끼니가 두 번 나오지 않는다(추가 간식 제외)
    const keys = plan.meals.filter((m) => m.slot !== 'extra').map((m) => `${m.date}:${m.slot}`);
    expect(new Set(keys).size).toBe(keys.length);
    // 오늘은 아침만
    expect(plan.meals.filter((m) => m.date === plan.today).map((m) => m.slot)).toEqual([
      'breakfast',
    ]);
    // 완료하지 않은 지난 날이 딱 하루 있다: 식단 끼니 하나를 기록하지 않은 날
    expect(plan.completions).toHaveLength(DEMO_HISTORY_DAYS - 1);
    expect(plan.completions.every((d) => d < plan.today)).toBe(true);
    expect(plan.weights.every((w) => w.date < plan.today)).toBe(true);
    expect(plan.override.date > plan.today).toBe(true);
  });

  it('completed days have every template slot recorded', () => {
    for (const now of NOONS) {
      const plan = buildDemoPlan(now);
      for (const date of plan.completions) {
        const planned = plan.weekly
          .filter((w) => w.weekday === isoWeekday(date))
          .map((w) => w.slot);
        const recorded = new Set(plan.meals.filter((m) => m.date === date).map((m) => m.slot));
        expect([date, planned.filter((s) => !recorded.has(s))]).toEqual([date, []]);
      }
    }
  });

  it('before 9 in the morning today has nothing recorded', () => {
    const plan = buildDemoPlan(new Date('2026-12-23T03:00:00+09:00'));
    expect(plan.today).toBe('2026-12-23');
    expect(plan.meals.some((m) => m.date === plan.today)).toBe(false);
  });

  it('uses only known products and regular slots in the weekly plan', () => {
    const plan = buildDemoPlan(NOONS[0]!);
    const keys = new Set(DEMO_PRODUCTS.map((p) => p.key));
    for (const t of plan.templates) for (const i of t.items) expect(keys.has(i.product)).toBe(true);
    for (const w of plan.weekly) expect(MEAL_SLOTS).toContain(w.slot);
  });
});
