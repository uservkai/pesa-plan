import { ExecutionContext, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AccountStatus, AccountType } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../prisma/prisma.service';
import { AccountPermissionGuard } from '../rbac/account-permission.guard';
import { ActiveAccountContext, RbacService } from '../rbac/rbac.service';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';

describe('ReconciliationController (RBAC & Secure Statement Storage)', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const statementId = '22222222-2222-4222-8222-222222222222';

  let app: INestApplication;
  let currentPermissions: string[] = [];
  let reconService: {
    uploadStatement: jest.Mock;
    downloadStatementFile: jest.Mock;
  };

  beforeEach(async () => {
    currentPermissions = [];
    reconService = {
      uploadStatement: jest.fn().mockResolvedValue({ statement: { id: statementId } }),
      downloadStatementFile: jest.fn().mockResolvedValue({
        buffer: Buffer.from('date,amount\n2026-12-01,100\n'),
        fileName: 'statement.csv',
        mimeType: 'text/csv',
      }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [ReconciliationController],
      providers: [
        AccountPermissionGuard,
        { provide: ReconciliationService, useValue: reconService },
        {
          provide: PrismaService,
          useValue: {
            financialAccount: { findUnique: jest.fn().mockResolvedValue({ id: accountId }) },
          },
        },
        {
          provide: RbacService,
          useValue: {
            getActiveAccountContext: jest.fn(async (): Promise<ActiveAccountContext> => ({
              membershipId: 'am-1',
              accountId,
              groupId: 'grp-1',
              accountStatus: AccountStatus.ACTIVE,
              accountType: AccountType.FUNDRAISING,
              currency: 'KES',
              roleId: 'role-1',
              roleCode: 'MEMBER',
              roleName: 'Member',
              permissions: currentPermissions,
            })),
          },
        },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate: (ctx: ExecutionContext) => {
              const req = ctx.switchToHttp().getRequest();
              req.user = {
                id: 'user-1',
                email: 'member@pesa-plan.local',
                fullName: 'Test User',
                sessionId: 'sess-1',
              };
              return true;
            },
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('denies statement upload when user lacks RECONCILE_TRANSACTIONS permission', async () => {
    currentPermissions = ['VIEW_ACCOUNT'];

    await request(app.getHttpServer())
      .post(`/accounts/${accountId}/statements/upload`)
      .attach('file', Buffer.from('a,b\n1,2'), 'test.csv')
      .field('sourceType', 'MPESA')
      .expect(403);

    expect(reconService.uploadStatement).not.toHaveBeenCalled();
  });

  it('denies statement download when user lacks RECONCILE_TRANSACTIONS permission', async () => {
    currentPermissions = ['VIEW_ACCOUNT'];

    await request(app.getHttpServer())
      .get(`/accounts/${accountId}/statements/${statementId}/download`)
      .expect(403);

    expect(reconService.downloadStatementFile).not.toHaveBeenCalled();
  });

  it('allows statement download when user has RECONCILE_TRANSACTIONS permission', async () => {
    currentPermissions = ['VIEW_ACCOUNT', 'RECONCILE_TRANSACTIONS'];

    const res = await request(app.getHttpServer())
      .get(`/accounts/${accountId}/statements/${statementId}/download`)
      .expect(200);

    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment; filename="statement.csv"');
    expect(res.text).toContain('date,amount');
    expect(reconService.downloadStatementFile).toHaveBeenCalledWith(accountId, statementId);
  });
});
