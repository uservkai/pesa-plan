import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SharesObligationsService } from './shares-obligations.service';
import { SharesController } from './shares.controller';
import { SharesService } from './shares.service';

@Module({
  imports: [LedgerModule, NotificationsModule],
  controllers: [SharesController],
  providers: [SharesService, SharesObligationsService],
  exports: [SharesService, SharesObligationsService],
})
export class SharesModule {}
