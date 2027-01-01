import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  AI_ESTIMATE_MAX_PHOTOS,
  AI_HINT_MAX_LENGTH,
  NAME_MAX_LENGTH,
  OUTSIDE_ITEMS_MAX,
  OUTSIDE_NUTRITION_MAX,
} from '@diet/shared';

/** 영양 칸 하나의 검증: 없거나 null 이면 미상 */
const Nutrient = () =>
  applyDecorators(
    IsOptional(),
    IsNumber({ maxDecimalPlaces: 3 }),
    Min(0),
    Max(OUTSIDE_NUTRITION_MAX),
  );

/** AI 기능 상태 (S-12·S-13 의 '사진으로 채우기' 버튼을 보일지, 동의가 필요한지) */
export class AiStatusDto {
  /** 식사 추정을 쓸 수 있는 서버인가. false 면 버튼을 보이지 않는다 */
  @ApiProperty()
  mealEstimate!: boolean;

  /** AI 사용에 동의했는가 (DEC-106). false 면 처음 쓸 때 한 번 안내하고 동의를 받는다 */
  @ApiProperty()
  consented!: boolean;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  consentedAt!: string | null;

  /** 하루 상한 (사용자 시간대 기준) */
  @ApiProperty()
  dailyLimit!: number;

  /** 오늘 더 쓸 수 있는 횟수. 기능이 꺼져 있으면 0 */
  @ApiProperty()
  remainingToday!: number;
}

export class AiConsentDto {
  /** true = 동의, false = 철회. 철회해도 이미 저장한 기록은 그대로다 */
  @ApiProperty()
  @IsBoolean()
  agreed!: boolean;
}

/** 추정 줄. 기록 저장의 `outsideItems[]` 와 같은 칸이다 */
export class EstimatedItemDto {
  @ApiProperty({ maxLength: NAME_MAX_LENGTH, example: '김치찌개 1인분' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  @ApiProperty({ type: Number, nullable: true })
  @Nutrient()
  kcal!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @Nutrient()
  carbG!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @Nutrient()
  proteinG!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @Nutrient()
  fatG!: number | null;
}

export class MealEstimateRequestDto {
  /**
   * `POST /meal-photos` 로 올린 내 사진 id (임시 사진이나 기록에 붙은 사진).
   * 비우면 글만으로 추정한다(이때 menuNames·hint·previousItems 중 하나는 있어야 한다)
   */
  @ApiProperty({ type: String, isArray: true, format: 'uuid', maxItems: AI_ESTIMATE_MAX_PHOTOS })
  @IsArray()
  @ArrayMaxSize(AI_ESTIMATE_MAX_PHOTOS)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  photoIds!: string[];

  /**
   * 사용자가 메뉴 줄에 이름만 적어 둔 메뉴 (DEC-114). 사진이 있으면 함께 보고, 없으면 이 이름만으로 추정한다.
   * 값을 이미 적은 줄은 보내지 않는다
   */
  @ApiPropertyOptional({
    type: String,
    isArray: true,
    maxItems: OUTSIDE_ITEMS_MAX,
    maxLength: NAME_MAX_LENGTH,
    example: ['김치찌개', '공깃밥 반 공기'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(OUTSIDE_ITEMS_MAX)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(NAME_MAX_LENGTH, { each: true })
  menuNames?: string[];

  /** 덧붙이는 정보("밥은 반만 먹었어요", "둘이 나눠 먹었어요"). 사진보다 우선한다 */
  @ApiPropertyOptional({ maxLength: AI_HINT_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(AI_HINT_MAX_LENGTH)
  hint?: string;

  /** '다시 추정' 일 때 지금 폼에 있는 줄. 모델이 이 결과를 고쳐서 전체를 다시 만든다 */
  @ApiPropertyOptional({ type: EstimatedItemDto, isArray: true, maxItems: OUTSIDE_ITEMS_MAX })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(OUTSIDE_ITEMS_MAX)
  @ValidateNested({ each: true })
  @Type(() => EstimatedItemDto)
  previousItems?: EstimatedItemDto[];
}

export class MealEstimateResponseDto {
  /** 메뉴 줄 초안. 저장되지 않는다: 사용자가 확인하고 기록을 저장해야 기록이 된다 (DEC-106) */
  @ApiProperty({ type: EstimatedItemDto, isArray: true })
  items!: EstimatedItemDto[];

  /** 이 호출 뒤 오늘 더 쓸 수 있는 횟수 */
  @ApiProperty()
  remainingToday!: number;
}
