import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui/card';

const STEPS: { title: string; body: string; link?: { href: string; label: string } }[] = [
  {
    title: '끼니 기록',
    body: "아래 끼니의 '먹었음' 을 누르면 영양 합계가 오르고 그 식품의 남은 양이 함께 줄어듭니다. 기록을 취소하면 되돌아옵니다.",
  },
  {
    title: '남은 양과 떨어질 날',
    body: '식단표대로 먹으면 어느 식품이 언제 떨어지는지 계산합니다.',
    link: { href: '/products', label: '식품' },
  },
  {
    title: '지난 2주의 기록',
    body: '모르는 값은 0 으로 치지 않고 평균에서 뺍니다.',
    link: { href: '/stats', label: '통계' },
  },
];

/**
 * 체험 계정의 오늘 화면 안내 (DEC-113). 잠깐 둘러보는 사람이 이 앱의 핵심(기록 → 영양·남은 양이 함께 바뀜)을
 * 바로 해 볼 수 있게 한다. 끼니 카드를 화면 밖으로 밀어내지 않도록 짧게 쓴다. 일반 계정에는 그리지 않는다.
 */
export function DemoGuide() {
  return (
    <Card className="flex flex-col gap-2.5 border-info-foreground/40 p-4">
      <div>
        <h2 className="font-semibold">체험 계정으로 둘러보기</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          식품·식단·식단표와 지난 2주의 기록이 예시로 들어 있습니다. 마음대로 고쳐도 됩니다.
        </p>
      </div>
      <ol className="flex flex-col gap-2">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex items-start gap-2.5">
            <span
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
              aria-hidden
            >
              {i + 1}
            </span>
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              <span className="text-sm font-medium text-foreground">{s.title}</span>
              <span className="mx-1.5" aria-hidden>
                ·
              </span>
              {s.body}
              {s.link ? (
                <Link
                  href={s.link.href}
                  className="ml-1.5 inline-flex items-center font-medium text-accent-foreground"
                >
                  {s.link.label}
                  <ChevronRight className="size-3.5" />
                </Link>
              ) : null}
            </p>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted-foreground">
        체험 계정에서는 AI 사진 분석과 친구 초대를 쓸 수 없고, 체험 데이터는 카카오 계정으로
        옮겨지지 않습니다.
      </p>
    </Card>
  );
}
