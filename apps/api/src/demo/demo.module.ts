import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { GoalsModule } from '../goals/goals.module';
import { MealsModule } from '../meals/meals.module';
import { PlansModule } from '../plans/plans.module';
import { ProductsModule } from '../products/products.module';
import { PurchasesModule } from '../purchases/purchases.module';
import { TemplatesModule } from '../templates/templates.module';
import { WeightsModule } from '../weights/weights.module';
import { DemoController } from './demo.controller';
import { DemoSeedService } from './demo-seed.service';
import { DemoService } from './demo.service';
import { GuestPurgeService } from './guest-purge.service';

/** 체험 계정 (DEC-113): 만들기·예시 데이터·만료 뒤 삭제 */
@Module({
  imports: [
    AuthModule,
    GoalsModule,
    ProductsModule,
    PurchasesModule,
    TemplatesModule,
    PlansModule,
    MealsModule,
    WeightsModule,
  ],
  controllers: [DemoController],
  providers: [DemoService, DemoSeedService, GuestPurgeService],
  exports: [DemoService],
})
export class DemoModule {}
