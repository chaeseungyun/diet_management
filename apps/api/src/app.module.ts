import { DynamicModule, Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule } from './config/config.module';
import type { Env } from './config/env';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';
import { AuthModule } from './auth/auth.module';
import { MeModule } from './me/me.module';
import { HealthController } from './health/health.controller';
import { GoalsModule } from './goals/goals.module';
import { ProductsModule } from './products/products.module';
import { PurchasesModule } from './purchases/purchases.module';
import { StockModule } from './stock/stock.module';
import { TemplatesModule } from './templates/templates.module';
import { PlansModule } from './plans/plans.module';
import { MealsModule } from './meals/meals.module';
import { WeightsModule } from './weights/weights.module';
import { StatsModule } from './stats/stats.module';
import { NotificationsModule } from './notifications/notifications.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { PhotosModule } from './photos/photos.module';
import { SharingModule } from './sharing/sharing.module';
import { ProfileModule } from './profile/profile.module';
import { AiModule } from './ai/ai.module';
import { DemoModule } from './demo/demo.module';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        // 매분 알림 판정·매일 정리 작업 (DEC-074·075)
        ScheduleModule.forRoot(),
        PrismaModule,
        CommonModule,
        AuthModule,
        MeModule,
        // 단계 1 (api.md §13)
        GoalsModule,
        ProductsModule,
        PurchasesModule,
        StockModule,
        TemplatesModule,
        PlansModule,
        MealsModule,
        WeightsModule,
        // 단계 2
        StatsModule,
        NotificationsModule,
        MaintenanceModule,
        // 단계 3 (EXT-02a)
        PhotosModule,
        // 단계 4 끼니 공유 (DEC-066·090)
        SharingModule,
        ProfileModule,
        // 단계 6 식사 사진 AI 추정 (DEC-105~108)
        AiModule,
        // 체험 계정 (DEC-113)
        DemoModule,
      ],
      controllers: [HealthController],
    };
  }
}
