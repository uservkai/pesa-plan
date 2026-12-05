import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { setupSwagger } from '../src/config/swagger.config';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Platform Foundation & Phase 2 Auth/Groups (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `e2e-owner-${suffix}@example.com`;
  const memberEmail = `e2e-member-${suffix}@example.com`;
  const password = 'E2eStrongPassword123!';

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    setupSwagger(app);
    await app.init();

    prisma = app.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    try {
      if (createdGroupIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.transactionReference.deleteMany({
          where: { transaction: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.journalLine.deleteMany({
          where: { journalEntry: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.journalEntry.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.financialTransaction.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.ledgerAccount.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.accountMembership.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.financialAccount.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.groupInvitation.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.membershipRequest.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.groupMembership.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.group.deleteMany({ where: { id: { in: createdGroupIds } } });
      }
      if (createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
        await prisma.userSession.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
    } finally {
      await app.close();
    }
  }, 30000);

  it('GET /api/v1/health returns readiness payload', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(response.body).toEqual(
      expect.objectContaining({
        service: 'pesa-plan-api',
        version: '0.1.0',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
      }),
    );
  });

  it('GET /api/docs-json exposes OpenAPI specification', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(response.body.paths).toHaveProperty('/api/v1/health');
    expect(response.body.paths).toHaveProperty('/api/v1/auth/login');
    expect(response.body.paths).toHaveProperty('/api/v1/groups');
  });

  it('executes full Phase 2 auth, group, invitation, RBAC, isolation, and logout flow', async () => {
    const ownerAgent = request.agent(app.getHttpServer());
    const memberAgent = request.agent(app.getHttpServer());

    // 1. Protected endpoint rejects unauthenticated request
    await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);

    // 2. Register owner & member
    const ownerReg = await ownerAgent
      .post('/api/v1/auth/register')
      .send({ fullName: 'E2E Owner', email: ownerEmail, password })
      .expect(201);
    createdUserIds.push(ownerReg.body.user.id);
    expect(ownerReg.body.user.passwordHash).toBeUndefined();

    const memberReg = await memberAgent
      .post('/api/v1/auth/register')
      .send({ fullName: 'E2E Member', email: memberEmail, password })
      .expect(201);
    createdUserIds.push(memberReg.body.user.id);

    // 3. Invalid login rejected
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password: 'WrongPassword123!' })
      .expect(401);

    // 4. Refresh token rotation via httpOnly cookie
    const refreshRes = await ownerAgent.post('/api/v1/auth/refresh').send({}).expect(200);
    const ownerToken: string = refreshRes.body.accessToken;
    expect(ownerToken).toBeTruthy();

    // 5. Create group as owner
    const groupRes = await ownerAgent
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `E2E Group ${suffix}`, category: 'Welfare', currency: 'KES' })
      .expect(201);
    const groupId: string = groupRes.body.id;
    createdGroupIds.push(groupId);
    expect(groupRes.body.currentUserRole.code).toBe('OWNER');

    // 6. Cross-group / non-member isolation: member cannot view group before joining
    const memberToken: string = memberReg.body.accessToken;
    await memberAgent
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    // 7. Invite member and accept
    const invRes = await ownerAgent
      .post(`/api/v1/groups/${groupId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail, roleCode: 'MEMBER' })
      .expect(201);

    await memberAgent
      .post(`/api/v1/invitations/${invRes.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    // 8. Member can now view group, but cannot change roles (403)
    await memberAgent
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    const membersRes = await ownerAgent
      .get(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const ownerMembership = membersRes.body.find(
      (m: { userId: string }) => m.userId === ownerReg.body.user.id,
    );
    const memberMembership = membersRes.body.find(
      (m: { userId: string }) => m.userId === memberReg.body.user.id,
    );

    await memberAgent
      .patch(`/api/v1/groups/${groupId}/members/${memberMembership.id}/role`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ roleCode: 'TREASURER' })
      .expect(403);

    // 9. Owner assigns TREASURER role to member
    const roleRes = await ownerAgent
      .patch(`/api/v1/groups/${groupId}/members/${memberMembership.id}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleCode: 'TREASURER' })
      .expect(200);
    expect(roleRes.body.role.code).toBe('TREASURER');

    // 10. Last-owner protection: owner cannot demote self or leave while last owner
    await ownerAgent
      .patch(`/api/v1/groups/${groupId}/members/${ownerMembership.id}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleCode: 'MEMBER' })
      .expect(400);

    await ownerAgent
      .post(`/api/v1/groups/${groupId}/leave`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    // 11. Phase 3: Financial Accounts & Double-Entry Ledger
    const acctRes = await ownerAgent
      .post(`/api/v1/groups/${groupId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Welfare Harambee', accountType: 'FUNDRAISING', currency: 'KES' })
      .expect(201);
    const accountId: string = acctRes.body.id;

    // Member has NOT been granted access to this account -> 403
    await memberAgent
      .get(`/api/v1/accounts/${accountId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    const ledgerAcctsRes = await ownerAgent
      .get(`/api/v1/accounts/${accountId}/ledger-accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const cashAcct = ledgerAcctsRes.body.find((a: { code: string }) => a.code === '1000');
    const incomeAcct = ledgerAcctsRes.body.find((a: { code: string }) => a.code === '4000');

    // Unbalanced transaction rejected (400)
    await ownerAgent
      .post(`/api/v1/accounts/${accountId}/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'CONTRIBUTION',
        amount: '1000.00',
        description: 'Unbalanced test',
        transactionDate: new Date().toISOString(),
        postImmediately: true,
        lines: [
          { ledgerAccountId: cashAcct.id, debitAmount: '1000.00', creditAmount: '0' },
          { ledgerAccountId: incomeAcct.id, debitAmount: '0', creditAmount: '500.00' },
        ],
      })
      .expect(400);

    // Balanced transaction posted atomically
    const txRes = await ownerAgent
      .post(`/api/v1/accounts/${accountId}/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'CONTRIBUTION',
        amount: '1500.00',
        description: 'E2E Contribution',
        transactionDate: new Date().toISOString(),
        idempotencyKey: `e2e-idem-${suffix}`,
        postImmediately: true,
        lines: [
          { ledgerAccountId: cashAcct.id, debitAmount: '1500.00', creditAmount: '0' },
          { ledgerAccountId: incomeAcct.id, debitAmount: '0', creditAmount: '1500.00' },
        ],
      })
      .expect(201);
    expect(txRes.body.status).toBe('POSTED');

    // Duplicate idempotencyKey rejected (409)
    await ownerAgent
      .post(`/api/v1/accounts/${accountId}/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'CONTRIBUTION',
        amount: '1500.00',
        description: 'E2E Contribution',
        transactionDate: new Date().toISOString(),
        idempotencyKey: `e2e-idem-${suffix}`,
        postImmediately: true,
        lines: [
          { ledgerAccountId: cashAcct.id, debitAmount: '1500.00', creditAmount: '0' },
          { ledgerAccountId: incomeAcct.id, debitAmount: '0', creditAmount: '1500.00' },
        ],
      })
      .expect(409);

    // Derived ledger balance = 1500.00
    const ledgerAfterPost = await ownerAgent
      .get(`/api/v1/accounts/${accountId}/ledger`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(ledgerAfterPost.body.recordedBalance).toBe('1500.00');
    expect(ledgerAfterPost.body.isBalanced).toBe(true);

    // Reversal brings derived balance back to 0.00
    await ownerAgent
      .post(`/api/v1/transactions/${txRes.body.id}/reverse`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'E2E reversal test' })
      .expect(200);

    const ledgerAfterRev = await ownerAgent
      .get(`/api/v1/accounts/${accountId}/ledger`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(ledgerAfterRev.body.recordedBalance).toBe('0.00');
    expect(ledgerAfterRev.body.isBalanced).toBe(true);

    // Draft -> Submit -> Post -> Adjustment -> Audit log -> Deactivate -> Delete protection
    const draftRes = await ownerAgent
      .post(`/api/v1/accounts/${accountId}/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        category: 'ADJUSTMENT',
        amount: '250.00',
        description: 'Adjustment entry',
        transactionDate: new Date().toISOString(),
        postImmediately: false,
        referenceTransactionId: txRes.body.id,
        lines: [
          { ledgerAccountId: cashAcct.id, debitAmount: '250.00', creditAmount: '0' },
          { ledgerAccountId: incomeAcct.id, debitAmount: '0', creditAmount: '250.00' },
        ],
      })
      .expect(201);
    expect(draftRes.body.status).toBe('DRAFT');

    await ownerAgent
      .post(`/api/v1/transactions/${draftRes.body.id}/submit`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const postedDraft = await ownerAgent
      .post(`/api/v1/transactions/${draftRes.body.id}/post`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);
    expect(postedDraft.body.status).toBe('POSTED');

    const auditRes = await ownerAgent
      .get(`/api/v1/accounts/${accountId}/audit-logs`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(Array.isArray(auditRes.body)).toBe(true);
    expect(auditRes.body.length).toBeGreaterThanOrEqual(3);

    // Cannot delete account with posted activity (400)
    await ownerAgent
      .delete(`/api/v1/accounts/${accountId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    // Deactivating preserves history
    await ownerAgent
      .post(`/api/v1/accounts/${accountId}/deactivate`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'CLOSED' })
      .expect(200);

    const ledgerAfterClose = await ownerAgent
      .get(`/api/v1/accounts/${accountId}/ledger`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(ledgerAfterClose.body.recordedBalance).toBe('250.00');

    // Second account in same group (unused) can be created and deleted cleanly
    const secondAcctRes = await ownerAgent
      .post(`/api/v1/groups/${groupId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Custom Reserve', accountType: 'CUSTOM', currency: 'KES' })
      .expect(201);

    await ownerAgent
      .delete(`/api/v1/accounts/${secondAcctRes.body.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    // 12. Logout invalidates session and access token immediately
    await ownerAgent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    await ownerAgent
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(401);
  }, 240000);
});
