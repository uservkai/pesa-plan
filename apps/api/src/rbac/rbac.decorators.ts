import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PERMISSIONS_KEY = 'require_permissions';
export const REQUIRE_GROUP_OWNER_KEY = 'require_group_owner';

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, permissions);

export const RequireGroupOwner = () => SetMetadata(REQUIRE_GROUP_OWNER_KEY, true);
