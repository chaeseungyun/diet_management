'use client';

import { useState } from 'react';
import type { Schemas } from '@/lib/api';
import { api } from '@/lib/client';
import { Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBanner, useStatus } from '@/components/ui/status';
import { AiConsentNotice } from '@/components/day/meal-estimate';

type AiStatus = Schemas['AiStatusDto'];

/** S-75 AI 사진 추정: 한 번 받는 안내·동의를 여기서 다시 보고 켜고 끈다 (DEC-106·110) */
export function AiSettings({ initial }: { initial: AiStatus }) {
  const { status, run } = useStatus();
  const [ai, setAi] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function set(agreed: boolean) {
    setBusy(true);
    try {
      const next = await run(
        () => api<AiStatus>('PUT', '/ai/consent', { agreed }),
        agreed ? '사진으로 채우기를 켰어요' : '사진으로 채우기를 껐어요',
      );
      setAi(next);
    } catch {
      // 배너가 표시한다
    } finally {
      setBusy(false);
    }
  }

  if (!ai.mealEstimate) {
    return (
      <Card className="p-3 text-sm text-muted-foreground">
        지금은 사진으로 채우기를 쓸 수 없어요. 메뉴와 영양은 직접 적을 수 있어요.
      </Card>
    );
  }

  return (
    <>
      <Section title="사진으로 메뉴 채우기">
        <Card className="flex flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block font-medium">
                {ai.consented ? '켜져 있어요' : '꺼져 있어요'}
              </span>
              <span className="block text-xs text-muted-foreground">
                {ai.consented
                  ? `오늘 ${ai.remainingToday}번 더 쓸 수 있어요 (하루 ${ai.dailyLimit}번까지).`
                  : '식단 외 식사·추가 간식에서 올린 사진으로 메뉴와 영양을 채워요.'}
              </span>
            </span>
            <Button
              variant={ai.consented ? 'outline' : 'default'}
              className="shrink-0"
              disabled={busy}
              onClick={() => set(!ai.consented)}
            >
              {ai.consented ? '끄기' : '동의하고 켜기'}
            </Button>
          </div>
          <StatusBanner status={status} />
        </Card>
      </Section>
      <Section title="알아 두세요">
        <AiConsentNotice showWhereToTurnOff={false} />
        <p className="text-xs text-muted-foreground">
          끄면 그 뒤로는 사진을 보내지 않아요. 이미 저장한 기록과 영양 값은 그대로 남아요.
        </p>
      </Section>
    </>
  );
}
