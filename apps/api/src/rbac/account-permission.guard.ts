import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { REQUIRE_PERMISSIONS_KEY } from './rbac.decorators';
import { ActiveAccountContext, RbacService } from './rbac.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccountScopedRequest extends Request {
  user?: {
    id: string;
    email: string;
    fullName: string;
    sessionId: string;
  };
  accountContext?: ActiveAccountContext;
}

@Injectable()
export class AccountPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AccountScopedRequest>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Authentication required for financial account access.');
    }

    const rawAccountId = request.params?.accountId;
    const accountId = Array.isArray(rawAccountId) ? rawAccountId[0] : rawAccountId;
    if (!accountId || !UUID_REGEX.test(accountId)) {
      throw new BadRequestException('Invalid accountId parameter.');
    }

    const accountExists = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
      select: { id: true },
    });
    if (!accountExists) {
      throw new NotFoundException('Financial account not found.');
    }

    const accountContext = await this.rbacService.getActiveAccountContext(accountId, user.id);
    if (!accountContext) {
      throw new ForbiddenException('You do not have access to this financial account.');
    }

    request.accountContext = accountContext;

    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(REQUIRE_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    if (requiredPermissions.length > 0) {
      const hasAll = requiredPermissions.every((perm) =>
        accountContext.permissions.includes(perm),
      );
      if (!hasAll) {
        throw new ForbiddenException(
          'You do not have the required permission on this financial account.',
        );
      }
    }

    return true;
  }
}
