'use client';

import { Plus, Trash2 } from 'lucide-react';
import { NAME_MAX_LENGTH, OUTSIDE_ITEMS_MAX, OUTSIDE_NUTRITION_MAX } from '@diet/shared';
import type { Schemas } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

const FIELDS = [
  ['kcal', 'kcal'],
  ['carbG', '탄(g)'],
  ['proteinG', '단(g)'],
  ['fatG', '지(g)'],
] as const;
type NutritionKey = (typeof FIELDS)[number][0];

type AiOriginal = Schemas['OutsideItemAiOriginalDto'];

/**
 * 식단 외 식사의 메뉴 한 줄 초안 (DEC-103). 빈 칸은 미상(null), 0 은 확인된 0.
 * ai: AI 추정 초안으로 채운 줄이면 AI 가 처음 준 이름과 값(DEC-106·111). 화면에 표시하지 않고
 * 저장할 때 출처와 함께 실어 보낸다 — 고쳤는지는 서버가 이 값과 견주어 정한다.
 * original 이 없는 것은 원래 값을 남기기 전에 저장된 줄이며, 그때는 저장된 내용(base)과 견주어 화면이 알려 준다.
 */
export type OutsideLine = { key: string; name: string } & { [K in NutritionKey]: string } & {
  ai?: { original: AiOriginal } | { original: null; base: string; edited: boolean };
};

/** 줄의 내용(이름·값)을 한 문자열로. 원래 값이 없는 예전 AI 줄을 고쳤는지 견주는 데 쓴다 */
const lineContent = (l: OutsideLine): string =>
  JSON.stringify([l.name.trim(), ...FIELDS.map(([k]) => l[k].trim())]);

let seq = 0;
export function emptyOutsideLine(): OutsideLine {
  seq += 1;
  return { key: `line-${seq}`, name: '', kcal: '', carbG: '', proteinG: '', fatG: '' };
}

/** 저장된 줄에서 초안을 만든다. 줄이 없으면 빈 줄 하나로 시작한다 */
export function outsideLinesFrom(items: Schemas['OutsideItemDto'][]): OutsideLine[] {
  if (items.length === 0) return [emptyOutsideLine()];
  return items.map((i) => {
    const line: OutsideLine = {
      key: i.id,
      name: i.name,
      kcal: i.nutrition.kcal?.toString() ?? '',
      carbG: i.nutrition.carbG?.toString() ?? '',
      proteinG: i.nutrition.proteinG?.toString() ?? '',
      fatG: i.nutrition.fatG?.toString() ?? '',
    };
    // 다시 저장해도 출처와 원래 값이 남게 들고 있는다
    if (i.source !== 'ai_estimate') return line;
    return i.aiOriginal
      ? { ...line, ai: { original: i.aiOriginal } }
      : { ...line, ai: { original: null, base: lineContent(line), edited: i.aiEdited } };
  });
}

/** AI 추정 결과(`POST /ai/meal-estimate`)로 초안 줄을 만든다. 추정하지 못한 칸(null)은 빈 칸으로 둔다 */
export function outsideLinesFromEstimate(items: Schemas['EstimatedItemDto'][]): OutsideLine[] {
  return items.map((i) => {
    const line: OutsideLine = {
      ...emptyOutsideLine(),
      name: i.name,
      kcal: i.kcal?.toString() ?? '',
      carbG: i.carbG?.toString() ?? '',
      proteinG: i.proteinG?.toString() ?? '',
      fatG: i.fatG?.toString() ?? '',
    };
    const { name, kcal, carbG, proteinG, fatG } = i;
    return { ...line, ai: { original: { name, kcal, carbG, proteinG, fatG } } };
  });
}

/** 다시 추정할 때 보내는 지금 폼의 줄. 이름이 있고 값이 올바른 줄만 */
export function outsideLinesForRetry(lines: OutsideLine[]) {
  return filled(lines)
    .filter((l) => l.name.trim() !== '' && FIELDS.every(([k]) => validNumber(l[k])))
    .map((l) => ({
      name: l.name.trim(),
      kcal: num(l.kcal),
      carbG: num(l.carbG),
      proteinG: num(l.proteinG),
      fatG: num(l.fatG),
    }));
}

const num = (s: string): number | null => (s.trim() === '' ? null : Number(s));

const isBlank = (l: OutsideLine) =>
  l.name.trim() === '' && FIELDS.every(([k]) => l[k].trim() === '');

/** 아무것도 적지 않은 줄은 보내지 않는다 */
const filled = (lines: OutsideLine[]) => lines.filter((l) => !isBlank(l));

/** 서버 검증과 같은 규칙: 0 이상 상한 이하, 소수 셋째 자리까지. 빈 칸은 미상이라 통과 */
function validNumber(s: string): boolean {
  if (s.trim() === '') return true;
  const n = Number(s);
  return (
    Number.isFinite(n) &&
    n >= 0 &&
    n <= OUTSIDE_NUTRITION_MAX &&
    Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6
  );
}

/** 이름만 적고 영양 네 칸을 모두 비운 줄: AI 에게 '적어 둔 메뉴' 로 보내는 줄이다 (DEC-114) */
const isNameOnly = (l: OutsideLine) =>
  l.name.trim() !== '' && FIELDS.every(([k]) => l[k].trim() === '');

/** 이름만 적어 둔 줄. AI 추정 요청의 menuNames 가 된다 */
export function outsideLinesNameOnly(lines: OutsideLine[]): OutsideLine[] {
  return lines.filter(isNameOnly);
}

/** 값을 적어 둔 줄이 있는가. 사진으로 메뉴를 통째로 바꾸기 전에 묻는 기준이다(이름만 적은 줄은 AI 가 받아 쓴다) */
export function outsideLinesHaveValues(lines: OutsideLine[]): boolean {
  return filled(lines).some((l) => !isNameOnly(l));
}

/**
 * 사진 없이 이름만으로 추정한 결과를 끼워 넣는다 (DEC-114): 보냈던 줄(sentKeys)의 자리에 결과를 넣고
 * 값을 적어 둔 줄과 기다리는 사이 새로 적은 줄은 그대로 둔다. 빈 줄은 뺀다
 */
export function outsideLinesFillNames(
  lines: OutsideLine[],
  sentKeys: ReadonlySet<string>,
  estimated: OutsideLine[],
): OutsideLine[] {
  const kept = lines.filter((l) => !isBlank(l) && !sentKeys.has(l.key));
  const fill = estimated.slice(0, Math.max(0, OUTSIDE_ITEMS_MAX - kept.length));
  const out: OutsideLine[] = [];
  let placed = false;
  for (const l of lines) {
    if (isBlank(l)) continue;
    if (!sentKeys.has(l.key)) out.push(l);
    else if (!placed) {
      out.push(...fill);
      placed = true;
    }
  }
  if (!placed) out.push(...fill);
  return out;
}

/** 한 글자라도 적었는가(안내 문구를 처음부터 띄우지 않기 위해) */
export function outsideLinesTouched(lines: OutsideLine[]): boolean {
  return filled(lines).length > 0;
}

/** 저장할 수 없는 이유. 저장할 수 있으면 null */
export function outsideLinesProblem(lines: OutsideLine[]): string | null {
  if (filled(lines).length === 0)
    return '식단 외 식사는 메뉴 이름을 하나 이상 입력해야 저장됩니다.';
  for (const [idx, l] of lines.entries()) {
    if (isBlank(l)) continue;
    if (l.name.trim() === '') return `메뉴 ${idx + 1}의 이름을 입력해 주세요.`;
    if (!FIELDS.every(([k]) => validNumber(l[k]))) {
      return `메뉴 ${idx + 1}의 영양 값을 확인해 주세요. 0 이상 ${OUTSIDE_NUTRITION_MAX.toLocaleString('ko-KR')} 이하, 소수 셋째 자리까지 적을 수 있습니다.`;
    }
  }
  return null;
}

/** 요청 본문의 outsideItems */
export function outsideLinesBody(lines: OutsideLine[]) {
  return filled(lines).map((l) => ({
    name: l.name.trim(),
    kcal: num(l.kcal),
    carbG: num(l.carbG),
    proteinG: num(l.proteinG),
    fatG: num(l.fatG),
    // 출처는 AI 초안 줄에만 싣는다 (DEC-106). 원래 값을 함께 보내면 고쳤는지는 서버가 정한다 (DEC-111)
    ...(l.ai
      ? {
          source: 'ai_estimate' as const,
          ...(l.ai.original
            ? { aiOriginal: l.ai.original }
            : { aiEdited: l.ai.edited || lineContent(l) !== l.ai.base }),
        }
      : {}),
  }));
}

/** 변경 여부 판정용 값 */
export function outsideLinesKey(lines: OutsideLine[]) {
  return filled(lines).map((l) => [l.name.trim(), ...FIELDS.map(([k]) => l[k].trim())]);
}

/** 메뉴 여러 줄 입력: 줄마다 이름 + 열량·탄단지(선택). 수량 칸은 없다 (DEC-103) */
export function OutsideItemsInput({
  lines,
  onChange,
  idPrefix,
}: {
  lines: OutsideLine[];
  onChange: (lines: OutsideLine[]) => void;
  idPrefix: string;
}) {
  const set = (key: string, patch: Partial<OutsideLine>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <div className="flex flex-col gap-3">
      {lines.map((l, idx) => (
        <div key={l.key} className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label={`메뉴 ${idx + 1}`} htmlFor={`${idPrefix}-name-${idx}`}>
                <Input
                  id={`${idPrefix}-name-${idx}`}
                  value={l.name}
                  maxLength={NAME_MAX_LENGTH}
                  onChange={(e) => set(l.key, { name: e.target.value })}
                  placeholder={idx === 0 ? '예: 김치찌개 1인분' : undefined}
                />
              </Field>
            </div>
            {lines.length > 1 ? (
              <button
                type="button"
                aria-label={`메뉴 ${idx + 1} 삭제`}
                className="mb-1 rounded-md p-2 text-muted-foreground hover:text-foreground"
                onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
              >
                <Trash2 className="size-4" />
              </button>
            ) : null}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {FIELDS.map(([k, label]) => (
              <Field key={k} label={label} htmlFor={`${idPrefix}-${k}-${idx}`}>
                <Input
                  id={`${idPrefix}-${k}-${idx}`}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  value={l[k]}
                  onChange={(e) => set(l.key, { [k]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        </div>
      ))}
      {lines.length < OUTSIDE_ITEMS_MAX ? (
        <Button
          variant="ghost"
          className="h-8 self-start px-2 text-xs"
          onClick={() => onChange([...lines, emptyOutsideLine()])}
        >
          <Plus className="size-4" /> 메뉴 추가
        </Button>
      ) : null}
      <p className="text-xs text-muted-foreground">
        비운 칸은 &apos;미확인&apos; 으로 남습니다. 메뉴 이름만 적어도 영양 값이 저절로 채워지지는
        않습니다.
      </p>
    </div>
  );
}
