import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { FundraisingController } from './fundraising.controller';
import { FundraisingService } from './fundraising.service';

@Module({
  imports: [LedgerModule],
  controllers: [FundraisingController],
  providers: [FundraisingService],
  exports: [FundraisingService],
})
export class FundraisingModule {}
