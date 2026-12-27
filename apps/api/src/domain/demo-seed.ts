/**
 * 체험 계정의 예시 데이터 계획 (DEC-113). 순수 계산이다: 지금 시각을 받아 "무엇을 어느 날짜에 넣을지" 만 정하고
 * DB 는 건드리지 않는다. 실제로 넣는 일은 `demo/demo-seed.service` 가 기존 서비스를 거쳐서 한다.
 *
 * 체험 계정에만 쓰는 가상의 일반 식품이다. 실제 사용자 계정의 기본값으로 쓰지 않는다.
 */
import {
  DEFAULT_TIMEZONE,
  todayIn,
  type AnySlot,
  type MealSlot,
  type StockUnit,
} from '@diet/shared';
import { addDays, isoWeekday, type DateString } from './dates';

/** 오늘 이전 며칠을 채우는가 */
export const DEMO_HISTORY_DAYS = 14;
/** 체험 계정의 시간대. 날짜·시각을 모두 이 시간대로 만든다 */
export const DEMO_TIMEZONE = DEFAULT_TIMEZONE;
/** Asia/Seoul 은 서머타임이 없어 고정 오프셋으로 충분하다 */
const DEMO_UTC_OFFSET = '+09:00';

/** 기록이 만들어진 것으로 볼 시각(HH:MM, 체험 시간대). 원장·기록의 시각을 과거로 옮길 때 쓴다 */
export const DEMO_SLOT_TIMES: Record<AnySlot, string> = {
  breakfast: '08:00',
  lunch: '12:30',
  afternoon_snack: '16:00',
  dinner: '19:00',
  evening_snack: '21:30',
  extra: '21:00',
};
/** 입고(구매 받음) 시각 */
export const DEMO_RECEIPT_TIME = '10:00';
/** 계정·식품·처음 가지고 있던 양이 만들어진 시각(첫날) */
export const DEMO_START_TIME = '07:00';
export const DEMO_WEIGHT_TIME = '07:30';
export const DEMO_COMPLETION_TIME = '22:00';

export const DEMO_ACTIVE_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'afternoon_snack', 'dinner'];

export type DemoProductKey =
  'chicken' | 'rice' | 'oatmeal' | 'milk' | 'yogurt' | 'bar' | 'banana' | 'egg' | 'sauce';

export interface DemoProduct {
  key: DemoProductKey;
  name: string;
  stockUnit: StockUnit;
  unitLabel?: string;
  /** 포장 1개 = 재고 단위 N */
  unitsPerPackage: number;
  packWeightG?: number;
  /** false = 소스처럼 남은 양을 세지 않는다 (D-09) */
  isStockTracked?: boolean;
  defaultServingAmount?: number;
  /** 첫날 가지고 있던 양(재고 단위) */
  initialStock?: number;
  nutrition: {
    basisAmount: number;
    basisUnit: StockUnit;
    kcal: number;
    carbG: number;
    proteinG: number;
    fatG: number;
    source: 'label' | 'manual_estimate';
  };
}

export interface DemoItem {
  product: DemoProductKey;
  quantity: number;
  unit: StockUnit;
}

export type DemoTemplateKey = 'breakfast' | 'lunch' | 'snack' | 'dinner';

export interface DemoTemplate {
  key: DemoTemplateKey;
  name: string;
  items: DemoItem[];
}

export interface DemoOutsideItem {
  name: string;
  kcal?: number;
  carbG?: number;
  proteinG?: number;
  fatG?: number;
}

export type DemoMeal = { date: DateString; slot: AnySlot } & (
  | { status: 'skipped' }
  | { status: 'eaten'; kind: 'home'; items: DemoItem[] }
  | { status: 'eaten'; kind: 'outside'; outsideItems: DemoOutsideItem[] }
);

export interface DemoPurchase {
  product: DemoProductKey;
  /** 포장 단위 수량 */
  quantity: number;
  date: DateString;
  /** false = 배송 중(남은 양에 넣지 않는다) */
  received: boolean;
}

export interface DemoPlan {
  today: DateString;
  /** 기록이 시작되는 날 = 가입일로 볼 날 */
  startDate: DateString;
  products: DemoProduct[];
  templates: DemoTemplate[];
  weekly: { weekday: number; slot: MealSlot; template: DemoTemplateKey }[];
  goal: {
    targetWeightKg: number;
    dailyKcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
  };
  purchases: DemoPurchase[];
  /** 날짜·끼니 순 */
  meals: DemoMeal[];
  /** 하루 완료로 둘 날 */
  completions: DateString[];
  weights: { date: DateString; weightKg: number }[];
  /** 앞날의 날짜 예외 하나(자유 끼니로 바꿈) */
  override: { date: DateString; slot: MealSlot; note: string };
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    key: 'chicken',
    name: '닭가슴살',
    stockUnit: 'ea',
    unitLabel: '팩',
    unitsPerPackage: 30,
    packWeightG: 100,
    initialStock: 14,
    nutrition: {
      basisAmount: 100,
      basisUnit: 'g',
      kcal: 110,
      carbG: 1,
      proteinG: 23,
      fatG: 1.5,
      source: 'label',
    },
  },
  {
    key: 'rice',
    name: '현미밥',
    stockUnit: 'ea',
    unitLabel: '개',
    unitsPerPackage: 24,
    packWeightG: 210,
    initialStock: 12,
    nutrition: {
      basisAmount: 1,
      basisUnit: 'ea',
      kcal: 315,
      carbG: 68,
      proteinG: 6.5,
      fatG: 2,
      source: 'label',
    },
  },
  {
    key: 'oatmeal',
    name: '오트밀',
    stockUnit: 'g',
    unitsPerPackage: 1000,
    initialStock: 1000,
    nutrition: {
      basisAmount: 100,
      basisUnit: 'g',
      kcal: 380,
      carbG: 67,
      proteinG: 13,
      fatG: 7,
      source: 'label',
    },
  },
  {
    key: 'milk',
    name: '우유',
    stockUnit: 'ml',
    unitsPerPackage: 900,
    initialStock: 1500,
    nutrition: {
      basisAmount: 100,
      basisUnit: 'ml',
      kcal: 65,
      carbG: 4.7,
      proteinG: 3.2,
      fatG: 3.6,
      source: 'label',
    },
  },
  {
    key: 'yogurt',
    name: '그릭요거트',
    stockUnit: 'g',
    unitsPerPackage: 450,
    initialStock: 800,
    nutrition: {
      basisAmount: 100,
      basisUnit: 'g',
      kcal: 95,
      carbG: 4,
      proteinG: 9,
      fatG: 5,
      source: 'label',
    },
  },
  {
    key: 'bar',
    name: '프로틴바',
    stockUnit: 'ea',
    unitLabel: '개',
    unitsPerPackage: 12,
    initialStock: 11,
    nutrition: {
      basisAmount: 1,
      basisUnit: 'ea',
      kcal: 190,
      carbG: 18,
      proteinG: 15,
      fatG: 7,
      source: 'label',
    },
  },
  {
    key: 'banana',
    name: '바나나',
    stockUnit: 'ea',
    unitLabel: '개',
    unitsPerPackage: 6,
    initialStock: 7,
    nutrition: {
      basisAmount: 1,
      basisUnit: 'ea',
      kcal: 93,
      carbG: 24,
      proteinG: 1.1,
      fatG: 0.3,
      source: 'manual_estimate',
    },
  },
  {
    key: 'egg',
    name: '달걀',
    stockUnit: 'ea',
    unitLabel: '개',
    unitsPerPackage: 30,
    initialStock: 12,
    nutrition: {
      basisAmount: 1,
      basisUnit: 'ea',
      kcal: 72,
      carbG: 0.4,
      proteinG: 6.3,
      fatG: 5,
      source: 'manual_estimate',
    },
  },
  {
    key: 'sauce',
    name: '스리라차 소스',
    stockUnit: 'g',
    unitsPerPackage: 1,
    isStockTracked: false,
    defaultServingAmount: 10,
    nutrition: {
      basisAmount: 100,
      basisUnit: 'g',
      kcal: 93,
      carbG: 19,
      proteinG: 2,
      fatG: 1,
      source: 'label',
    },
  },
];

export const DEMO_TEMPLATES: DemoTemplate[] = [
  {
    key: 'breakfast',
    name: '오트밀 아침',
    items: [
      { product: 'oatmeal', quantity: 50, unit: 'g' },
      { product: 'milk', quantity: 200, unit: 'ml' },
      { product: 'banana', quantity: 1, unit: 'ea' },
    ],
  },
  {
    key: 'lunch',
    name: '닭가슴살 도시락',
    items: [
      { product: 'chicken', quantity: 1, unit: 'ea' },
      { product: 'rice', quantity: 1, unit: 'ea' },
      { product: 'sauce', quantity: 10, unit: 'g' },
    ],
  },
  {
    key: 'snack',
    name: '요거트 간식',
    items: [
      { product: 'yogurt', quantity: 150, unit: 'g' },
      { product: 'bar', quantity: 1, unit: 'ea' },
    ],
  },
  {
    key: 'dinner',
    name: '저녁 식단',
    items: [
      { product: 'chicken', quantity: 1, unit: 'ea' },
      { product: 'rice', quantity: 1, unit: 'ea' },
      { product: 'egg', quantity: 2, unit: 'ea' },
    ],
  },
];

const WEEKDAY_PLAN: Partial<Record<MealSlot, DemoTemplateKey>> = {
  breakfast: 'breakfast',
  lunch: 'lunch',
  afternoon_snack: 'snack',
  dinner: 'dinner',
};
/** 주말 점심·간식은 자유 끼니로 둔다 (D-18) */
const WEEKEND_PLAN: Partial<Record<MealSlot, DemoTemplateKey>> = {
  breakfast: 'breakfast',
  dinner: 'dinner',
};

const isWeekend = (date: DateString): boolean => isoWeekday(date) >= 6;
const planOf = (date: DateString) => (isWeekend(date) ? WEEKEND_PLAN : WEEKDAY_PLAN);
const templateItems = (key: DemoTemplateKey): DemoItem[] =>
  (DEMO_TEMPLATES.find((t) => t.key === key)?.items ?? []).map((i) => ({ ...i }));

/** 체험 시간대의 날짜·시각을 UTC 시각으로 */
export function demoInstant(date: DateString, time: string): Date {
  return new Date(`${date}T${time}:00${DEMO_UTC_OFFSET}`);
}

/** 체중 기록의 잔물결(kg). 날마다 조금씩 줄되 들쭉날쭉하게 보이도록 */
const WEIGHT_NOISE = [0.1, -0.1, 0.2, 0, -0.1, 0.1, 0.2, -0.1, 0.1, -0.2, 0.1, 0, 0.1, -0.1];
/** 첫날 체중과 하루에 줄어드는 양(kg) */
const WEIGHT_START_KG = 71.8;
const WEIGHT_DAILY_LOSS_KG = 0.1;
/** 체중을 재지 않은 날(며칠 전) */
const WEIGHT_SKIPPED_DAYS_AGO = new Set([11, 6, 2]);

/**
 * 예시 데이터 계획을 만든다. 같은 시각이면 항상 같은 결과다.
 *
 * 평일 10일·주말 4일의 지난 기록에 이런 날을 섞는다(가까운 날부터 센 순서):
 * - 평일 둘째 날: 오후 간식을 기록하지 않음 → 그날은 완료되지 않고, 그 식품의 소진 예측은 '신뢰도 낮음'
 * - 평일 넷째 날: 점심을 식단 외 식사로(영양 입력)
 * - 평일 여섯째 날: 저녁을 식단과 다르게 먹음(수량 바꿈)
 * - 평일 일곱째 날: 오후 간식 안 먹음
 * - 평일 아홉째 날: 추가 간식
 * - 주말 점심(자유 끼니): 식단 외 식사 / 영양을 모르는 식단 외 식사 / 미기록 / 안 먹음
 * 오늘은 아침만 먹은 상태(오전 9시 전이면 아무것도 없음)라 나머지를 직접 눌러 볼 수 있다.
 */
export function buildDemoPlan(now: Date): DemoPlan {
  const today = todayIn(DEMO_TIMEZONE, now);
  const startDate = addDays(today, -DEMO_HISTORY_DAYS);
  const daysAgo = (n: number): DateString => addDays(today, -n);

  // 가까운 날부터
  const past = Array.from({ length: DEMO_HISTORY_DAYS }, (_, i) => daysAgo(i + 1));
  const weekdays = past.filter((d) => !isWeekend(d));
  const weekends = past.filter(isWeekend);

  const unrecordedSnackDay = weekdays[1];
  const outsideLunchDay = weekdays[3];
  const changedDinnerDay = weekdays[5];
  const skippedSnackDay = weekdays[6];
  const extraSnackDay = weekdays[8];

  const meals: DemoMeal[] = [];
  const completions: DateString[] = [];
  for (const date of [...past].reverse()) {
    const plan = planOf(date);
    let complete = true;
    for (const slot of DEMO_ACTIVE_SLOTS) {
      const template = plan[slot];
      if (slot === 'afternoon_snack' && date === unrecordedSnackDay) {
        complete = false;
        continue;
      }
      if (slot === 'afternoon_snack' && date === skippedSnackDay) {
        meals.push({ date, slot, status: 'skipped' });
        continue;
      }
      if (slot === 'lunch' && date === outsideLunchDay) {
        meals.push({
          date,
          slot,
          status: 'eaten',
          kind: 'outside',
          outsideItems: [{ name: '김치찌개 백반', kcal: 620, carbG: 85, proteinG: 28, fatG: 18 }],
        });
        continue;
      }
      if (slot === 'dinner' && date === changedDinnerDay) {
        meals.push({
          date,
          slot,
          status: 'eaten',
          kind: 'home',
          items: [
            { product: 'chicken', quantity: 2, unit: 'ea' },
            { product: 'rice', quantity: 1, unit: 'ea' },
          ],
        });
        continue;
      }
      if (slot === 'lunch' && isWeekend(date)) {
        // 자유 끼니: 주말마다 다르게
        const n = weekends.indexOf(date);
        if (n === 0) {
          meals.push({
            date,
            slot,
            status: 'eaten',
            kind: 'outside',
            outsideItems: [
              { name: '토마토 파스타', kcal: 650, carbG: 90, proteinG: 22, fatG: 20 },
              { name: '그린 샐러드', kcal: 120, carbG: 10, proteinG: 3, fatG: 8 },
            ],
          });
        } else if (n === 1) {
          // 영양을 모르는 끼니: 그날 합계는 '미확인' 이 되고 평균에서 빠진다
          meals.push({
            date,
            slot,
            status: 'eaten',
            kind: 'outside',
            outsideItems: [{ name: '칼국수' }],
          });
        } else if (n === 3) {
          meals.push({ date, slot, status: 'skipped' });
        }
        // n === 2: 미기록으로 둔다(자유 끼니는 완료를 막지 않는다)
        continue;
      }
      if (!template) continue;
      meals.push({ date, slot, status: 'eaten', kind: 'home', items: templateItems(template) });
    }
    if (date === extraSnackDay) {
      meals.push({
        date,
        slot: 'extra',
        status: 'eaten',
        kind: 'home',
        items: [{ product: 'banana', quantity: 1, unit: 'ea' }],
      });
    }
    if (complete) completions.push(date);
  }

  // 오늘: 아침 시각이 지났으면 아침만 먹은 상태
  const todayBreakfast = planOf(today).breakfast;
  if (todayBreakfast && now.getTime() > demoInstant(today, '09:00').getTime()) {
    meals.push({
      date: today,
      slot: 'breakfast',
      status: 'eaten',
      kind: 'home',
      items: templateItems(todayBreakfast),
    });
  }

  const weights = past
    .map((date, i) => ({ date, ago: i + 1 }))
    .filter(({ ago }) => !WEIGHT_SKIPPED_DAYS_AGO.has(ago))
    .map(({ date, ago }) => ({
      date,
      weightKg:
        Math.round(
          (WEIGHT_START_KG -
            (DEMO_HISTORY_DAYS - ago) * WEIGHT_DAILY_LOSS_KG +
            (WEIGHT_NOISE[ago - 1] ?? 0)) *
            10,
        ) / 10,
    }))
    .reverse();

  const weekly: DemoPlan['weekly'] = [];
  for (let weekday = 1; weekday <= 7; weekday += 1) {
    const plan = weekday >= 6 ? WEEKEND_PLAN : WEEKDAY_PLAN;
    for (const slot of DEMO_ACTIVE_SLOTS) {
      const template = plan[slot];
      if (template) weekly.push({ weekday, slot, template });
    }
  }

  return {
    today,
    startDate,
    products: DEMO_PRODUCTS,
    templates: DEMO_TEMPLATES,
    weekly,
    goal: { targetWeightKg: 68, dailyKcal: 1800, proteinG: 110, carbG: 200, fatG: 55 },
    purchases: [
      { product: 'egg', quantity: 1, date: daysAgo(11), received: true },
      { product: 'banana', quantity: 1, date: daysAgo(10), received: true },
      { product: 'rice', quantity: 1, date: daysAgo(9), received: true },
      { product: 'chicken', quantity: 1, date: daysAgo(8), received: true },
      { product: 'milk', quantity: 2, date: daysAgo(8), received: true },
      { product: 'yogurt', quantity: 2, date: daysAgo(8), received: true },
      { product: 'banana', quantity: 2, date: daysAgo(4), received: true },
      // 배송 중: 남은 양에 넣지 않는다
      { product: 'bar', quantity: 1, date: daysAgo(1), received: false },
    ],
    meals,
    completions,
    weights,
    override: { date: addDays(today, 2), slot: 'dinner', note: '저녁 약속' },
  };
}
