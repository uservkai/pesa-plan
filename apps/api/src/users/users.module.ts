import { Module } from '@nestjs/common';
import { AccountDeletionScheduler } from './account-deletion.scheduler';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, AccountDeletionScheduler],
  exports: [UsersService, AccountDeletionScheduler],
})
export class UsersModule {}
