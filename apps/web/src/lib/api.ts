import 'server-only';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { API_PREFIX } from '@diet/shared';
import type { components } from './api-types';

export type Schemas = components['schemas'];
export type MeDto = Schemas['MeDto'];

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/**
 * 서버 컴포넌트에서 API를 호출한다. 브라우저 쿠키(JWT)를 그대로 전달한다.
 * 업무 규칙은 API에만 있다(NFR-07). 여기서는 전달·역직렬화만 한다.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const cookieHeader = (await cookies()).toString();
  return fetch(`${API_INTERNAL_URL}${API_PREFIX}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), cookie: cookieHeader },
    cache: 'no-store',
  });
}

/** GET 후 JSON. 404 는 Next 의 not-found 로, 그 외 실패는 예외 */
export async function apiGet<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * 체험 계정을 만들 수 있는가 (DEC-113). 꺼져 있거나 물어보지 못하면 null: '체험하기' 버튼을 그리지 않는다.
 */
export async function getDemoStatus(): Promise<Schemas['DemoStatusDto'] | null> {
  try {
    const res = await apiFetch('/auth/demo');
    if (!res.ok) return null;
    const status = (await res.json()) as Schemas['DemoStatusDto'];
    return status.enabled ? status : null;
  } catch {
    return null;
  }
}

/** 로그인 사용자. 미인증이면 null. */
export async function getMe(): Promise<MeDto | null> {
  const res = await apiFetch('/me');
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /me failed: ${res.status}`);
  return (await res.json()) as MeDto;
}
