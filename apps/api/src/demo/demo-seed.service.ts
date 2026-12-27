import { Injectable } from '@nestjs/common';
import { Prisma, type User } from '@prisma/client';
import {
  DEMO_COMPLETION_TIME,
  DEMO_RECEIPT_TIME,
  DEMO_SLOT_TIMES,
  DEMO_START_TIME,
  DEMO_TIMEZONE,
  DEMO_WEIGHT_TIME,
  buildDemoPlan,
  demoInstant,
  type DemoItem,
  type DemoPlan,
  type DemoProductKey,
  type DemoTemplateKey,
} from '../domain/demo-seed';
import { GoalsService } from '../goals/goals.service';
import { MealsService } from '../meals/meals.service';
import type { PutMealRecordDto } from '../meals/meals.dto';
import { PlansService } from '../plans/plans.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from '../products/products.service';
import { PurchasesService } from '../purchases/purchases.service';
import { TemplatesService } from '../templates/templates.service';
import { WeightsService } from '../weights/weights.service';

/**
 * 체험 계정에 예시 데이터를 넣는다 (DEC-113).
 *
 * 행을 직접 만들지 않고 화면의 요청이 타는 것과 같은 서비스(식품·구매·식단·식단표·식사 기록·하루 완료·체중)를
 * 순서대로 부른다. 스냅샷·원장·완료 판정이 실제 사용과 같은 코드로 만들어지므로 예시 데이터가 규칙과 어긋날 수 없다.
 * 그 뒤 한 번, 이 계정의 시각 컬럼만 과거로 옮긴다(`backdate`): 원장·기록이 모두 '방금' 으로 찍히면
 * 원장 화면과 소진 예측의 기준일이 실제 사용과 달라지기 때문이다.
 */
@Injectable()
export class DemoSeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly goals: GoalsService,
    private readonly products: ProductsService,
    private readonly purchases: PurchasesService,
    private readonly templates: TemplatesService,
    private readonly plans: PlansService,
    private readonly meals: MealsService,
    private readonly weights: WeightsService,
  ) {}

  /** user 는 방금 만든 체험 계정이어야 한다(가입일이 계획의 첫날로 옮겨져 있어야 지난 날을 완료할 수 있다) */
  async seed(user: User, now: Date): Promise<void> {
    const plan = buildDemoPlan(now);

    await this.goals.create(user, { effectiveFrom: plan.startDate, ...plan.goal });

    const productIds = new Map<DemoProductKey, string>();
    for (const p of plan.products) {
      const created = await this.products.create(user.id, {
        name: p.name,
        stockUnit: p.stockUnit,
        unitLabel: p.unitLabel,
        unitsPerPackage: p.unitsPerPackage,
        packWeightG: p.packWeightG,
        isStockTracked: p.isStockTracked,
        defaultServingAmount: p.defaultServingAmount,
        initialStock: p.initialStock,
      });
      await this.products.saveNutrition(user.id, created.id, p.nutrition);
      productIds.set(p.key, created.id);
    }
    const items = (list: DemoItem[]) =>
      list.map((i) => ({
        productId: idOf(productIds, i.product),
        quantity: i.quantity,
        unit: i.unit,
      }));

    const templateIds = new Map<DemoTemplateKey, string>();
    for (const t of plan.templates) {
      const created = await this.templates.create(user, { name: t.name, items: items(t.items) });
      templateIds.set(t.key, created.id);
    }
    await this.plans.putWeeklyGrid(user.id, {
      cells: plan.weekly.map((w) => ({
        weekday: w.weekday,
        slot: w.slot,
        planType: 'template',
        templateId: idOf(templateIds, w.template),
      })),
    });

    for (const b of plan.purchases) {
      await this.purchases.create(
        user.id,
        {
          productId: idOf(productIds, b.product),
          quantity: b.quantity,
          purchasedOn: b.date,
          received: b.received,
        },
        undefined,
      );
    }

    // 식사 기록은 날짜·끼니 순으로: 입고가 모두 끝난 뒤라 차감 시점에 남은 양이 음수가 되지 않는다
    for (const m of plan.meals) {
      const body: PutMealRecordDto =
        m.status === 'skipped'
          ? { status: 'skipped', version: null }
          : m.kind === 'outside'
            ? { status: 'eaten', kind: 'outside', outsideItems: m.outsideItems, version: null }
            : { status: 'eaten', kind: 'home', items: items(m.items), version: null };
      if (m.slot === 'extra') {
        await this.meals.createExtra(user, m.date, { ...body, version: undefined }, undefined);
      } else {
        await this.meals.putRecord(user, m.date, m.slot, body, undefined);
      }
    }
    for (const date of plan.completions) await this.meals.complete(user, date, {});
    for (const w of plan.weights) await this.weights.put(user, w.date, { weightKg: w.weightKg });

    await this.plans.putOverride(user.id, plan.override.date, plan.override.slot, {
      planType: 'none',
      note: plan.override.note,
    });

    await this.backdate(user.id, plan);
  }

  /**
   * 이 계정의 시각 컬럼을 계획의 날짜로 옮긴다. 값(수량·영양·상태)은 건드리지 않는다.
   * 원장은 append-only 이고(erd §3) 여기서도 행을 고치거나 지우지 않는다: 방금 만든 예시 계정의 '언제' 만 맞춘다.
   */
  private async backdate(userId: string, plan: DemoPlan): Promise<void> {
    const tz = DEMO_TIMEZONE;
    const start = demoInstant(plan.startDate, DEMO_START_TIME);
    const slotTime = Prisma.sql`CASE slot::text ${Prisma.join(
      Object.entries(DEMO_SLOT_TIMES).map(
        ([slot, time]) => Prisma.sql`WHEN ${slot} THEN ${time}::time`,
      ),
      ' ',
    )} END`;
    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        UPDATE meal_records r
        SET created_at = t.ts, updated_at = t.ts,
            eaten_at = CASE WHEN r.status = 'eaten' THEN t.ts ELSE NULL END
        FROM (
          SELECT id, (meal_date + ${slotTime}) AT TIME ZONE ${tz} AS ts
          FROM meal_records WHERE user_id = ${userId}::uuid
        ) t
        WHERE r.id = t.id`,
      this.prisma.$executeRaw`
        UPDATE stock_movements m SET created_at = r.created_at
        FROM meal_records r
        WHERE m.meal_record_id = r.id AND m.user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE purchases
        SET created_at = (purchased_on + ${DEMO_RECEIPT_TIME}::time) AT TIME ZONE ${tz},
            updated_at = (purchased_on + ${DEMO_RECEIPT_TIME}::time) AT TIME ZONE ${tz}
        WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE stock_receipts sr SET received_at = p.created_at
        FROM purchases p
        WHERE sr.purchase_id = p.id AND sr.user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE stock_receipts SET received_at = ${start}
        WHERE user_id = ${userId}::uuid AND purchase_id IS NULL`,
      this.prisma.$executeRaw`
        UPDATE stock_movements m SET created_at = sr.received_at
        FROM stock_receipts sr
        WHERE m.receipt_id = sr.id AND m.user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE day_completions
        SET completed_at = (on_date + ${DEMO_COMPLETION_TIME}::time) AT TIME ZONE ${tz}
        WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE weight_records
        SET measured_at = (on_date + ${DEMO_WEIGHT_TIME}::time) AT TIME ZONE ${tz}
        WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE products SET created_at = ${start} WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE product_nutrition_versions v SET created_at = ${start}
        FROM products p WHERE v.product_id = p.id AND p.user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE meal_templates SET created_at = ${start} WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE weekly_schedules SET updated_at = ${start} WHERE user_id = ${userId}::uuid`,
      this.prisma.$executeRaw`
        UPDATE goal_histories SET created_at = ${start} WHERE user_id = ${userId}::uuid`,
    ]);
  }
}

function idOf<K extends string>(ids: Map<K, string>, key: K): string {
  const id = ids.get(key);
  if (!id) throw new Error(`demo seed: unknown key ${key}`);
  return id;
}
