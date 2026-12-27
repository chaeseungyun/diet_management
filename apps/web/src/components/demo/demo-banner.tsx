import { FlaskConical } from 'lucide-react';

/** '12월 28일 오후 10:20' (사용자 시간대) */
function expiryLabel(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: timezone,
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/**
 * 체험 계정으로 들어와 있다는 띠 (DEC-113). 로그인 영역의 모든 화면 위에 둔다:
 * 여기 적는 것이 곧 지워진다는 것을 어느 화면에서든 알 수 있어야 한다.
 */
export function DemoBanner({ expiresAt, timezone }: { expiresAt: string; timezone: string }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-border bg-info px-4 py-2 text-xs text-info-foreground"
    >
      <span className="flex items-center gap-1.5">
        <FlaskConical className="size-3.5 shrink-0" aria-hidden />
        <span>
          체험 계정입니다. 예시 데이터이며 {expiryLabel(expiresAt, timezone)}에 지워집니다.
        </span>
      </span>
      <a href="/api/v1/auth/kakao" className="font-semibold underline underline-offset-2">
        카카오로 시작하기
      </a>
    </div>
  );
}
