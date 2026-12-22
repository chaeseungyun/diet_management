import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type {
  DayCompletion,
  MealItemSnapshot,
  MealOutsideItem,
  MealPhoto,
  MealRecord,
  Product,
  ProductNutritionVersion,
} from '@prisma/client';
import {
  EXTRA_SLOT,
  MEAL_KINDS,
  MEAL_SLOTS,
  MEAL_STATUSES,
  NAME_MAX_LENGTH,
  OUTSIDE_ITEMS_MAX,
  OUTSIDE_ITEM_SOURCES,
  OUTSIDE_NUTRITION_MAX,
  PLAN_TYPES,
  STOCK_UNITS,
  displayUnit,
  type AnySlot,
  type MealKind,
  type MealSlot,
  type MealStatus,
  type OutsideItemSource,
  type PlanType,
  type StockUnit,
} from '@diet/shared';
import { MealPhotoDto } from '../photos/photos.dto';
import { NutritionTotalsDto, NutritionValuesDto } from '../common/nutrition.dto';
import { num } from '../common/decimal';
import type { NutritionTotals, NutritionValues } from '../domain/nutrition';
import { allowedUnits } from '../domain/units';
import type { ResolvedPlan } from '../domain/plan';
import { GoalDto } from '../goals/goals.dto';
import { WeightDto } from '../weights/weights.dto';
import { StockItemDto } from '../stock/stock.dto';

export class MealItemInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  /** 실제량. 재고 비관리 제품은 생략 가능(기본 추정량 사용, 출처 manual_estimate). 재고 관리 제품은 필수 */
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  quantity?: number | null;

  @ApiProperty({ enum: STOCK_UNITS })
  @IsIn(STOCK_UNITS)
  unit!: StockUnit;
}

/**
 * AI 가 처음 준 이름과 값 (DEC-111). 사용자가 고치기 전의 초안이며, 얼마나·어느 쪽으로 고쳤는지 보려고 남긴다.
 * 쓰기 본문과 소유자 응답이 같은 모양을 쓴다(다시 저장할 때 그대로 돌려보낸다)
 */
export class OutsideItemAiOriginalDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  kcal!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  carbG!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  proteinG!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  fatG!: number | null;
}

/** 식단 외 식사의 메뉴 한 줄 (DEC-103). 이름과 직접 입력 영양만. 수량은 없고 재고와 무관하다 */
export class OutsideItemInputDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(NAME_MAX_LENGTH)
  name!: string;

  /** 생략·null 은 미상 */
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  kcal?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  carbG?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  proteinG?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(OUTSIDE_NUTRITION_MAX)
  fatG?: number | null;

  /**
   * AI 추정 초안으로 채운 줄이면 'ai_estimate' (DEC-106). 직접 적은 줄은 보내지 않는다.
   * 화면이 알려 주는 값을 그대로 적어 두는 기록용이며 합계·통계는 출처와 무관하다
   */
  @ApiPropertyOptional({ enum: OUTSIDE_ITEM_SOURCES, nullable: true })
  @IsOptional()
  @IsIn(OUTSIDE_ITEM_SOURCES)
  source?: OutsideItemSource | null;

  /**
   * AI 초안의 이름이나 값을 고쳐서 저장했는가. source 가 없으면 무시한다.
   * aiOriginal 을 함께 보내면 서버가 그 값과 견주어 정하므로 이 값은 쓰지 않는다
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  aiEdited?: boolean;

  /** AI 가 처음 준 이름과 값 (DEC-111). source 가 없으면 무시한다 */
  @ApiPropertyOptional({ type: OutsideItemAiOriginalDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => OutsideItemAiOriginalDto)
  aiOriginal?: OutsideItemAiOriginalDto | null;
}

/** 상태 설정 요청 (D-04). 델타가 아니라 최종 상태를 보낸다 */
export class PutMealRecordDto {
  @ApiProperty({ enum: MEAL_STATUSES })
  @IsIn(MEAL_STATUSES)
  status!: MealStatus;

  /** home = 내 식품(등록한 제품으로 구성, 재고 차감), outside = 식단 외 식사(배달·외식·본가 집밥, 메뉴명·영양 직접 입력, D-19). 기본 home */
  @ApiPropertyOptional({ enum: MEAL_KINDS, default: 'home' })
  @IsOptional()
  @IsIn(MEAL_KINDS)
  kind?: MealKind;

  /** status=eaten 일 때 먹은 품목. 외부 식사에서는 '추가한 식단 품목' 만 (이 항목만 차감) */
  @ApiPropertyOptional({ type: MealItemInputDto, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MealItemInputDto)
  items?: MealItemInputDto[];

  /** 식단 외 식사의 메뉴 줄 (DEC-103). kind=outside, status=eaten 이면 1줄 이상 필수 */
  @ApiPropertyOptional({ type: OutsideItemInputDto, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(OUTSIDE_ITEMS_MAX)
  @ValidateNested({ each: true })
  @Type(() => OutsideItemInputDto)
  outsideItems?: OutsideItemInputDto[];

  /** 조회로 받은 version. 레코드가 없던 슬롯은 null. 불일치는 409 (D-08) */
  @ApiPropertyOptional({ type: Number, nullable: true })
  @ValidateIf((o: PutMealRecordDto) => o.version !== null && o.version !== undefined)
  @IsInt()
  @Min(0)
  version?: number | null;

  /**
   * 이 기록에 붙일 사진 id (`POST /meal-photos` 로 먼저 올린 임시 사진, DEC-086). status=eaten 에서만 쓴다.
   * 붙이기만 한다: 빼려면 `DELETE /meal-photos/{id}`. 이미 붙은 id 를 다시 보내도 된다. 기록당 5장.
   */
  @ApiPropertyOptional({ type: String, isArray: true, format: 'uuid' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsUUID(undefined, { each: true })
  photoIds?: string[];
}

export class MealItemDto {
  /** 저장된 스냅샷 id. 계획에서 계산한 가상 항목은 null */
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  id!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  productId!: string | null;

  @ApiProperty()
  productName!: string;

  @ApiProperty({ type: Number, nullable: true })
  plannedQuantity!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  actualQuantity!: number | null;

  @ApiProperty({ enum: STOCK_UNITS })
  unit!: StockUnit;

  @ApiProperty()
  displayUnit!: string;

  /** 스냅샷(또는 계획이면 현재 버전) 기준 영양. null 은 미상 */
  @ApiProperty({ type: NutritionValuesDto })
  nutrition!: NutritionValuesDto;

  @ApiProperty({
    enum: ['label', 'manual_estimate', 'ai_estimate', 'backfill'],
    nullable: true,
    type: String,
  })
  nutritionSource!: 'label' | 'manual_estimate' | 'ai_estimate' | 'backfill' | null;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  backfilledAt!: string | null;

  @ApiProperty()
  deductsStock!: boolean;

  /** 차감 후 원장이 음수 → '재고 확인 필요' (FR-03) */
  @ApiProperty()
  stockCheckNeeded!: boolean;

  @ApiProperty()
  isStockTracked!: boolean;

  /** 현재 제품 설정에서 입력 가능한 단위 (D-02). 제품이 삭제됐으면 스냅샷 단위만 */
  @ApiProperty({ enum: STOCK_UNITS, isArray: true })
  allowedUnits!: StockUnit[];

  /** 제품에 현재 영양 버전이 있는가(UI 의 '영양 미등록' 배지) */
  @ApiProperty()
  nutritionRegistered!: boolean;

  static fromSnapshot(
    s: MealItemSnapshot & { product: Product | null },
    version: ProductNutritionVersion | null,
  ): MealItemDto {
    const p = s.product;
    return {
      id: s.id,
      productId: s.productId,
      productName: s.productName,
      plannedQuantity: num(s.plannedQuantity),
      actualQuantity: num(s.actualQuantity),
      unit: s.unit,
      displayUnit: s.unit === 'ea' && p ? displayUnit(p) : s.unit,
      nutrition: {
        kcal: num(s.kcal),
        carbG: num(s.carbG),
        proteinG: num(s.proteinG),
        fatG: num(s.fatG),
      },
      nutritionSource: s.nutritionSource,
      backfilledAt: s.backfilledAt ? s.backfilledAt.toISOString() : null,
      deductsStock: s.deductsStock,
      stockCheckNeeded: s.stockCheckNeeded,
      isStockTracked: p ? p.isStockTracked : s.deductsStock,
      allowedUnits: p ? allowedUnits(p) : [s.unit],
      nutritionRegistered: version !== null,
    };
  }

  static planned(
    product: Product,
    quantity: number,
    unit: StockUnit,
    nutrition: NutritionValues,
    version: ProductNutritionVersion | null,
  ): MealItemDto {
    return {
      id: null,
      productId: product.id,
      productName: product.name,
      plannedQuantity: quantity,
      actualQuantity: null,
      unit,
      displayUnit: unit === 'ea' ? displayUnit(product) : unit,
      nutrition: NutritionValuesDto.from(nutrition),
      nutritionSource: null,
      backfilledAt: null,
      deductsStock: product.isStockTracked,
      stockCheckNeeded: false,
      isStockTracked: product.isStockTracked,
      allowedUnits: allowedUnits(product),
      nutritionRegistered: version !== null,
    };
  }
}

export class OutsideItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  /** 직접 입력 영양. null 은 미상 */
  @ApiProperty({ type: NutritionValuesDto })
  nutrition!: NutritionValuesDto;

  /**
   * 'ai_estimate' = AI 초안으로 채운 줄, null = 직접 입력 (DEC-106).
   * 화면에 표시하지 않는다. 기록을 고쳐 다시 저장할 때 그대로 돌려보내 출처를 잃지 않게 하려고 싣는다
   */
  @ApiProperty({ enum: OUTSIDE_ITEM_SOURCES, nullable: true })
  source!: OutsideItemSource | null;

  @ApiProperty()
  aiEdited!: boolean;

  /** AI 가 처음 준 이름과 값 (DEC-111). 화면에 표시하지 않고 다시 저장할 때 그대로 돌려보낸다. 없으면 null */
  @ApiProperty({ type: OutsideItemAiOriginalDto, nullable: true })
  aiOriginal!: OutsideItemAiOriginalDto | null;

  static from(i: MealOutsideItem): OutsideItemDto {
    return {
      id: i.id,
      name: i.name,
      nutrition: {
        kcal: num(i.kcal),
        carbG: num(i.carbG),
        proteinG: num(i.proteinG),
        fatG: num(i.fatG),
      },
      source: i.source,
      aiEdited: i.aiEdited,
      aiOriginal:
        i.aiName === null
          ? null
          : {
              name: i.aiName,
              kcal: num(i.aiKcal),
              carbG: num(i.aiCarbG),
              proteinG: num(i.aiProteinG),
              fatG: num(i.aiFatG),
            },
    };
  }
}

export interface RecordContext {
  date: string;
  slot: AnySlot;
  plan: ResolvedPlan;
  templateName: string | null;
  completionCleared?: boolean;
}

export class MealRecordDto {
  /** 저장된 레코드 id. 레코드가 없는 슬롯은 null (D-01: 미래 레코드를 만들지 않음) */
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  id!: string | null;

  @ApiProperty({ example: '2026-11-06' })
  date!: string;

  @ApiProperty({ enum: [...MEAL_SLOTS, EXTRA_SLOT] })
  slot!: AnySlot;

  @ApiProperty({ enum: MEAL_STATUSES })
  status!: MealStatus;

  @ApiProperty({ enum: MEAL_KINDS })
  kind!: MealKind;

  /** 낙관적 잠금 값. 레코드 없음 = null (D-08) */
  @ApiProperty({ type: Number, nullable: true })
  version!: number | null;

  /** 그 날짜·슬롯의 적용 계획 (D-01). extra 는 항상 none */
  @ApiProperty({ enum: PLAN_TYPES })
  planType!: PlanType;

  @ApiProperty({ enum: ['override', 'weekly', 'default'] })
  planSource!: 'override' | 'weekly' | 'default';

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  templateId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  templateName!: string | null;

  /** 날짜 예외의 메모 (예: 출장). 예외가 아니면 null */
  @ApiProperty({ type: String, nullable: true })
  planNote!: string | null;

  /** 레코드 생성 시 계획이 예외에서 왔으면 true (실천율 분모 제외용) */
  @ApiProperty()
  planChanged!: boolean;

  /** 식단 외 식사의 메뉴 줄(입력 순). 먹은 식단 외 식사가 아니면 비어 있음 (DEC-103) */
  @ApiProperty({ type: OutsideItemDto, isArray: true })
  outsideItems!: OutsideItemDto[];

  /** eaten: 실제 스냅샷. unrecorded: 계획 품목(가상, id null). skipped: 비어 있음 */
  @ApiProperty({ type: MealItemDto, isArray: true })
  items!: MealItemDto[];

  /** eaten: 실제 합계, skipped: 0(확인된 0), unrecorded: 계획 기준 예상 */
  @ApiProperty({ type: NutritionTotalsDto })
  nutrition!: NutritionTotalsDto;

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  eatenAt!: string | null;

  /** 어떤 항목이든 재고 확인 필요 */
  @ApiProperty()
  stockCheckNeeded!: boolean;

  /** 붙은 사진(올린 순). 보관 기간이 지난 것은 expired=true 자리만 (DEC-069) */
  @ApiProperty({ type: MealPhotoDto, isArray: true })
  photos!: MealPhotoDto[];

  /** 이 쓰기로 하루 완료가 해제됐는가 (D-04). 조회 응답에서는 false */
  @ApiProperty()
  completionCleared!: boolean;

  static build(
    record: (MealRecord & { photos?: MealPhoto[]; outsideItems?: MealOutsideItem[] }) | null,
    ctx: RecordContext,
    items: MealItemDto[],
    totals: NutritionTotals,
  ): MealRecordDto {
    return {
      id: record?.id ?? null,
      date: ctx.date,
      slot: ctx.slot,
      status: record?.status ?? 'unrecorded',
      kind: record?.kind ?? 'home',
      version: record?.version ?? null,
      planType: ctx.plan.planType,
      planSource: ctx.plan.source,
      templateId: record?.templateId ?? ctx.plan.templateId,
      templateName: ctx.templateName,
      planNote: ctx.plan.note ?? null,
      planChanged: record?.planChanged ?? false,
      outsideItems: (record?.outsideItems ?? []).map((i) => OutsideItemDto.from(i)),
      items,
      nutrition: NutritionTotalsDto.from(totals),
      eatenAt: record?.eatenAt ? record.eatenAt.toISOString() : null,
      stockCheckNeeded: items.some((i) => i.stockCheckNeeded),
      photos: (record?.photos ?? []).map((p) => MealPhotoDto.from(p)),
      completionCleared: ctx.completionCleared ?? false,
    };
  }
}

export class DayCompletionDto {
  @ApiProperty({ format: 'date-time' })
  completedAt!: string;

  @ApiProperty()
  nutritionComplete!: boolean;

  static from(c: DayCompletion): DayCompletionDto {
    return { completedAt: c.completedAt.toISOString(), nutritionComplete: c.nutritionComplete };
  }
}

// ---------- 하루 완료 (FR-06, D-04, D-18, D-19, S-14) ----------

/** 하루 완료 요청 */
export class CompleteDayDto {
  /**
   * 미기록 자유 끼니를 같은 트랜잭션에서 '안 먹음' 으로 저장한다
   * (S-14 "뭔가 드셨나요?" 의 '아니오', D-19). 기본 false = 미기록 그대로 두고 완료.
   */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  skipUnrecordedFree?: boolean;
}

export const COMPLETION_BLOCKERS = ['future', 'before_signup', 'unrecorded'] as const;
export type CompletionBlocker = (typeof COMPLETION_BLOCKERS)[number];

export class CompletionSlotDto {
  @ApiProperty({ enum: MEAL_SLOTS })
  slot!: MealSlot;

  @ApiProperty({ enum: PLAN_TYPES })
  planType!: PlanType;

  @ApiProperty({ enum: MEAL_STATUSES })
  status!: MealStatus;

  /** 완료 판정·집계에 들어가는가: 식단 끼니 전부 + 기록한 자유 끼니 (D-18) */
  @ApiProperty()
  counted!: boolean;
}

/** 완료 가능 여부와 근거. 오늘 화면(S-10 ⑧)과 완료 다이얼로그(S-14)가 같은 값을 쓴다 */
export class DayCompletionCheckDto {
  @ApiProperty({ example: '2026-11-08' })
  date!: string;

  /** 추적 대상 날짜이고 식단 끼니에 미기록이 없음 */
  @ApiProperty()
  canComplete!: boolean;

  /** future = 미래, before_signup = 가입 전(추적 제외), unrecorded = 식단 끼니 미기록. null 이면 완료 가능 */
  @ApiProperty({ enum: COMPLETION_BLOCKERS, nullable: true })
  blocker!: CompletionBlocker | null;

  /** 보이는 끼니(쓰는 끼니 + 기록이 있는 숨긴 끼니)의 처리 현황 */
  @ApiProperty({ type: CompletionSlotDto, isArray: true })
  slots!: CompletionSlotDto[];

  /** 완료를 막는 미기록 식단 끼니 */
  @ApiProperty({ enum: MEAL_SLOTS, isArray: true })
  unrecorded!: MealSlot[];

  /** 완료를 막지 않는 미기록 자유 끼니. S-14 에서 한 번 확인 (D-19) */
  @ApiProperty({ enum: MEAL_SLOTS, isArray: true })
  unrecordedFree!: MealSlot[];

  /** 지금 완료하면 저장될 값: 기록된 합계에 영양 미상이 없음 */
  @ApiProperty()
  nutritionComplete!: boolean;

  /** 영양 미상 항목 수 */
  @ApiProperty()
  missing!: number;

  @ApiProperty({ type: DayCompletionDto, nullable: true })
  completion!: DayCompletionDto | null;
}

export class DayNutritionDto {
  /** 먹었음·안 먹음·추가 간식의 실제 합계 ('기록된 합계') */
  @ApiProperty({ type: NutritionTotalsDto })
  recorded!: NutritionTotalsDto;

  /** 기록된 합계 + 미기록 슬롯의 계획 예상 */
  @ApiProperty({ type: NutritionTotalsDto })
  expected!: NutritionTotalsDto;

  @ApiProperty({ type: GoalDto, nullable: true })
  goal!: GoalDto | null;
}

export class DayDto {
  @ApiProperty({ example: '2026-11-06' })
  date!: string;

  @ApiProperty()
  isToday!: boolean;

  /** 쓰는 끼니(+기록이 있는 숨긴 끼니), 하루 순서 (D-18) */
  @ApiProperty({ type: MealRecordDto, isArray: true })
  slots!: MealRecordDto[];

  @ApiProperty({ type: MealRecordDto, isArray: true })
  extras!: MealRecordDto[];

  @ApiProperty({ type: DayNutritionDto })
  nutrition!: DayNutritionDto;

  /** 오늘이면 계획이 있고 아직 미기록인 첫 슬롯 */
  @ApiProperty({ enum: MEAL_SLOTS, nullable: true, type: String })
  nextSlot!: MealSlot | null;

  @ApiProperty({ type: WeightDto, nullable: true })
  weight!: WeightDto | null;

  @ApiProperty({ type: DayCompletionDto, nullable: true })
  completion!: DayCompletionDto | null;

  /** S-10 ⑧ 하루 완료 버튼 상태. GET /days/{date}/completion 과 같은 계산 */
  @ApiProperty({ type: () => DayCompletionCheckDto })
  completionCheck!: DayCompletionCheckDto;

  @ApiProperty()
  hasOverride!: boolean;

  /** S-10 ⑦ 곧 떨어질 식품(소진 임박만, 소진일 빠른 순). 오늘이 아니면 빈 배열 (DEC-080 13) */
  @ApiProperty({ type: StockItemDto, isArray: true })
  depleting!: StockItemDto[];
}

export class DaySummaryDto {
  @ApiProperty({ example: '2026-11-06' })
  date!: string;

  @ApiProperty()
  completed!: boolean;

  @ApiProperty()
  hasOverride!: boolean;

  /** 식단 외 식사(kind=outside) 로 먹은 기록이 있는가 */
  @ApiProperty()
  hasOutside!: boolean;

  /** 집계 대상 슬롯 수: 쓰는 끼니 중 계획이 있는 슬롯 + 기록된 자유 끼니 (D-18) */
  @ApiProperty()
  activeSlots!: number;

  /** 활성 슬롯 중 먹었음/안 먹음 처리된 수 */
  @ApiProperty()
  recordedSlots!: number;

  /** 오늘 이전·오늘의 미기록 활성 슬롯 수. 미래는 null */
  @ApiProperty({ type: Number, nullable: true })
  unrecordedCount!: number | null;
}
