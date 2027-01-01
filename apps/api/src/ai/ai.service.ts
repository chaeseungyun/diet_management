import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { User } from '@prisma/client';
import { ENV, type Env } from '../config/env';
import { AppException, unprocessable } from '../common/errors';
import { upperBoundUsd } from '../domain/ai-cost';
import { normalizeEstimate } from '../domain/meal-estimate';
import { PhotosService } from '../photos/photos.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiUsageService, type AiSettlement } from './ai-usage.service';
import { AiStatusDto, type MealEstimateRequestDto, type MealEstimateResponseDto } from './ai.dto';
import { mealEstimateTexts } from './meal-estimate-prompt';
import {
  MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
  MEAL_ESTIMATOR,
  type MealEstimateInput,
  type MealEstimateResult,
  type MealEstimator,
} from './meal-estimator';

/**
 * 식사 사진 AI 추정 (단계 6, DEC-105~108).
 * 결과는 응답으로만 나가고 저장하지 않는다: 사용자가 폼에서 확인하고 기록을 저장해야 기록이 된다(DEC-106·107).
 * 사진은 본인 것만 읽는다(PhotosService.readForAi, 아니면 404).
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: PhotosService,
    private readonly usage: AiUsageService,
    @Inject(MEAL_ESTIMATOR) private readonly estimator: MealEstimator,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async status(user: User, now: Date = new Date()): Promise<AiStatusDto> {
    const dto = new AiStatusDto();
    // 체험 계정에는 기능이 꺼진 것으로 알린다: 화면이 버튼을 그리지 않는다 (DEC-113)
    const enabled = this.env.aiEnabled && user.guestExpiresAt === null;
    dto.mealEstimate = enabled;
    dto.consented = user.aiConsentAt !== null;
    dto.consentedAt = user.aiConsentAt ? user.aiConsentAt.toISOString() : null;
    dto.dailyLimit = this.env.AI_DAILY_LIMIT_PER_USER;
    dto.remainingToday = enabled ? await this.usage.remainingToday(user, now) : 0;
    return dto;
  }

  /** 동의·철회 (DEC-106). 이미 동의했으면 처음 동의한 시각을 그대로 둔다 */
  async setConsent(user: User, agreed: boolean, now: Date = new Date()): Promise<AiStatusDto> {
    let current = user;
    if (agreed !== (user.aiConsentAt !== null)) {
      current = await this.prisma.user.update({
        where: { id: user.id },
        data: { aiConsentAt: agreed ? now : null },
      });
    }
    return this.status(current, now);
  }

  async estimateMeal(
    user: User,
    body: MealEstimateRequestDto,
    now: Date = new Date(),
  ): Promise<MealEstimateResponseDto> {
    if (!this.env.aiEnabled) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'AI_UNAVAILABLE',
        'AI estimate is not configured',
      );
    }
    if (!user.aiConsentAt) throw unprocessable('AI_CONSENT_REQUIRED', 'AI consent is required');
    const hint = body.hint?.trim() || undefined;
    // 이름은 한 줄로 만든다(줄바꿈이 지시문의 목록 모양을 흐트러뜨리지 않게). 공백뿐인 이름은 없는 것으로 본다
    const menuNames = (body.menuNames ?? [])
      .map((n) => n.replace(/\s+/g, ' ').trim())
      .filter((n) => n !== '');
    const previousItems = body.previousItems?.map((i) => ({
      name: i.name.trim(),
      kcal: i.kcal ?? null,
      carbG: i.carbG ?? null,
      proteinG: i.proteinG ?? null,
      fatG: i.fatG ?? null,
    }));
    // 사진이 없으면 글이 있어야 한다: 적어 둔 메뉴(DEC-114)나 설명, 다시 추정이면 지금 폼의 줄
    if (body.photoIds.length === 0 && !hint && menuNames.length === 0 && !previousItems?.length) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'VALIDATION_FAILED',
        'menuNames, hint or previousItems is required when there is no photo',
        [{ field: 'menuNames', rule: 'arrayNotEmpty' }],
      );
    }
    const input: MealEstimateInput = {
      photos: await this.photos.readForAi(user, body.photoIds, now),
      ...(menuNames.length > 0 ? { menuNames } : {}),
      hint,
      previousItems,
    };

    const model = this.estimator.model;
    const reservedUsd = upperBoundUsd(model, {
      photos: input.photos,
      texts: mealEstimateTexts(input),
      maxOutputTokens: MEAL_ESTIMATE_MAX_OUTPUT_TOKENS,
    });
    // 한도를 넘으면 여기서 거부된다(AI_DAILY_LIMIT, AI_BUDGET_EXCEEDED). 모델은 부르지 않는다
    const usageId = await this.usage.reserve(
      user,
      'meal_estimate',
      model,
      reservedUsd,
      {
        photoCount: input.photos.length,
        hasHint: Boolean(input.hint),
        isRetry: Boolean(input.previousItems?.length),
      },
      now,
    );

    const started = Date.now();
    let result: MealEstimateResult;
    try {
      result = await this.estimator.estimate(input);
    } catch (e) {
      // 추정기는 던지지 않기로 돼 있다. 그래도 던지면 예약을 닫을 수 있게 실패로 바꾼다
      this.log.error(`meal estimator threw: ${e instanceof Error ? e.name : 'unknown'}`);
      result = {
        kind: 'failed',
        reason: 'upstream',
        detail: 'threw',
        usage: null,
        maybeBilled: true,
      };
    }
    const ms = Date.now() - started;

    const items = result.kind === 'ok' ? normalizeEstimate(result.estimate) : [];
    const settlement: AiSettlement =
      result.kind === 'ok'
        ? items.length > 0
          ? { status: 'succeeded', usage: result.usage }
          : { status: 'failed', errorCode: 'no_food', usage: result.usage, maybeBilled: true }
        : {
            status: 'failed',
            errorCode: result.reason,
            usage: result.usage,
            maybeBilled: result.maybeBilled,
          };
    let usd: number | null = null;
    try {
      usd = await this.usage.settle(usageId, model, settlement, ms);
    } catch (e) {
      // 정산에 실패해도 결과는 돌려준다. 예약 행은 남아 예산에 잡혀 있고 정리 작업이 닫는다
      this.log.error(`ai usage settle failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    // 사용자·사진·설명·결과 내용은 남기지 않는다
    this.log.log(
      `meal estimate status=${settlement.status === 'succeeded' ? 'ok' : settlement.errorCode} model=${model} photos=${input.photos.length} names=${menuNames.length} hint=${hint ? 1 : 0} retry=${input.previousItems?.length ? 1 : 0} in=${settlement.usage?.inputTokens ?? '-'} out=${settlement.usage?.outputTokens ?? '-'} usd=${usd ?? '-'} reserved=${reservedUsd} ms=${ms}`,
    );

    if (result.kind === 'failed') {
      throw new AppException(HttpStatus.BAD_GATEWAY, 'AI_UPSTREAM', 'AI provider call failed');
    }
    if (items.length === 0) {
      throw unprocessable('MEAL_PHOTO_UNREADABLE', 'no food was found in the photos');
    }
    return { items, remainingToday: await this.usage.remainingToday(user, new Date()) };
  }
}
