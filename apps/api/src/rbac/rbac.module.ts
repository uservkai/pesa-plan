import { Global, Module } from '@nestjs/common';
import { AccountPermissionGuard } from './account-permission.guard';
import { GroupPermissionGuard } from './group-permission.guard';
import { RbacService } from './rbac.service';

@Global()
@Module({
  providers: [RbacService, GroupPermissionGuard, AccountPermissionGuard],
  exports: [RbacService, GroupPermissionGuard, AccountPermissionGuard],
})
export class RbacModule {}
