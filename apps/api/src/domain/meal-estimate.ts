/**
 * 식사 사진 AI 추정 결과 정리 (단계 6, DEC-106). 순수 함수.
 * 모델이 돌려준 줄을 식단 외 식사의 메뉴 줄 규칙(DEC-103)에 맞춘다.
 * 서버는 숫자를 지어내지 않는다: 쓸 수 없는 값은 null(미상)로 두고, 합계를 만들거나 빈 칸을 채우지 않는다.
 */
import { NAME_MAX_LENGTH, OUTSIDE_ITEMS_MAX, OUTSIDE_NUTRITION_MAX } from '@diet/shared';

/** 모델 출력 그대로 (구조만 검증된 상태) */
export interface RawMealEstimate {
  foodFound: boolean;
  items: {
    name: string;
    kcal: number | null;
    carbG: number | null;
    proteinG: number | null;
    fatG: number | null;
  }[];
}

/** 메뉴 줄 초안. 값은 기록 저장(`outsideItems[]`)에 그대로 보낼 수 있다 */
export interface EstimatedItem {
  name: string;
  kcal: number | null;
  carbG: number | null;
  proteinG: number | null;
  fatG: number | null;
}

/** 0 이상 상한 이하의 유한한 수만 남기고 소수 셋째 자리로 맞춘다. 그 밖은 미상 */
function cleanNumber(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v < 0 || v > OUTSIDE_NUTRITION_MAX) return null;
  return Math.round(v * 1000) / 1000;
}

/** 줄바꿈·연속 공백을 한 칸으로 줄이고 길이를 맞춘다 */
function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX_LENGTH).trim();
}

/**
 * 모델 출력 → 메뉴 줄 초안. 음식이 없다고 했거나 이름 있는 줄이 하나도 없으면 빈 배열(호출한 쪽이 422 로 답한다).
 * 이름이 빈 줄은 버리고, 줄 수는 상한까지만 남긴다.
 */
export function normalizeEstimate(raw: RawMealEstimate): EstimatedItem[] {
  if (!raw.foodFound) return [];
  const items: EstimatedItem[] = [];
  for (const it of raw.items) {
    const name = cleanName(it.name);
    if (!name) continue;
    items.push({
      name,
      kcal: cleanNumber(it.kcal),
      carbG: cleanNumber(it.carbG),
      proteinG: cleanNumber(it.proteinG),
      fatG: cleanNumber(it.fatG),
    });
    if (items.length >= OUTSIDE_ITEMS_MAX) break;
  }
  return items;
}

/** 메뉴 한 줄의 이름과 값. 생략·null 은 미상 */
export interface MenuLineValues {
  name: string;
  kcal?: number | null;
  carbG?: number | null;
  proteinG?: number | null;
  fatG?: number | null;
}

/**
 * 저장하려는 줄이 AI 가 처음 준 줄과 다른가 (DEC-111). 이름은 앞뒤 공백을 빼고, 값은 미상(null)까지 같아야 같다.
 * 고쳤다가 되돌린 줄은 고치지 않은 줄이다
 */
export function outsideItemEdited(current: MenuLineValues, original: MenuLineValues): boolean {
  if (current.name.trim() !== original.name.trim()) return true;
  return (['kcal', 'carbG', 'proteinG', 'fatG'] as const).some(
    (k) => (current[k] ?? null) !== (original[k] ?? null),
  );
}
