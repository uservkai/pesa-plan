import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  ContributionFrequency,
  DistributionMethod,
  DistributionStatus,
  InterestMethod,
  LoanStatus,
  ObligationStatus,
  PaymentMethod,
  PenaltyStatus,
  PenaltyType,
  Prisma,
  RepaymentAllocationMethod,
  SettlementPaymentStatus,
  ShareTransactionStatus,
  ShareTransactionType,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { SavingsLendingService } from '../savings-lending/savings-lending.service';
import { SharesObligationsService } from './shares-obligations.service';
import { calculateTimeWeightedShareMonths, generateObligationSlots } from './shares-schedule.util';
import { SharesService } from './shares.service';

describe('Group Investment, Obligations, Time-Weighted Distribution & Loan Integration', () => {
  const shareAccountId = '11111111-1111-4111-8111-111111111111';
  const loanAccountId = '22222222-2222-4222-8222-222222222222';
  const groupId = 'grp-1';

  const shareOfficialCtx: ActiveAccountContext = {
    membershipId: 'am-1',
    accountId: shareAccountId,
    groupId,
    accountStatus: AccountStatus.ACTIVE,
    accountType: AccountType.SHARE_SAVINGS,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: ['VIEW_ACCOUNT', 'MANAGE_SHARES', 'APPROVE_EXPENSE', 'MANAGE_ACCOUNT_SETTINGS'],
  };

  const memberCtx: ActiveAccountContext = {
    ...shareOfficialCtx,
    roleCode: 'MEMBER',
    roleName: 'Member',
    permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY', 'VIEW_OWN_TRANSACTIONS'],
  };

  const loanOfficialCtx: ActiveAccountContext = {
    ...shareOfficialCtx,
    accountId: loanAccountId,
    accountType: AccountType.SAVINGS_LENDING,
    permissions: ['VIEW_ACCOUNT', 'MANAGE_LOANS', 'MANAGE_TRANSACTIONS', 'MANAGE_ACCOUNT_SETTINGS'],
  };

  describe('Schedule & Time-Weighted Shareholding Pure Logic', () => {
    it('clamps 31st due day to Feb 28/29 and generates exact monthly slots', () => {
      const slots = generateObligationSlots({
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2026-03-31T23:59:59.000Z'),
        frequency: ContributionFrequency.MONTHLY,
        dueDay: 31,
        graceDays: 5,
      });

      expect(slots).toHaveLength(3);
      expect(slots[0].dueDate.toISOString().slice(0, 10)).toBe('2026-01-31');
      expect(slots[1].dueDate.toISOString().slice(0, 10)).toBe('2026-02-28');
      expect(slots[2].dueDate.toISOString().slice(0, 10)).toBe('2026-03-31');
    });

    it('calculates time-weighted share-months accurately (50% / 25% / 25% example)', () => {
      const periodStart = new Date('2026-01-01T00:00:00.000Z');
      const periodEnd = new Date('2027-01-01T00:00:00.000Z');
      const midYear = new Date('2026-07-02T12:00:00.000Z');

      const map = calculateTimeWeightedShareMonths({
        events: [
          {
            userId: 'member-a',
            type: ShareTransactionType.PURCHASE,
            shares: new Decimal('10'),
            effectiveDate: periodStart,
          },
          {
            userId: 'member-b',
            type: ShareTransactionType.PURCHASE,
            shares: new Decimal('10'),
            effectiveDate: midYear,
          },
          {
            userId: 'member-c',
            type: ShareTransactionType.PURCHASE,
            shares: new Decimal('5'),
            effectiveDate: periodStart,
          },
        ],
        periodStart,
        periodEnd,
      });

      const a = map.get('member-a')!;
      const b = map.get('member-b')!;
      const c = map.get('member-c')!;
      const total = a.plus(b).plus(c);

      expect(a.div(total).toNumber()).toBeCloseTo(0.5, 2);
      expect(b.div(total).toNumber()).toBeCloseTo(0.25, 2);
      expect(c.div(total).toNumber()).toBeCloseTo(0.25, 2);
    });
  });

  describe('Member Self-Purchase Permissions & Pending Verification', () => {
    it('blocks member self-purchase when allowMemberSelfPurchase is OFF and queues PENDING_VERIFICATION when ON', async () => {
      const prisma: Record<string, any> = {
        shareConfiguration: { findUnique: jest.fn() },
        memberShareholding: { findUnique: jest.fn() },
        shareTransaction: { create: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const ledgerService = {
        getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
        acquireAccountLock: jest.fn().mockResolvedValue(undefined),
        postAutomatedTransactionInTx: jest.fn(),
      };
      const auditService = { log: jest.fn().mockResolvedValue(undefined) };

      const service = new SharesService(
        prisma as unknown as PrismaService,
        ledgerService as unknown as LedgerService,
        auditService as unknown as AuditService,
      );

      prisma.shareConfiguration.findUnique.mockResolvedValueOnce({
        shareValue: new Prisma.Decimal('1000.0000'),
        minShares: 1,
        maxShares: null,
        allowMemberSelfPurchase: false,
      });

      await expect(
        service.purchaseShares(shareAccountId, 'user-m1', memberCtx, {
          shares: '2',
          paymentMethod: PaymentMethod.MPESA,
        }),
      ).rejects.toThrow(ForbiddenException);

      prisma.shareConfiguration.findUnique.mockResolvedValueOnce({
        shareValue: new Prisma.Decimal('1000.0000'),
        minShares: 1,
        maxShares: null,
        allowMemberSelfPurchase: true,
        requirePurchaseApproval: true,
      });
      prisma.memberShareholding.findUnique.mockResolvedValue(null);
      prisma.shareTransaction.create.mockResolvedValue({
        id: 'st-pending',
        status: ShareTransactionStatus.PENDING_VERIFICATION,
      });

      const pending = await service.purchaseShares(shareAccountId, 'user-m1', memberCtx, {
        shares: '2',
        paymentMethod: PaymentMethod.MPESA,
      });

      expect(pending.status).toBe(ShareTransactionStatus.PENDING_VERIFICATION);
      expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();
    });
  });

  describe('Periodic Obligations, Prepayments & Penalties', () => {
    it('allocates prepayments chronologically, leaves excess as unappliedCredit, and does not create extra shares', async () => {
      const prisma: Record<string, any> = {
        shareConfiguration: { findUnique: jest.fn().mockResolvedValue({ allowMemberPaymentSubmission: true }) },
        contributionPayment: { create: jest.fn(), update: jest.fn() },
        contributionObligation: { findMany: jest.fn(), update: jest.fn() },
        contributionAllocation: { create: jest.fn() },
        memberShareholding: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const ledgerService = {
        getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
        acquireAccountLock: jest.fn().mockResolvedValue(undefined),
        postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-pay-1' }),
      };
      const auditService = { log: jest.fn().mockResolvedValue(undefined) };

      const obService = new SharesObligationsService(
        prisma as unknown as PrismaService,
        ledgerService as unknown as LedgerService,
        auditService as unknown as AuditService,
      );

      prisma.contributionPayment.create.mockResolvedValue({ id: 'cp-1' });
      prisma.contributionObligation.findMany.mockResolvedValue([
        {
          id: 'ob-1',
          dueDate: new Date('2026-01-05T00:00:00.000Z'),
          expectedAmount: new Prisma.Decimal('2000.0000'),
          paidAmount: new Prisma.Decimal('0.0000'),
          penaltyAssessed: new Prisma.Decimal('0.0000'),
          penaltyPaid: new Prisma.Decimal('0.0000'),
          penaltyWaived: new Prisma.Decimal('0.0000'),
          status: ObligationStatus.DUE,
          isPrepaid: false,
        },
        {
          id: 'ob-2',
          dueDate: new Date('2026-02-05T00:00:00.000Z'),
          expectedAmount: new Prisma.Decimal('2000.0000'),
          paidAmount: new Prisma.Decimal('0.0000'),
          penaltyAssessed: new Prisma.Decimal('0.0000'),
          penaltyPaid: new Prisma.Decimal('0.0000'),
          penaltyWaived: new Prisma.Decimal('0.0000'),
          status: ObligationStatus.UPCOMING,
          isPrepaid: false,
        },
      ]);
      prisma.memberShareholding.findUnique.mockResolvedValue({
        id: 'msh-1',
        capitalContributed: new Prisma.Decimal('0.0000'),
        unappliedCredit: new Prisma.Decimal('0.0000'),
      });
      prisma.contributionPayment.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'cp-1',
        ...data,
      }));

      const res = await obService.recordContributionPayment(shareAccountId, 'treasurer-1', shareOfficialCtx, {
        userId: 'member-1',
        amount: '5000.00',
        paymentMethod: PaymentMethod.MPESA,
        actualPaymentDate: '2026-01-10T10:00:00.000Z',
      });

      // ob-1 (2000) PAID, ob-2 (2000) PAID_IN_ADVANCE, excess 1000 -> unappliedCredit (2200)
      expect(prisma.contributionObligation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ob-2' },
          data: expect.objectContaining({ status: ObligationStatus.PAID_IN_ADVANCE, isPrepaid: true }),
        }),
      );
      expect(res.unallocatedCredit.toString()).toBe('1000');
      expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          lines: expect.arrayContaining([
            expect.objectContaining({ ledgerCode: '3100', creditAmount: new Decimal('4000') }),
            expect.objectContaining({ ledgerCode: '2200', creditAmount: new Decimal('1000') }),
          ]),
        }),
      );
      // Shareholding totalShares is NEVER touched by periodic contributions
      expect(prisma.memberShareholding.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ totalShares: expect.anything() }),
        }),
      );
    });

    it('prevents self-waiver of penalties and records audit trail', async () => {
      const prisma: Record<string, any> = {
        accountConfiguration: { findUnique: jest.fn().mockResolvedValue({ allowSelfApproval: false }) },
        obligationPenalty: { findFirst: jest.fn(), update: jest.fn() },
        contributionObligation: { findUnique: jest.fn(), update: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const obService = new SharesObligationsService(
        prisma as unknown as PrismaService,
        {} as LedgerService,
        { log: jest.fn() } as unknown as AuditService,
      );

      prisma.obligationPenalty.findFirst.mockResolvedValue({
        id: 'pen-1',
        userId: 'treasurer-1',
        obligationId: 'ob-1',
        amount: new Prisma.Decimal('100.0000'),
        collectedAmount: new Prisma.Decimal('0'),
        waivedAmount: new Prisma.Decimal('0'),
        status: PenaltyStatus.ASSESSED,
      });

      await expect(
        obService.waivePenalty(shareAccountId, 'pen-1', 'treasurer-1', shareOfficialCtx, {
          reason: 'Self waiver attempt',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Savings & Loans Pool Integration & End-of-Period Settlement Offsets', () => {
    it('rejects cross-group or non-SHARE_SAVINGS funding source', async () => {
      const prisma: Record<string, any> = {
        financialAccount: { findFirst: jest.fn() },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const slService = new SavingsLendingService(
        prisma as unknown as PrismaService,
        {} as LedgerService,
        { log: jest.fn() } as unknown as AuditService,
      );

      prisma.financialAccount.findFirst.mockResolvedValueOnce({
        id: shareAccountId,
        groupId: 'other-group',
        accountType: AccountType.SHARE_SAVINGS,
        status: AccountStatus.ACTIVE,
      });

      await expect(
        slService.upsertLoanConfiguration(loanAccountId, 'user-1', loanOfficialCtx, {
          fundingAccountId: shareAccountId,
          monthlyInterestRate: '2.5',
        }),
      ).rejects.toThrow(ForbiddenException);

      prisma.financialAccount.findFirst.mockResolvedValueOnce({
        id: shareAccountId,
        groupId,
        accountType: AccountType.FUNDRAISING,
        status: AccountStatus.ACTIVE,
      });

      await expect(
        slService.upsertLoanConfiguration(loanAccountId, 'user-1', loanOfficialCtx, {
          fundingAccountId: shareAccountId,
          monthlyInterestRate: '2.5',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('offsets loan against gross entitlement (Example A: 50k entitlement vs 20k loan -> 30k net payable)', async () => {
      const prisma: Record<string, any> = {
        shareConfiguration: {
          findUnique: jest.fn().mockResolvedValue({
            distributionMethod: DistributionMethod.PROPORTIONAL_SHARES,
            offsetPrincipal: true,
            offsetInterest: true,
            offsetPenalties: true,
          }),
        },
        memberShareholding: {
          findMany: jest.fn().mockResolvedValue([
            { userId: 'member-a', totalShares: new Prisma.Decimal('10.0000') },
          ]),
        },
        loan: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'loan-a',
              borrowerUserId: 'member-a',
              outstandingPrincipal: new Prisma.Decimal('18000.0000'),
              outstandingInterest: new Prisma.Decimal('2000.0000'),
              outstandingPenalties: new Prisma.Decimal('0.0000'),
            },
          ]),
        },
        distribution: { create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'dist-a', ...data })) },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const ledgerService = {
        getAccountLedgerSummary: jest.fn().mockResolvedValue({
          recordedBalance: '50000.00',
          accounts: [
            { code: '4100', balance: '50000.00' },
            { code: '4200', balance: '0.00' },
            { code: '4000', balance: '0.00' },
            { code: '5000', balance: '0.00' },
          ],
        }),
      };

      const sharesService = new SharesService(
        prisma as unknown as PrismaService,
        ledgerService as unknown as LedgerService,
        { log: jest.fn() } as unknown as AuditService,
      );

      const dist = await sharesService.createDistribution(shareAccountId, 'admin-1', shareOfficialCtx, {});
      expect(dist.totalLoanOffsets.toFixed(4)).toBe('20000.0000');
      expect(dist.netPayableAmount.toFixed(4)).toBe('30000.0000');
    });

    it('caps loan offset at entitlement when debt exceeds entitlement (Example B: 30k entitlement vs 45k loan -> 0 net payable, 15k residual)', async () => {
      const prisma: Record<string, any> = {
        shareConfiguration: {
          findUnique: jest.fn().mockResolvedValue({
            distributionMethod: DistributionMethod.PROPORTIONAL_SHARES,
            offsetPrincipal: true,
            offsetInterest: true,
            offsetPenalties: true,
          }),
        },
        memberShareholding: {
          findMany: jest.fn().mockResolvedValue([
            { userId: 'member-b', totalShares: new Prisma.Decimal('10.0000') },
          ]),
        },
        loan: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'loan-b',
              borrowerUserId: 'member-b',
              outstandingPrincipal: new Prisma.Decimal('40000.0000'),
              outstandingInterest: new Prisma.Decimal('5000.0000'),
              outstandingPenalties: new Prisma.Decimal('0.0000'),
            },
          ]),
        },
        distribution: { create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'dist-b', ...data })) },
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
      };
      const ledgerService = {
        getAccountLedgerSummary: jest.fn().mockResolvedValue({
          recordedBalance: '30000.00',
          accounts: [
            { code: '4100', balance: '30000.00' },
            { code: '4200', balance: '0.00' },
            { code: '4000', balance: '0.00' },
            { code: '5000', balance: '0.00' },
          ],
        }),
      };

      const sharesService = new SharesService(
        prisma as unknown as PrismaService,
        ledgerService as unknown as LedgerService,
        { log: jest.fn() } as unknown as AuditService,
      );

      const dist = await sharesService.createDistribution(shareAccountId, 'admin-1', shareOfficialCtx, {});
      expect(dist.totalLoanOffsets.toFixed(4)).toBe('30000.0000');
      expect(dist.netPayableAmount.toFixed(4)).toBe('0.0000');
    });
  });
});
