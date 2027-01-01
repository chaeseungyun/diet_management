'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AI_ESTIMATE_MAX_PHOTOS, AI_HINT_MAX_LENGTH } from '@diet/shared';
import type { Schemas } from '@/lib/api';
import { ApiError, api, describeError } from '@/lib/client';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { StatusBanner, useStatus } from '@/components/ui/status';
import type { MealPhoto } from './meal-photos';
import {
  outsideLinesFillNames,
  outsideLinesForRetry,
  outsideLinesFromEstimate,
  outsideLinesHaveValues,
  outsideLinesNameOnly,
  type OutsideLine,
} from './outside-items-input';

type AiStatus = Schemas['AiStatusDto'];
type EstimateResponse = Schemas['MealEstimateResponseDto'];

/**
 * 버튼 이름. AI 가 무엇을(메뉴) 하는지가 누르기 전에 보여야 한다 (DEC-112).
 * 무엇으로 채우는지(사진·적어 둔 메뉴 이름)는 그때그때 달라 버튼 아래 한 줄이 말한다 (DEC-114)
 */
export const ESTIMATE_LABEL = 'AI로 메뉴 채우기';

/** 남은 횟수가 이만큼 이하일 때만 알려 준다 */
const REMAINING_NOTICE = 3;

/**
 * 처음 쓸 때 한 번 보이는 안내 (DEC-106). 결과 화면·끼니 카드에는 '추정' 표시를 따로 두지 않으므로
 * 외부 전송과 추정값이라는 점을 여기서 알린다. 보내는 것은 사진·적어 둔 메뉴 이름·설명이다(DEC-114). 보관 문구는 Anthropic 의 상용 데이터 보관 정책 기준(2026-12-22 확인).
 */
export function AiConsentNotice({ showWhereToTurnOff = true }: { showWhereToTurnOff?: boolean }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
      <li>
        올린 식사 사진과 적어 둔 메뉴 이름, 덧붙인 설명을 Anthropic 의 AI(Claude)로 보내 메뉴와
        영양을 추정합니다.
      </li>
      <li>
        Anthropic 은 받은 내용을 30일 안에 지우고 AI 학습에 쓰지 않습니다. 이용 정책 위반으로
        판단되거나 법으로 필요한 경우에는 더 오래 보관할 수 있습니다.
      </li>
      <li>
        결과는 추정값이라 실제와 다를 수 있습니다. 채워진 값은 저장하기 전에 고칠 수 있습니다.
      </li>
      {showWhereToTurnOff ? <li>더보기 → AI 추정에서 언제든 끌 수 있습니다.</li> : null}
    </ul>
  );
}

/**
 * 'AI로 메뉴 채우기' (단계 6b, DEC-106·110·112·114): 올려 둔 식사 사진과 이름만 적어 둔 메뉴로 메뉴 줄 초안을 채운다.
 * 버튼은 하나이고 있는 것을 함께 보낸다: 사진만, 메뉴 이름만, 둘 다.
 * - 사진이 있으면 사진이 끼니 전체이므로 결과로 메뉴를 통째로 바꾼다(값을 적어 둔 줄이 있으면 먼저 묻는다).
 * - 사진이 없으면 이름만 적은 줄만 결과로 바꾸고 값을 적어 둔 줄은 그대로 둔다.
 * 메뉴 줄 아래에 둔다(사진 → 메뉴 → 이 버튼). 이 화면의 다른 문구에 맞춰 습니다체로 쓴다.
 * 결과는 폼에만 들어가고, 사용자가 확인한 뒤 기록을 저장해야 기록이 된다.
 * 서버에 기능이 꺼져 있으면(`GET /ai/status` 의 mealEstimate=false) 아무것도 그리지 않는다.
 */
export function MealEstimate({
  photos,
  lines,
  onFill,
  disabled = false,
  onBusy,
}: {
  /** 이 끼니에 올려 둔 사진(임시 사진 포함) */
  photos: MealPhoto[];
  lines: OutsideLine[];
  /** 추정 결과를 메뉴 줄에 넣는다. 기다리는 사이 바뀐 줄을 잃지 않게 지금 줄을 받아 새 줄을 돌려준다(setState 를 그대로 넘긴다) */
  onFill: (update: (current: OutsideLine[]) => OutsideLine[]) => void;
  /** 사진을 올리는 중이거나 저장 중 */
  disabled?: boolean;
  /** 추정하는 동안 부모가 저장을 막는다(추정 중에 저장하면 결과가 저장된 폼을 덮는다) */
  onBusy?: (busy: boolean) => void;
}) {
  const { status, set } = useStatus();
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [busy, setBusyState] = useState(false);
  // 이 화면에서 한 번이라도 채웠으면 '다시 추정' 과 설명 칸으로 바뀐다
  const [estimated, setEstimated] = useState(false);
  const [hint, setHint] = useState('');
  const [consentOpen, setConsentOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // 실패하면(오프라인 등) 버튼을 보이지 않는다. 직접 입력은 그대로 된다
    api<AiStatus>('GET', '/ai/status')
      .then((s) => {
        if (alive.current) setAi(s);
      })
      .catch(() => undefined);
    return () => {
      alive.current = false;
    };
  }, []);

  if (!ai?.mealEstimate) return null;

  // 보관 기간이 지난 자리는 보낼 사진이 없다
  const photoIds = photos
    .filter((p) => !p.expired)
    .map((p) => p.id)
    .slice(0, AI_ESTIMATE_MAX_PHOTOS);
  const hasPhoto = photoIds.length > 0;
  // 이름만 적어 둔 줄: 처음 채울 때 AI 에게 '적어 둔 메뉴' 로 보낸다
  const named = outsideLinesNameOnly(lines);
  // 다시 추정할 때 보내는 지금 폼의 줄
  const previous = estimated ? outsideLinesForRetry(lines) : [];
  // 보낼 것이 하나도 없으면 누를 수 없다
  const nothingToSend = estimated
    ? !hasPhoto && previous.length === 0 && hint.trim() === ''
    : !hasPhoto && named.length === 0;
  const noQuota = ai.consented && ai.remainingToday <= 0;

  function setBusy(b: boolean) {
    setBusyState(b);
    onBusy?.(b);
  }

  async function estimate() {
    setBusy(true);
    set({ kind: 'idle' });
    try {
      const note = estimated ? hint.trim() : '';
      const res = await api<EstimateResponse>(
        'POST',
        '/ai/meal-estimate',
        estimated
          ? {
              photoIds,
              ...(note ? { hint: note } : {}),
              ...(previous.length > 0 ? { previousItems: previous } : {}),
            }
          : {
              photoIds,
              ...(named.length > 0 ? { menuNames: named.map((l) => l.name.trim()) } : {}),
            },
      );
      // 기다리는 사이 화면을 닫았으면 채우지 않는다
      if (!alive.current) return;
      const drafts = outsideLinesFromEstimate(res.items);
      if (estimated || hasPhoto) onFill(() => drafts);
      else {
        const sent = new Set(named.map((l) => l.key));
        onFill((current) => outsideLinesFillNames(current, sent, drafts));
      }
      setEstimated(true);
      setHint('');
      setAi((cur) => (cur ? { ...cur, remainingToday: res.remainingToday } : cur));
      set({
        kind: 'saved',
        message: 'AI가 메뉴를 채웠습니다. 확인한 뒤 저장해 주세요.',
        long: true,
      });
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiError && e.code === 'AI_CONSENT_REQUIRED') {
        // 다른 기기에서 껐다: 다시 안내하고 동의를 받는다
        setAi((cur) => (cur ? { ...cur, consented: false, consentedAt: null } : cur));
        setConsentOpen(true);
        return;
      }
      if (e instanceof ApiError && e.code === 'AI_DAILY_LIMIT') {
        setAi((cur) => (cur ? { ...cur, remainingToday: 0 } : cur));
      }
      // 실패해도 적어 둔 내용은 그대로다
      set({ kind: 'error', message: describeError(e) });
    } finally {
      setBusy(false);
    }
  }

  // '다시 추정' 은 바꾸려고 누르는 것이라 묻지 않는다. 처음 채울 때, 사진으로 메뉴를 통째로 바꾸면서
  // 값을 적어 둔 줄이 지워질 때만 묻는다(이름만 적은 줄은 AI 가 받아 쓰고, 사진이 없으면 값 있는 줄은 남는다)
  const needsReplaceConfirm = !estimated && hasPhoto && outsideLinesHaveValues(lines);

  /** 버튼: 동의 → (지워질 줄이 있으면) 바꿔도 되는지 → 추정 */
  function start() {
    if (!ai?.consented) {
      setConsentOpen(true);
      return;
    }
    if (needsReplaceConfirm) {
      setReplaceOpen(true);
      return;
    }
    void estimate();
  }

  async function agree() {
    setBusy(true);
    try {
      const next = await api<AiStatus>('PUT', '/ai/consent', { agreed: true });
      if (!alive.current) return;
      setAi(next);
      setConsentOpen(false);
    } catch (e) {
      if (alive.current) {
        setConsentOpen(false);
        set({ kind: 'error', message: describeError(e) });
      }
      return;
    } finally {
      setBusy(false);
    }
    // 동의했으면 바로 이어서 한다
    if (needsReplaceConfirm) setReplaceOpen(true);
    else void estimate();
  }

  const blocked = disabled || busy || nothingToSend || noQuota;
  // 분석 중에는 스피너 대신 색 띠가 흐르는 바탕과 도는 반짝임으로 AI 가 일하고 있음을 보인다 (globals.css .ai-busy)
  // 버튼은 비활성이지만 흐려지면 움직임이 묻히므로 불투명도를 되돌린다
  const buttonClass = cn('self-start', busy && 'ai-busy disabled:opacity-100');
  const icon = <Sparkles className={cn('size-4 text-primary', busy && 'ai-twinkle')} />;

  return (
    <div className="flex flex-col gap-2">
      {estimated ? (
        <>
          <Field label="결과가 다르면 AI에게 알려 주세요 (선택)" htmlFor="ai-hint">
            <Input
              id="ai-hint"
              value={hint}
              maxLength={AI_HINT_MAX_LENGTH}
              disabled={busy}
              onChange={(e) => setHint(e.target.value)}
              placeholder="예: 밥은 반만 먹음"
            />
          </Field>
          <Button variant="outline" className={buttonClass} disabled={blocked} onClick={start}>
            {icon}
            {busy ? 'AI가 다시 추정하는 중…' : 'AI로 다시 추정'}
          </Button>
        </>
      ) : (
        <Button variant="outline" className={buttonClass} disabled={blocked} onClick={start}>
          {icon}
          {busy
            ? hasPhoto
              ? 'AI가 사진을 분석하는 중…'
              : 'AI가 메뉴를 추정하는 중…'
            : ESTIMATE_LABEL}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">
        {noQuota
          ? '오늘 쓸 수 있는 AI 추정 횟수를 다 썼습니다. 직접 적는 것은 그대로 할 수 있습니다.'
          : busy
            ? '10초쯤 걸릴 수 있습니다. 끝나면 위 메뉴가 채워집니다.'
            : estimated
              ? 'AI 추정값이라 실제와 다를 수 있습니다. 채워진 값은 저장 전에 고칠 수 있습니다.'
              : !hasPhoto && named.length === 0
                ? '사진을 올리거나 위에 메뉴 이름을 적으면 AI가 메뉴의 열량·탄단지를 채웁니다.'
                : !hasPhoto
                  ? '적어 둔 메뉴 이름으로 AI가 열량·탄단지를 채웁니다. 추정값이라 실제와 다를 수 있습니다.'
                  : named.length > 0
                    ? '올린 사진과 적어 둔 메뉴 이름을 AI가 함께 분석해 위 메뉴를 채웁니다. 추정값이라 실제와 다를 수 있습니다.'
                    : '올린 사진을 AI가 분석해 위 메뉴 이름과 열량·탄단지를 채웁니다. 추정값이라 실제와 다를 수 있습니다.'}
        {!noQuota && !busy && ai.consented && ai.remainingToday <= REMAINING_NOTICE
          ? ` 오늘 ${ai.remainingToday}번 더 쓸 수 있습니다.`
          : null}
      </p>
      <StatusBanner status={status} />

      <Dialog open={consentOpen} onClose={() => setConsentOpen(false)} title={ESTIMATE_LABEL}>
        <AiConsentNotice />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setConsentOpen(false)}>
            취소
          </Button>
          <Button disabled={busy} onClick={agree}>
            동의하고 시작
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={replaceOpen}
        onClose={() => setReplaceOpen(false)}
        title="적어 둔 메뉴를 바꿀까요?"
      >
        <p className="text-sm">
          값을 적어 둔 메뉴를 지우고 AI가 사진에서 추정한 메뉴로 바꿉니다. 곁들인 내 식품과 사진은
          그대로 둡니다.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => setReplaceOpen(false)}>
            그대로 두기
          </Button>
          <Button
            onClick={() => {
              setReplaceOpen(false);
              void estimate();
            }}
          >
            바꾸기
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
