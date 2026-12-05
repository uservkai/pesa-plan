import { Module } from '@nestjs/common';
import { GroupsController } from './groups.controller';
import { GroupsService } from './groups.service';
import { InvitationsController } from './invitations.controller';

@Module({
  controllers: [GroupsController, InvitationsController],
  providers: [GroupsService],
  exports: [GroupsService],
})
export class GroupsModule {}
