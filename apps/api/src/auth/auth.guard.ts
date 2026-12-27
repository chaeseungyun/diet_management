import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { User } from '@prisma/client';
import { unprocessable } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { TokenService } from './token.service';
import { SESSION_COOKIE, readCookie } from '../common/cookies';

export const IS_PUBLIC = 'isPublic';
/** 인증 없이 접근 가능한 핸들러 표시 (health, 로그인 시작·콜백, 로그아웃) */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const NO_GUEST = 'noGuest';
/**
 * 체험 계정(DEC-113)은 쓸 수 없는 핸들러 표시. 실제 사용자에게 닿거나(초대 링크) 돈이 드는(AI 호출) 동작에 붙인다.
 * 체험 계정이 부르면 422 DEMO_NOT_ALLOWED.
 */
export const NoGuest = () => SetMetadata(NO_GUEST, true);

/** 체험 계정인가. 만료 시각이 있으면 체험 계정이다 */
export function isGuest(user: Pick<User, 'guestExpiresAt'>): boolean {
  return user.guestExpiresAt !== null;
}

export type AuthedRequest = Request & { user: User };

/** 컨트롤러에서 세션 사용자를 받는다. 모든 조회·수정은 이 사용자 범위로 강제한다(NFR-04). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): User => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user;
});

/**
 * 전역 가드. 쿠키의 JWT를 검증하고 활성 사용자(deleted_at IS NULL)를 요청에 붙인다.
 * 토큰이 없거나 틀리거나 사용자가 삭제됐으면 401. 체험 계정은 만료 시각이 지나면 401 이고(행은 정리 작업이 지운다),
 * `@NoGuest()` 핸들러에서는 422 다 (DEC-113).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) throw new UnauthorizedException();

    const userId = this.tokens.verify(token);
    if (!userId) throw new UnauthorizedException();

    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
    if (!user) throw new UnauthorizedException();
    if (user.guestExpiresAt) {
      if (user.guestExpiresAt.getTime() <= Date.now()) throw new UnauthorizedException();
      const noGuest = this.reflector.getAllAndOverride<boolean>(NO_GUEST, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (noGuest) {
        throw unprocessable('DEMO_NOT_ALLOWED', 'not available for demo accounts');
      }
    }

    req.user = user;
    return true;
  }
}
