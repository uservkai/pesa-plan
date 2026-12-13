import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Compliance Workflows: Fundraising, Statement Download RBAC & Account Deletion (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `comp-owner-${suffix}@example.com`;
  const memberEmail = `comp-member-${suffix}@example.com`;
  const deletionUserEmail = `comp-del-${suffix}@example.com`;
  const password = 'CompliancePassword123!';

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  let ownerToken = '';
  let memberToken = '';
  let groupId = '';
  let fundraisingAccountId = '';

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
    await app.init();

    prisma = app.get(PrismaService);
  }, 60000);

  afterAll(async () => {
    try {
      const extraGroups =
        createdUserIds.length > 0
          ? await prisma.group.findMany({
              where: { createdById: { in: createdUserIds } },
              select: { id: true },
            })
          : [];
      const allGroupIds = Array.from(
        new Set([...createdGroupIds, ...extraGroups.map((group) => group.id)]),
      );

      if (allGroupIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.notification.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.externalStatementTransaction.deleteMany({
          where: { statement: { financialAccount: { groupId: { in: allGroupIds } } } },
        });
        await prisma.externalStatement.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.uploadedFile.deleteMany({
          where: { groupId: { in: allGroupIds } },
        });
        await prisma.contribution.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.pledge.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.fundraisingCampaign.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.transactionReference.deleteMany({
          where: { transaction: { financialAccount: { groupId: { in: allGroupIds } } } },
        });
        await prisma.journalLine.deleteMany({
          where: { journalEntry: { financialAccount: { groupId: { in: allGroupIds } } } },
        });
        await prisma.journalEntry.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.financialTransaction.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.ledgerAccount.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.accountMembership.deleteMany({
          where: { financialAccount: { groupId: { in: allGroupIds } } },
        });
        await prisma.financialAccount.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.groupInvitation.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.membershipRequest.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.groupMembership.deleteMany({ where: { groupId: { in: allGroupIds } } });
        await prisma.group.deleteMany({ where: { id: { in: allGroupIds } } });
      }
      if (createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
        await prisma.userSession.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
    } catch (error) {
      console.error('compliance-workflows.e2e-spec cleanup failed:', error);
      throw error;
    } finally {
      await app.close();
    }
  }, 120000);

  it('sets up group, member, and fundraising account', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Compliance Owner', email: ownerEmail, password })
      .expect(201);
    ownerToken = ownerRes.body.accessToken;
    expect(ownerToken).toBeTruthy();
    createdUserIds.push(ownerRes.body.user.id);

    const memberRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Compliance Member', email: memberEmail, password })
      .expect(201);
    memberToken = memberRes.body.accessToken;
    expect(memberToken).toBeTruthy();
    createdUserIds.push(memberRes.body.user.id);

    const grpRes = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `Compliance Group ${suffix}`, currency: 'KES' })
      .expect(201);
    groupId = grpRes.body.id;
    expect(groupId).toBeTruthy();
    createdGroupIds.push(groupId);

    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail, roleCode: 'MEMBER' })
      .expect(201);
    expect(invRes.body.id).toBeTruthy();

    const acceptRes = await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invRes.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`);
    if (acceptRes.status !== 200) {
      throw new Error(
        `Invitation acceptance failed with HTTP ${acceptRes.status}: ${JSON.stringify(acceptRes.body)}`,
      );
    }

    const accRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Harambee Fund', accountType: 'FUNDRAISING', currency: 'KES' });
    if (accRes.status !== 201) {
      throw new Error(
        `Account creation failed with HTTP ${accRes.status}: ${JSON.stringify(accRes.body)}`,
      );
    }
    fundraisingAccountId = accRes.body.id;
    expect(fundraisingAccountId).toBeTruthy();
  }, 120000);

  it('records fundraising campaign, pledge, and contribution with consistent ledger totals', async () => {
    expect(fundraisingAccountId).toBeTruthy();
    expect(ownerToken).toBeTruthy();

    const campaignRes = await request(app.getHttpServer())
      .put(`/api/v1/accounts/${fundraisingAccountId}/fundraising/campaign`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Medical Support Harambee',
        targetAmount: '50000.00',
        startDate: '2026-12-01T00:00:00.000Z',
      });
    if (campaignRes.status !== 200) {
      throw new Error(
        `Campaign upsert failed with HTTP ${campaignRes.status}: ${JSON.stringify(campaignRes.body)}`,
      );
    }

    const pledgeRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${fundraisingAccountId}/pledges`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        pledgerName: 'Compliance Owner',
        amount: '10000.00',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${fundraisingAccountId}/contributions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        pledgeId: pledgeRes.body.id,
        contributorName: 'Compliance Owner',
        amount: '4000.00',
        paymentMethod: 'MPESA',
        paymentReference: `MPESA-${suffix}`,
        transactionDate: '2026-12-10T10:00:00.000Z',
      })
      .expect(201);

    const summaryRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${fundraisingAccountId}/fundraising`)
      .set('Authorization', `Bearer ${ownerToken}`);
    if (summaryRes.status !== 200) {
      throw new Error(
        `Fundraising summary failed with HTTP ${summaryRes.status}: ${JSON.stringify(summaryRes.body)}`,
      );
    }
    expect(summaryRes.body.campaign).toBeTruthy();
    expect(summaryRes.body.campaign.targetAmount).toBe('50000.00');
    expect(summaryRes.body.totalPledged).toBe('10000.00');
    expect(summaryRes.body.totalReceived).toBe('4000.00');
    expect(summaryRes.body.outstandingPledges).toBe('6000.00');
    expect(summaryRes.body.remainingRecordedBalance).toBe('4000.00');

    const ledgerRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${fundraisingAccountId}/ledger`)
      .set('Authorization', `Bearer ${ownerToken}`);
    if (ledgerRes.status !== 200) {
      throw new Error(
        `Ledger fetch failed with HTTP ${ledgerRes.status}: ${JSON.stringify(ledgerRes.body)}`,
      );
    }
    expect(ledgerRes.body.recordedBalance).toBe('4000.00');
    expect(ledgerRes.body.isBalanced).toBe(true);
  }, 120000);

  it('uploads statement and enforces RBAC on authenticated statement download', async () => {
    expect(fundraisingAccountId).toBeTruthy();
    expect(ownerToken).toBeTruthy();
    expect(memberToken).toBeTruthy();

    const csvContent = 'date,description,amount,reference\n2026-12-10,MPESA Deposit,4000.00,REF-001\n';

    const uploadRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${fundraisingAccountId}/statements/upload`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('sourceType', 'MPESA')
      .attach('file', Buffer.from(csvContent, 'utf-8'), {
        filename: 'statement.csv',
        contentType: 'text/csv',
      });
    if (uploadRes.status !== 201) {
      throw new Error(
        `Statement upload failed with HTTP ${uploadRes.status}: ${JSON.stringify(uploadRes.body)}`,
      );
    }

    const statementId = uploadRes.body.statement?.id ?? uploadRes.body.id;
    expect(statementId).toBeDefined();

    await request(app.getHttpServer())
      .get(`/api/v1/accounts/${fundraisingAccountId}/statements/${statementId}/download`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    const downloadRes = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${fundraisingAccountId}/statements/${statementId}/download`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(downloadRes.text).toContain('REF-001');
  }, 120000);

  it('requests account deletion with 90-day grace period, revokes sessions, and allows cancellation', async () => {
    // Sole owner of an active group is blocked from requesting account deletion
    await request(app.getHttpServer())
      .post('/api/v1/users/me/deletion-request')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ currentPassword: password, confirmationText: 'DELETE MY ACCOUNT' })
      .expect(409);

    const delAgent = request.agent(app.getHttpServer());

    const regRes = await delAgent
      .post('/api/v1/auth/register')
      .send({ fullName: 'Deletion Test User', email: deletionUserEmail, password })
      .expect(201);
    const delToken = regRes.body.accessToken;
    createdUserIds.push(regRes.body.user.id);

    const delReqRes = await delAgent
      .post('/api/v1/users/me/deletion-request')
      .set('Authorization', `Bearer ${delToken}`)
      .send({ currentPassword: password, confirmationText: 'DELETE MY ACCOUNT' })
      .expect(200);
    expect(delReqRes.body.deletionScheduledFor).toBeDefined();
    expect(delReqRes.body.gracePeriodDays).toBe(90);

    await delAgent.post('/api/v1/auth/refresh').expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/deletion-cancel')
      .send({ email: deletionUserEmail, password })
      .expect(200);

    await delAgent
      .post('/api/v1/auth/login')
      .send({ email: deletionUserEmail, password })
      .expect(200);
  }, 120000);
});
