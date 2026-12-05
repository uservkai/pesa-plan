import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { SavingsLendingController } from './savings-lending.controller';
import { SavingsLendingService } from './savings-lending.service';

@Module({
  imports: [LedgerModule],
  controllers: [SavingsLendingController],
  providers: [SavingsLendingService],
  exports: [SavingsLendingService],
})
export class SavingsLendingModule {}
