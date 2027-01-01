'use client';

import { useState } from 'react';
import type { Schemas } from '@/lib/api';
import { api } from '@/lib/client';
import { Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBanner, useStatus } from '@/components/ui/status';
import { AiConsentNotice, ESTIMATE_LABEL } from '@/components/day/meal-estimate';

type AiStatus = Schemas['AiStatusDto'];

/** S-75 AI 추정: 한 번 받는 안내·동의를 여기서 다시 보고 켜고 끈다 (DEC-106·110) */
export function AiSettings({ initial }: { initial: AiStatus }) {
  const { status, run } = useStatus();
  const [ai, setAi] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function set(agreed: boolean) {
    setBusy(true);
    try {
      const next = await run(
        () => api<AiStatus>('PUT', '/ai/consent', { agreed }),
        agreed ? 'AI 추정을 켰습니다' : 'AI 추정을 껐습니다',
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
        지금은 AI 추정을 쓸 수 없습니다. 메뉴와 영양은 직접 적을 수 있습니다.
      </Card>
    );
  }

  return (
    <>
      <Section title={ESTIMATE_LABEL}>
        <Card className="flex flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block font-medium">
                {ai.consented ? '켜져 있습니다' : '꺼져 있습니다'}
              </span>
              <span className="block text-xs text-muted-foreground">
                {ai.consented
                  ? `오늘 ${ai.remainingToday}번 더 쓸 수 있습니다 (하루 ${ai.dailyLimit}번까지).`
                  : '식단 외 식사·추가 간식에서 올린 사진이나 적어 둔 메뉴 이름으로 AI가 메뉴와 열량·탄단지를 채웁니다.'}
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
      <Section title="알아 둘 점">
        <AiConsentNotice showWhereToTurnOff={false} />
        <p className="text-xs text-muted-foreground">
          끄면 그 뒤로는 사진과 메뉴 이름을 보내지 않습니다. 이미 저장한 기록과 영양 값은 그대로
          남습니다.
        </p>
      </Section>
    </>
  );
}
