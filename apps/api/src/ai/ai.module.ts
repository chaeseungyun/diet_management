import { Module } from '@nestjs/common';
import { PhotosModule } from '../photos/photos.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiUsageService } from './ai-usage.service';
import { AnthropicMealEstimator } from './anthropic-meal-estimator';
import { MEAL_ESTIMATOR } from './meal-estimator';

/**
 * AI 공통 기반과 식사 사진 추정 (단계 6, DEC-105~108).
 * 공급자는 `MEAL_ESTIMATOR` 토큰 뒤에 있어 바꿀 수 있고, e2e 는 가짜로 바꿔 실제 호출을 하지 않는다.
 */
@Module({
  imports: [PhotosModule],
  controllers: [AiController],
  providers: [
    AiService,
    AiUsageService,
    { provide: MEAL_ESTIMATOR, useClass: AnthropicMealEstimator },
  ],
  exports: [AiUsageService],
})
export class AiModule {}
