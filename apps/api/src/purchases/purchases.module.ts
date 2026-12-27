import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';

@Module({
  imports: [ProductsModule],
  controllers: [PurchasesController],
  providers: [PurchasesService],
  // 체험 계정의 예시 데이터가 구매·입고를 같은 서비스로 만든다 (DEC-113)
  exports: [PurchasesService],
})
export class PurchasesModule {}
