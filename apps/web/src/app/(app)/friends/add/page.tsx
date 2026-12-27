import { apiGet, getMe, type Schemas } from '@/lib/api';
import { Page, Section } from '@/components/shell/page';
import { EmptyState } from '@/components/ui/card';
import { InvitePanel } from '@/components/friends/invite-panel';

/** 친구 추가 (S-81, 공유-1a 는 초대 링크만. 친구 코드·QR 은 공유-1b) */
export default async function FriendAddPage() {
  const [invites, me] = await Promise.all([
    apiGet<Schemas['FriendInviteDto'][]>('/friend-invites'),
    getMe(),
  ]);
  return (
    <Page title="친구 추가" back="/friends">
      <Section title="초대 링크">
        {me?.guestExpiresAt ? (
          // 체험 계정은 실제 사용자와 친구가 될 수 없다 (DEC-113)
          <EmptyState>
            체험 계정에서는 초대 링크를 만들 수 없습니다. 카카오로 시작하면 친구를 초대해 서로의
            끼니를 볼 수 있습니다.
          </EmptyState>
        ) : (
          <InvitePanel initial={invites} />
        )}
      </Section>
    </Page>
  );
}
