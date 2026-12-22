import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { apiFetch, getMe, type Schemas } from '@/lib/api';
import { Page, Section } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { LogoutButton } from '@/components/logout-button';
import { ProfileForm } from '@/components/settings/profile-form';
import { ThemeToggle } from '@/components/settings/theme-toggle';

/** 설정 홈 (S-70). 계정 삭제 화면은 단계 2 */
export default async function SettingsPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  // AI 추정이 꺼진 서버에서는 바로가기를 두지 않는다. 상태를 못 읽어도 설정 화면은 뜬다
  const aiRes = await apiFetch('/ai/status').catch(() => null);
  const ai = aiRes?.ok ? ((await aiRes.json()) as Schemas['AiStatusDto']) : null;
  const links: [string, string, string][] = [
    ['/friends', '친구', '초대 링크로 친구 맺기·친구의 하루 보기'],
    ['/settings/sharing', '공유 설정', '내 끼니 공개 범위·친구별로 보이기'],
    ['/settings/goals', '목표', '체중·열량·단백질 목표와 이력'],
    ['/weight', '체중', '추이·평균·목표까지'],
    ['/settings/notifications', '알림', '끼니별 알림 시각·재알림·이 기기 알림 켜기'],
    ...(ai?.mealEstimate
      ? ([['/settings/ai', 'AI 사진 추정', 'AI 사진 분석으로 메뉴·영양 채우기 켜고 끄기']] as [
          string,
          string,
          string,
        ][])
      : []),
    ['/settings/install', '앱 설치', '홈 화면에 추가하는 방법·이 기기의 알림 지원 여부'],
  ];
  return (
    <Page title="더보기" actions={<LogoutButton />}>
      <Link href="/settings/profile" aria-label="프로필 편집">
        <Card className="flex items-center gap-3 p-3">
          <Avatar
            userId={me.id}
            nickname={me.nickname}
            avatarId={me.avatarId}
            className="size-14 text-xl"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{me.nickname}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {me.statusMessage ?? '사진·상태 메시지를 정해 보세요'}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </Card>
      </Link>
      <ProfileForm me={me} />
      <Section title="테마">
        <ThemeToggle />
      </Section>
      <Section title="바로가기">
        <ul className="flex flex-col gap-2">
          {links.map(([href, label, desc]) => (
            <li key={href}>
              <Link href={href}>
                <Card className="flex items-center justify-between p-3">
                  <span>
                    <span className="font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{desc}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <p className="text-xs text-muted-foreground">
        계정 삭제 화면은 단계 2 에서 추가됩니다. 계정 삭제는 운영 문서의 절차를 따릅니다.
      </p>
    </Page>
  );
}
