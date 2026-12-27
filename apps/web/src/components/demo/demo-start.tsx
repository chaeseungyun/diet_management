'use client';

import { useEffect, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';

/**
 * '로그인 없이 체험하기' (DEC-113). 폼으로 POST 한다: 서버가 체험 계정을 만들고 쿠키를 심은 뒤 `/` 로 보낸다.
 * 링크(GET)가 아니라 폼인 까닭은 링크를 미리 읽는 크롤러가 계정을 만들지 않게 하려는 것이고,
 * 스크립트 없이도 동작한다.
 */
export function DemoStart({
  variant = 'outline',
  label = '로그인 없이 체험하기',
}: {
  variant?: 'default' | 'outline';
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  // 뒤로 가기로 돌아온 화면(bfcache)에서 버튼이 눌린 채로 남지 않게
  useEffect(() => {
    const reset = () => setBusy(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  return (
    <form method="post" action="/api/v1/auth/demo" onSubmit={() => setBusy(true)}>
      <button
        type="submit"
        aria-disabled={busy}
        className={buttonClasses(variant, 'lg', busy ? 'w-full opacity-60' : 'w-full')}
      >
        {busy ? '체험 계정을 만드는 중…' : label}
      </button>
    </form>
  );
}
