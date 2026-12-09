import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Phase 6 Shares Investment & Savings/Loans Integration (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `p6fin-owner-${suffix}@example.com`;
  const borrowerEmail = `p6fin-borrower-${suffix}@example.com`;
  const password = 'P6FinPassword123!';

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  let ownerToken = '';
  let borrowerToken = '';
  let groupId = '';
  let shareAccountId = '';
  let loanAccountId = '';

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
      if (createdGroupIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.notification.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.contributionAllocation.deleteMany({
          where: { payment: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.obligationPenalty.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.contributionPayment.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.contributionObligation.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.contributionArrangement.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.distributionAllocation.deleteMany({
          where: { distribution: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.distribution.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.investmentPeriod.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.shareTransaction.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.memberShareholding.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.shareConfiguration.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.loanRepayment.deleteMany({
          where: { loan: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.interestAssessment.deleteMany({
          where: { loan: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.loan.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.loanApplication.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.loanConfiguration.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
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
  }, 120000);

  it('sets up Share-Based Savings pool, purchases shares, and links Savings & Loans funding source', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Pool Owner', email: ownerEmail, password })
      .expect(201);
    ownerToken = ownerRes.body.accessToken;
    createdUserIds.push(ownerRes.body.user.id);

    const borrowerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Pool Borrower', email: borrowerEmail, password })
      .expect(201);
    borrowerToken = borrowerRes.body.accessToken;
    createdUserIds.push(borrowerRes.body.user.id);

    const grpRes = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `P6 Investment Pool ${suffix}`, currency: 'KES' })
      .expect(201);
    groupId = grpRes.body.id;
    createdGroupIds.push(groupId);

    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: borrowerEmail, roleCode: 'MEMBER' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invRes.body.id}/accept`)
      .set('Authorization', `Bearer ${borrowerToken}`)
      .expect(200);

    const shRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Investment Shares Pool', accountType: 'SHARE_SAVINGS', currency: 'KES' })
      .expect(201);
    shareAccountId = shRes.body.id;

    const slRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Group Lending', accountType: 'SAVINGS_LENDING', currency: 'KES' })
      .expect(201);
    loanAccountId = slRes.body.id;

    // Configure Share-Based Savings pool
    await request(app.getHttpServer())
      .put(`/api/v1/accounts/${shareAccountId}/shares/configuration`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        shareValue: '1000',
        minShares: 1,
        contributionFrequency: 'MONTHLY',
        contributionAmount: '2000',
        distributionMethod: 'TIME_WEIGHTED_SHARES',
        liquidityReservePercent: '10',
        maxLendingPercent: '80',
      })
      .expect(200);

    // Owner purchases 10 shares (KES 10,000) with idempotency
    const idemPurchase = `e2e-buy-${suffix}`;
    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${shareAccountId}/shares/purchase`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        shares: '10',
        paymentMethod: 'MPESA',
        paymentReference: 'MPESA-1',
        idempotencyKey: idemPurchase,
      })
      .expect(201);

    // Duplicate idempotencyKey does not double-post
    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${shareAccountId}/shares/purchase`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        shares: '10',
        paymentMethod: 'MPESA',
        paymentReference: 'MPESA-1',
        idempotencyKey: idemPurchase,
      })
      .expect(201);

    const summary = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${shareAccountId}/shares/summary`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(Number(summary.body.totalShareValue)).toBe(10000);

    // Link Savings & Loans to Share-Based Savings funding pool
    await request(app.getHttpServer())
      .put(`/api/v1/accounts/${loanAccountId}/loans/configuration`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fundingAccountId: shareAccountId,
        monthlyInterestRate: '5',
        interestMethod: 'DECLINING_PRINCIPAL_SIMPLE',
        repaymentAllocation: 'INTEREST_FIRST',
        minSharesRequired: 0,
        blockIfArrears: false,
      })
      .expect(200);
  }, 120000);

  it('executes pool-funded loan lifecycle, maintains balanced ledgers, and separates principal recovery from interest income', async () => {
    // Borrower applies for KES 5,000 loan
    const appRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${loanAccountId}/loans/applications`)
      .set('Authorization', `Bearer ${borrowerToken}`)
      .send({
        requestedAmount: '5000',
        repaymentMonths: 3,
        purpose: 'Inventory restock',
      })
      .expect(201);

    // Owner approves loan
    const reviewRes = await request(app.getHttpServer())
      .post(`/api/v1/accounts/${loanAccountId}/loans/applications/${appRes.body.id}/review`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ decision: 'APPROVED', reviewNotes: 'Approved for pool-funded test' })
      .expect(200);
    const loanId = reviewRes.body.loan.id;

    // Disburse loan from pool
    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${loanAccountId}/loans/${loanId}/disburse`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ paymentMethod: 'MPESA', paymentReference: 'DISB-1' })
      .expect(200);

    // Assess 1 month interest (5% of 5,000 = 250)
    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${loanAccountId}/loans/${loanId}/assess-interest`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    // Repay KES 5,250 (250 interest + 5,000 principal)
    await request(app.getHttpServer())
      .post(`/api/v1/accounts/${loanAccountId}/loans/${loanId}/repayments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ amount: '5250', paymentMethod: 'MPESA', paymentReference: 'REP-1' })
      .expect(200);

    // Verify Share-Based Savings pool ledger is balanced and interest income = 250.00 (principal 5000 is not income)
    const poolAcct = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${shareAccountId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(poolAcct.body.isLedgerBalanced).toBe(true);
    expect(Number(poolAcct.body.recordedBalance)).toBe(10250);

    const loanAcct = await request(app.getHttpServer())
      .get(`/api/v1/accounts/${loanAccountId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(loanAcct.body.isLedgerBalanced).toBe(true);
  }, 120000);
});
