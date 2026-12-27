import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { CurrentUser, NoGuest } from '../auth/auth.guard';
import {
  AiConsentDto,
  AiStatusDto,
  MealEstimateRequestDto,
  MealEstimateResponseDto,
} from './ai.dto';
import { AiService } from './ai.service';

/** AI 기능 (단계 6 식사 사진 추정, DEC-105~108). 항상 세션 사용자 자신의 사진·한도만 다룬다 */
@ApiTags('ai')
@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  @ApiOperation({ summary: 'AI 기능을 쓸 수 있는지, 동의했는지, 오늘 남은 횟수' })
  @ApiOkResponse({ type: AiStatusDto })
  status(@CurrentUser() user: User): Promise<AiStatusDto> {
    return this.ai.status(user);
  }

  @Put('consent')
  // 체험 계정은 AI 를 쓰지 못한다: 호출마다 돈이 든다 (DEC-113)
  @NoGuest()
  @ApiOperation({
    summary:
      'AI 사용 동의·철회 (DEC-106). 동의해야 추정을 쓸 수 있다. 사진이 외부 AI 로 전송되고 결과가 추정값임을 한 번 안내한 뒤 받는다',
  })
  @ApiOkResponse({ type: AiStatusDto })
  consent(@CurrentUser() user: User, @Body() body: AiConsentDto): Promise<AiStatusDto> {
    return this.ai.setConsent(user, body.agreed);
  }

  @Post('meal-estimate')
  @HttpCode(200)
  @NoGuest()
  @ApiOperation({
    summary:
      '식사 사진·설명으로 메뉴 줄 초안 추정. 저장하지 않는다. 503 AI_UNAVAILABLE, 422 AI_CONSENT_REQUIRED·AI_DAILY_LIMIT·AI_BUDGET_EXCEEDED·MEAL_PHOTO_UNREADABLE·DEMO_NOT_ALLOWED(체험 계정), 502 AI_UPSTREAM, 남의 사진·지운 사진은 404',
  })
  @ApiOkResponse({ type: MealEstimateResponseDto })
  estimateMeal(
    @CurrentUser() user: User,
    @Body() body: MealEstimateRequestDto,
  ): Promise<MealEstimateResponseDto> {
    return this.ai.estimateMeal(user, body);
  }
}
