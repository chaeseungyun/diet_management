import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDemoStatus, getMe } from '@/lib/api';
import { buttonClasses } from '@/components/ui/button';
import { DemoStart } from '@/components/demo/demo-start';

export const metadata = { title: '체험하기 · 끼니로그' };

/**
 * 체험 진입 (DEC-113). 가입하지 않고 써 보려는 사람에게 건네는 주소다(포트폴리오 링크).
 * 누르기 전에 무엇이 만들어지고 언제 지워지는지 알려 준다. 이미 로그인했으면 오늘 화면으로 보낸다.
 */
export default async function DemoPage() {
  const [me, demo] = await Promise.all([getMe(), getDemoStatus()]);
  if (me) redirect('/');

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-12">
      <p className="text-sm font-semibold text-muted-foreground">끼니로그</p>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold leading-tight">가입 없이 바로 써 보기</h1>
        <p className="text-muted-foreground">
          정해 둔 식단대로 먹는 사람을 위한 기록 앱입니다. 끼니를 체크하면 영양 합계가 쌓이고 집에
          있는 식품의 남은 양이 함께 줄어듭니다.
        </p>
      </div>
      {demo ? (
        <>
          <ul className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
            <li>식품·식단·식단표와 지난 2주의 기록이 든 체험 계정을 하나 만들어 드립니다.</li>
            <li>실제 서버에 저장되는 진짜 계정이라 기록·수정·취소가 모두 그대로 동작합니다.</li>
            <li>
              체험 계정과 그 안의 데이터는 {demo.ttlHours}시간 뒤 지워집니다. 개인 정보는 받지
              않습니다.
            </li>
          </ul>
          <DemoStart variant="default" label="체험 시작하기" />
        </>
      ) : (
        <p className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
          지금은 체험 계정을 열어 두지 않았습니다.
        </p>
      )}
      <Link href="/login" className={buttonClasses('ghost', 'default', 'w-full')}>
        앱 소개와 카카오 로그인 보기
      </Link>
    </main>
  );
}
