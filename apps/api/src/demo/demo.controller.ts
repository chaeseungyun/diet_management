import { Controller, Get, Inject, NotFoundException, Post, Req, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/auth.guard';
import { TokenService } from '../auth/token.service';
import { SESSION_COOKIE, appendCookie, readCookie, sessionCookieOptions } from '../common/cookies';
import { ENV, type Env } from '../config/env';
import { DemoService } from './demo.service';

export class DemoStatusDto {
  /** 체험 계정을 만들 수 있는가. false 면 화면이 '체험하기' 버튼을 그리지 않는다 */
  @ApiProperty()
  enabled!: boolean;

  /** 체험 계정이 살아 있는 시간. 화면 안내 문구에 쓴다 */
  @ApiProperty()
  ttlHours!: number;
}

/**
 * 체험 계정 진입 (DEC-113). 로그인 화면·`/demo` 의 '로그인 없이 체험하기' 가 폼으로 POST 한다.
 * GET 이 아니라 POST 인 까닭: 링크를 미리 읽는 크롤러·메신저 미리보기가 계정을 만들지 않게 하려는 것이다.
 */
@ApiTags('auth')
@Controller('auth/demo')
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: '체험 계정을 쓸 수 있는가(로그인 불필요)' })
  @ApiOkResponse({ type: DemoStatusDto })
  status(): DemoStatusDto {
    return { enabled: this.demo.enabled, ttlHours: this.env.DEMO_TTL_HOURS };
  }

  @Public()
  @Post()
  @ApiOperation({
    summary:
      '체험 계정 만들기(로그인 불필요). 예시 데이터가 든 일회용 계정을 만들고 세션 쿠키를 심은 뒤 웹 `/` 로 303. ' +
      '이미 살아 있는 체험 세션이면 새로 만들지 않는다. 만들 수 없으면(잦은 요청·상한) `/login?demo=busy` 로 303. 꺼져 있으면 404',
  })
  @ApiResponse({ status: 303, description: '웹으로 이동' })
  async start(@Req() req: Request, @Res() res: Response): Promise<void> {
    if (!this.demo.enabled) throw new NotFoundException();

    const token = readCookie(req, SESSION_COOKIE);
    const currentId = token ? this.tokens.verify(token) : null;
    if (currentId && (await this.demo.liveGuest(currentId))) {
      res.redirect(303, `${this.env.WEB_ORIGIN}/`);
      return;
    }

    const result = await this.demo.start(req.ip);
    if (result.kind === 'busy') {
      res.redirect(303, `${this.env.WEB_ORIGIN}/login?demo=busy`);
      return;
    }
    const { user } = result;
    const lifeSeconds = Math.floor(((user.guestExpiresAt?.getTime() ?? 0) - Date.now()) / 1000);
    appendCookie(
      res,
      SESSION_COOKIE,
      this.tokens.sign(user.id),
      // 쿠키는 체험 계정과 함께 끝난다(토큰이 더 오래 살아도 만료 뒤에는 AuthGuard 가 거부한다)
      sessionCookieOptions(this.env.cookieSecure, Math.min(this.tokens.ttl, lifeSeconds)),
    );
    res.redirect(303, `${this.env.WEB_ORIGIN}/`);
  }
}
