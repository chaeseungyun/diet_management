import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { DemoModule } from '../demo/demo.module';
import { PhotosModule } from '../photos/photos.module';
import { StockModule } from '../stock/stock.module';
import { MaintenanceService } from './maintenance.service';

/** 매일 정리 작업 (DEC-075·084·087·109·113) */
@Module({
  imports: [StockModule, PhotosModule, AiModule, DemoModule],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
