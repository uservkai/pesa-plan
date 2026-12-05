import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GroupPermissionGuard } from './group-permission.guard';
import { RbacService } from './rbac.service';

describe('GroupPermissionGuard', () => {
  const groupA = '11111111-1111-4111-8111-111111111111';
  const groupB = '22222222-2222-4222-8222-222222222222';

  let reflector: Reflector;
  let rbacService: { getActiveGroupContext: jest.Mock };
  let guard: GroupPermissionGuard;

  beforeEach(() => {
    reflector = new Reflector();
    rbacService = { getActiveGroupContext: jest.fn() };
    guard = new GroupPermissionGuard(reflector, rbacService as unknown as RbacService);
  });

  function createContext(groupId: string, permissions: string[] = []): ExecutionContext {
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key: unknown) => {
      if (key === 'require_permissions') return permissions;
      return false;
    });

    const request = {
      user: { id: 'user-1', email: 'u@example.com', fullName: 'User', sessionId: 's-1' },
      params: { groupId },
    };

    return {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => (() => undefined),
      getClass: () => class Dummy {},
    } as unknown as ExecutionContext;
  }

  it('blocks cross-group access when user is not an active member of target group', async () => {
    rbacService.getActiveGroupContext.mockImplementation(async (gid: string) => {
      if (gid === groupA) {
        return {
          membershipId: 'm-1',
          groupId: groupA,
          groupStatus: 'ACTIVE',
          roleId: 'r-owner',
          roleCode: 'OWNER',
          roleName: 'Group Owner',
          permissions: ['MANAGE_GROUP', 'MANAGE_ROLES'],
        };
      }
      return null;
    });

    await expect(guard.canActivate(createContext(groupA, ['MANAGE_GROUP']))).resolves.toBe(true);
    await expect(guard.canActivate(createContext(groupB, ['MANAGE_GROUP']))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies access when user lacks required permission in the group', async () => {
    rbacService.getActiveGroupContext.mockResolvedValue({
      membershipId: 'm-2',
      groupId: groupA,
      groupStatus: 'ACTIVE',
      roleId: 'r-member',
      roleCode: 'MEMBER',
      roleName: 'Member',
      permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY'],
    });

    await expect(guard.canActivate(createContext(groupA, ['MANAGE_ROLES']))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
