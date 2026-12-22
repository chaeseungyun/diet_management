import { apiGet, type Schemas } from '@/lib/api';
import { Page } from '@/components/shell/page';
import { AiSettings } from '@/components/settings/ai-settings';

/** AI 사진 추정 설정 (S-75, DEC-110): AI 사진 분석으로 메뉴 채우기를 켜고 끈다(동의·철회) */
export default async function AiSettingsPage() {
  const ai = await apiGet<Schemas['AiStatusDto']>('/ai/status');
  return (
    <Page title="AI 사진 추정" back="/settings">
      <AiSettings
        // 다른 기기에서 바뀐 값으로 돌아왔을 때 서버 값으로 다시 그린다
        key={String(ai.consented)}
        initial={ai}
      />
    </Page>
  );
}
