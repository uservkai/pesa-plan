import { Global, Module } from '@nestjs/common';
import { GroupPermissionGuard } from './group-permission.guard';
import { RbacService } from './rbac.service';

@Global()
@Module({
  providers: [RbacService, GroupPermissionGuard],
  exports: [RbacService, GroupPermissionGuard],
})
export class RbacModule {}
