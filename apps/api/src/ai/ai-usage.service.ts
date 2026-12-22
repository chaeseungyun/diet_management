import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type AiFeature, type User } from '@prisma/client';
import { todayIn } from '@diet/shared';
import { ENV, type Env } from '../config/env';
import { unprocessable } from '../common/errors';
import type { Tx } from '../common/idempotency.service';
import { budgetMonthStart, costUsd, type AiTokenUsage } from '../domain/ai-cost';
import { PrismaService } from '../prisma/prisma.service';

/** 사용량 기록 보관 기간: 지난해 같은 달과 견줄 수 있게 13개월 (DEC-108) */
export const AI_USAGE_RETENTION_DAYS = 400;
/**
 * 이보다 오래된 `reserved` 는 프로세스가 죽어 정산하지 못한 호출로 본다.
 * 호출 제한 시간(최대 5분)보다 충분히 길다
 */
const ABANDONED_AFTER_MS = 3600_000;
/** 예약을 줄 세우는 PostgreSQL advisory lock 키(이 용도 하나뿐인 임의의 수) */
const BUDGET_LOCK_KEY = 6_108_001;

/** 요청의 모양: 사진 장수, 설명이 있었는가, 다시 추정이었는가 (DEC-111). 내용은 담지 않는다 */
export interface AiRequestShape {
  photoCount: number;
  hasHint: boolean;
  isRetry: boolean;
}

export type AiSettlement =
  /** 결과를 사용자에게 돌려줌 */
  | { status: 'succeeded'; usage: AiTokenUsage }
  /**
   * 결과를 주지 못함. usage 가 있으면 그만큼, 없고 maybeBilled 면 예약액 전부를 비용으로 본다
   * (모자라게 세는 것보다 넘치게 세는 편이 예산을 지킨다). 둘 다 아니면 0.
   */
  | { status: 'failed'; errorCode: string; usage: AiTokenUsage | null; maybeBilled: boolean };

/**
 * AI 호출 사용량과 한도 (단계 6, DEC-108). AI 공통 기반이며 기능(feature)마다 같은 예산을 나눠 쓴다.
 * 호출 전에 상한 비용을 예약하고(reserve) 끝나면 실제 비용으로 정산한다(settle).
 * 모델 호출 중에는 트랜잭션을 잡지 않는다: 예약과 정산은 각각 짧은 쓰기다.
 */
@Injectable()
export class AiUsageService {
  private readonly log = new Logger(AiUsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** 오늘(사용자 시간대) 더 쓸 수 있는 횟수 */
  async remainingToday(user: User, now: Date = new Date()): Promise<number> {
    const used = await this.usedToday(this.prisma, user, now);
    return Math.max(0, this.env.AI_DAILY_LIMIT_PER_USER - used);
  }

  /**
   * 예약. 하루 상한이나 이번 달 예산을 넘으면 거부한다(행을 만들지 않는다).
   * 예약끼리는 advisory lock 으로 줄을 세워 동시 요청이 한도를 함께 넘지 못하게 한다.
   */
  async reserve(
    user: User,
    feature: AiFeature,
    model: string,
    reservedUsd: number,
    /** 요청의 모양(장수·여부만, DEC-111). 운영 지표용이며 판정에 쓰지 않는다 */
    shape: AiRequestShape,
    now: Date = new Date(),
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BUDGET_LOCK_KEY}::bigint)`;
      const used = await this.usedToday(tx, user, now);
      if (used >= this.env.AI_DAILY_LIMIT_PER_USER) {
        throw unprocessable(
          'AI_DAILY_LIMIT',
          `at most ${this.env.AI_DAILY_LIMIT_PER_USER} AI requests per day`,
        );
      }
      const spent = await this.monthSpentUsd(tx, now);
      if (spent + reservedUsd > this.env.AI_MONTHLY_BUDGET_USD + 1e-9) {
        // 운영자가 알아야 하는 일이다. 금액만 남긴다
        this.log.error(
          `ai budget exceeded spent=${spent.toFixed(4)} reserve=${reservedUsd.toFixed(4)} budget=${this.env.AI_MONTHLY_BUDGET_USD}`,
        );
        throw unprocessable('AI_BUDGET_EXCEEDED', 'monthly AI budget is used up');
      }
      const row = await tx.aiUsage.create({
        data: {
          userId: user.id,
          feature,
          model,
          status: 'reserved',
          reservedUsd: new Prisma.Decimal(reservedUsd),
          photoCount: shape.photoCount,
          hasHint: shape.hasHint,
          isRetry: shape.isRetry,
          createdAt: now,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  /** 정산. 예약 행을 결과로 닫는다. 실제 비용(USD)을 돌려준다 */
  async settle(id: string, model: string, s: AiSettlement, latencyMs: number): Promise<number> {
    const row = await this.prisma.aiUsage.findUniqueOrThrow({
      where: { id },
      select: { reservedUsd: true },
    });
    const usd = s.usage
      ? costUsd(model, s.usage)
      : s.status === 'failed' && s.maybeBilled
        ? row.reservedUsd.toNumber()
        : 0;
    await this.prisma.aiUsage.update({
      where: { id },
      data: {
        status: s.status,
        costUsd: new Prisma.Decimal(usd),
        inputTokens: s.usage?.inputTokens ?? null,
        outputTokens: s.usage?.outputTokens ?? null,
        latencyMs: Math.round(latencyMs),
        errorCode: s.status === 'failed' ? s.errorCode : null,
      },
    });
    return usd;
  }

  /** 이번 달(Asia/Seoul) 지출: 확정 비용 + 진행 중인 예약 */
  async monthSpentUsd(db: Tx | PrismaService, now: Date = new Date()): Promise<number> {
    const since = budgetMonthStart(now);
    const [settled, reserved] = await Promise.all([
      db.aiUsage.aggregate({
        where: { createdAt: { gte: since }, status: { not: 'reserved' } },
        _sum: { costUsd: true },
      }),
      db.aiUsage.aggregate({
        where: { createdAt: { gte: since }, status: 'reserved' },
        _sum: { reservedUsd: true },
      }),
    ]);
    return (settled._sum.costUsd?.toNumber() ?? 0) + (reserved._sum.reservedUsd?.toNumber() ?? 0);
  }

  /**
   * 매일 정리 (DEC-074 규칙: 지난 것 전부, 두 번 돌아도 같은 결과).
   * 정산되지 못한 오래된 예약을 닫고(비용은 알 수 없으므로 예약액으로 본다) 보관 기간이 지난 행을 지운다.
   */
  async cleanup(now: Date): Promise<{ abandoned: number; deleted: number; monthUsd: number }> {
    const stale = await this.prisma.aiUsage.findMany({
      where: {
        status: 'reserved',
        createdAt: { lt: new Date(now.getTime() - ABANDONED_AFTER_MS) },
      },
      select: { id: true, reservedUsd: true },
    });
    let abandoned = 0;
    for (const row of stale) {
      const r = await this.prisma.aiUsage.updateMany({
        where: { id: row.id, status: 'reserved' },
        data: { status: 'failed', errorCode: 'abandoned', costUsd: row.reservedUsd },
      });
      abandoned += r.count;
    }
    const deleted = await this.prisma.aiUsage.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - AI_USAGE_RETENTION_DAYS * 86_400_000) } },
    });
    const monthUsd = Math.round((await this.monthSpentUsd(this.prisma, now)) * 10_000) / 10_000;
    return { abandoned, deleted: deleted.count, monthUsd };
  }

  /**
   * 오늘 쓴 횟수. 진행 중인 호출과 비용이 든(또는 들었을 수 있는) 호출을 센다.
   * 공급자 오류로 비용 없이 끝난 실패(키 만료·과부하 등)는 세지 않는다: 사용자 탓이 아니다.
   */
  private async usedToday(db: Tx | PrismaService, user: User, now: Date): Promise<number> {
    const today = todayIn(user.timezone, now);
    const recent = await db.aiUsage.findMany({
      where: {
        userId: user.id,
        createdAt: { gte: new Date(now.getTime() - 26 * 3600_000) },
        OR: [{ status: 'reserved' }, { costUsd: { gt: 0 } }],
      },
      select: { createdAt: true },
    });
    return recent.filter((r) => todayIn(user.timezone, r.createdAt) === today).length;
  }
}
