import { Inject, Injectable, Logger } from '@nestjs/common';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ENV, type Env } from '../config/env';
import { UUID_RE } from '../common/validators';
import { PrismaService } from '../prisma/prisma.service';

/**
 * 체험 계정 하나를 데이터째 지운다 (DEC-113).
 * 일반 계정은 지우지 않는다: 모든 삭제가 `guest_expires_at IS NOT NULL` 인 사용자에 한정된다.
 * 사용자 소유 테이블은 대부분 FK 에 cascade 가 없어서(DEC-055) 참조 순서대로 지운다.
 * 사용자 소유 테이블을 새로 만들면 여기에도 더해야 한다(빠뜨리면 users 삭제가 FK 로 실패하고 e2e 가 잡는다).
 */
@Injectable()
export class GuestPurgeService {
  private readonly log = new Logger(GuestPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** 지웠으면 true. 체험 계정이 아니거나 없으면 아무것도 하지 않고 false */
  async purge(userId: string): Promise<boolean> {
    const guest = await this.prisma.user.findFirst({
      where: { id: userId, guestExpiresAt: { not: null } },
      select: { id: true },
    });
    if (!guest) return false;

    await this.prisma.$transaction(
      async (tx) => {
        const own = { userId };
        // 알림·기기·멱등 키·AI 사용량·완료·체중·목표: 다른 것을 참조하지 않거나 제품만 참조한다
        await tx.notificationDelivery.deleteMany({ where: own });
        await tx.pushSubscription.deleteMany({ where: own });
        await tx.notificationSetting.deleteMany({ where: own });
        await tx.idempotencyKey.deleteMany({ where: own });
        await tx.aiUsage.deleteMany({ where: own });
        await tx.dayCompletion.deleteMany({ where: own });
        await tx.weightRecord.deleteMany({ where: own });
        await tx.goalHistory.deleteMany({ where: own });
        // 원장 → 사진 → 기록(스냅샷·메뉴 줄·반응·댓글은 기록을 따라 지워진다)
        await tx.stockMovement.deleteMany({ where: own });
        await tx.mealPhoto.deleteMany({ where: own });
        await tx.mealRecord.deleteMany({ where: own });
        // 계획 → 식단(품목은 식단을 따라 지워진다)
        await tx.dateOverride.deleteMany({ where: own });
        await tx.weeklySchedule.deleteMany({ where: own });
        await tx.mealTemplate.deleteMany({ where: own });
        // 입고 → 구매 → 영양 버전 → 제품
        await tx.stockReceipt.deleteMany({ where: own });
        await tx.purchase.deleteMany({ where: own });
        await tx.productNutritionVersion.deleteMany({ where: { product: own } });
        await tx.product.deleteMany({ where: own });
        // 친구 관계·초대·반응·댓글·좋아요는 사용자 행을 따라 지워진다(cascade)
        await tx.user.deleteMany({ where: { id: userId, guestExpiresAt: { not: null } } });
      },
      { timeout: 30_000 },
    );

    // 사진·프로필 사진 파일. 실패해도 던지지 않는다: 행 없는 파일은 사진 정리 작업이 다시 지운다
    if (UUID_RE.test(userId)) {
      try {
        await rm(join(this.env.photosDir, userId), { recursive: true, force: true });
      } catch (e) {
        this.log.error(
          `guest photo dir remove failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    return true;
  }
}
