import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { REQUIRE_GROUP_OWNER_KEY, REQUIRE_PERMISSIONS_KEY } from './rbac.decorators';
import { ActiveGroupContext, RbacService } from './rbac.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GroupScopedRequest extends Request {
  user?: {
    id: string;
    email: string;
    fullName: string;
    sessionId: string;
  };
  groupContext?: ActiveGroupContext;
}

@Injectable()
export class GroupPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<GroupScopedRequest>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authentication required for group access.');
    }

    const rawGroupId = request.params?.groupId;
    const groupId = Array.isArray(rawGroupId) ? rawGroupId[0] : rawGroupId;
    if (!groupId || !UUID_REGEX.test(groupId)) {
      throw new BadRequestException('Invalid groupId parameter.');
    }

    const groupContext = await this.rbacService.getActiveGroupContext(groupId, user.id);
    if (!groupContext) {
      throw new ForbiddenException('You do not have active membership in this group.');
    }

    request.groupContext = groupContext;

    const requireOwner = this.reflector.getAllAndOverride<boolean>(REQUIRE_GROUP_OWNER_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (requireOwner && groupContext.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only a group owner can perform this operation.');
    }

    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(REQUIRE_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (requiredPermissions.length > 0) {
      const hasAll = requiredPermissions.every((perm) => groupContext.permissions.includes(perm));
      if (!hasAll) {
        throw new ForbiddenException('You do not have permission to perform this operation.');
      }
    }

    return true;
  }
}
