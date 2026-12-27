import { Inject, Injectable, Logger } from '@nestjs/common';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { ENV, type Env } from '../config/env';
import {
  DEMO_ACTIVE_SLOTS,
  DEMO_HISTORY_DAYS,
  DEMO_START_TIME,
  DEMO_TIMEZONE,
  buildDemoPlan,
  demoInstant,
} from '../domain/demo-seed';
import { PrismaService } from '../prisma/prisma.service';
import { DemoSeedService } from './demo-seed.service';
import { GuestPurgeService } from './guest-purge.service';

/** 체험 계정의 kakaoId 접두사. 실제 카카오 id 는 숫자라 겹치지 않는다 */
export const GUEST_KAKAO_PREFIX = 'guest:';
export const GUEST_NICKNAME = '체험 사용자';
/** 같은 주소에서 한 시간에 만들 수 있는 체험 계정 수 */
export const DEMO_MAX_PER_IP_PER_HOUR = 5;
const HOUR_MS = 3600_000;
/** 체험 계정 만들기를 줄 세우는 PostgreSQL advisory lock 키(이 용도 하나뿐인 임의의 수) */
const DEMO_LOCK_KEY = 6_113_001;

export type DemoStartResult =
  | { kind: 'ok'; user: User }
  /** rate = 같은 주소에서 너무 자주, full = 살아 있는 체험 계정이 상한, failed = 예시 데이터를 넣지 못함 */
  | { kind: 'busy'; reason: 'rate' | 'full' | 'failed' };

/**
 * 체험 계정 (DEC-113): 로그인 없이 써 볼 수 있게 예시 데이터가 든 일회용 계정을 만든다.
 * 체험 계정은 `guest_expires_at` 이 있는 보통의 사용자 행이라 인증·사용자 격리·멱등성이 그대로 적용된다.
 * 만료 뒤에는 AuthGuard 가 거부하고, 매일 정리 작업이 계정과 데이터를 지운다(`purgeExpired`).
 */
@Injectable()
export class DemoService {
  private readonly log = new Logger(DemoService.name);
  /** 주소별 최근 한 시간의 생성 시각. 프로세스 메모리에만 둔다(주소를 저장하지 않는다) */
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly seeder: DemoSeedService,
    private readonly purger: GuestPurgeService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get enabled(): boolean {
    return this.env.demoEnabled;
  }

  /** 아직 살아 있는 체험 계정이면 돌려준다(다시 누른 사람에게 새 계정을 만들지 않으려고) */
  async liveGuest(userId: string, now: Date = new Date()): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, guestExpiresAt: { gt: now } },
    });
  }

  async start(ip: string | undefined, now: Date = new Date()): Promise<DemoStartResult> {
    if (!this.allow(ip ?? 'unknown', now.getTime())) {
      this.log.warn('demo start refused: rate');
      return { kind: 'busy', reason: 'rate' };
    }
    const plan = buildDemoPlan(now);
    const expiresAt = new Date(now.getTime() + this.env.DEMO_TTL_HOURS * HOUR_MS);
    const started = Date.now();

    // 상한 확인과 계정 생성을 한 줄로 세운다: 동시에 눌러도 상한을 함께 넘지 못한다
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DEMO_LOCK_KEY}::bigint)`;
      const active = await tx.user.count({ where: { guestExpiresAt: { gt: now } } });
      if (active >= this.env.DEMO_MAX_ACTIVE) return { active, user: null };
      const user = await tx.user.create({
        data: {
          kakaoId: `${GUEST_KAKAO_PREFIX}${randomUUID()}`,
          nickname: GUEST_NICKNAME,
          timezone: DEMO_TIMEZONE,
          activeSlots: DEMO_ACTIVE_SLOTS,
          // 첫 설정은 끝난 것으로: 바로 오늘 화면으로 들어간다
          onboardedAt: now,
          // 가입일을 예시 기록의 첫날로: 가입 전 날짜는 완료·통계에서 빠지기 때문이다
          createdAt: demoInstant(plan.startDate, DEMO_START_TIME),
          guestExpiresAt: expiresAt,
        },
      });
      return { active: active + 1, user };
    });
    if (!created.user) {
      this.log.warn(`demo start refused: full active=${created.active}`);
      return { kind: 'busy', reason: 'full' };
    }

    try {
      await this.seeder.seed(created.user, now);
    } catch (e) {
      this.log.error(
        `demo seed failed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`,
      );
      // 반쯤 채워진 계정을 남기지 않는다. 지우지 못해도 만료 뒤 정리 작업이 지운다
      await this.purger.purge(created.user.id).catch(() => undefined);
      return { kind: 'busy', reason: 'failed' };
    }
    this.log.log(
      `demo started active=${created.active} days=${DEMO_HISTORY_DAYS} ms=${Date.now() - started}`,
    );
    return { kind: 'ok', user: created.user };
  }

  /**
   * 매일 정리 (DEC-074 규칙: 지난 것 전부, 두 번 돌아도 같은 결과). 만료된 체험 계정을 데이터·사진 파일째 지운다.
   * 하나가 실패해도 나머지는 계속 지운다. 지운 계정 수를 돌려준다.
   */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const expired = await this.prisma.user.findMany({
      where: { guestExpiresAt: { lte: now } },
      select: { id: true },
    });
    let purged = 0;
    for (const { id } of expired) {
      try {
        if (await this.purger.purge(id)) purged += 1;
      } catch (e) {
        this.log.error(`guest purge failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return purged;
  }

  /** 주소별 생성 횟수 제한. 통과하면 이번 시도를 적는다 */
  private allow(ip: string, nowMs: number): boolean {
    for (const [key, times] of this.recent) {
      const kept = times.filter((t) => nowMs - t < HOUR_MS);
      if (kept.length === 0) this.recent.delete(key);
      else this.recent.set(key, kept);
    }
    const times = this.recent.get(ip) ?? [];
    if (times.length >= DEMO_MAX_PER_IP_PER_HOUR) return false;
    this.recent.set(ip, [...times, nowMs]);
    return true;
  }
}
