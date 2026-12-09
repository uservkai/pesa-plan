import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { AccountPermissionGuard, AccountScopedRequest } from '../rbac/account-permission.guard';
import { RequirePermissions } from '../rbac/rbac.decorators';
import {
  ApproveDistributionDto,
  CompleteRedemptionDto,
  CreateDistributionDto,
  CreateInvestmentPeriodDto,
  DisputePenaltyDto,
  PaySettlementAllocationDto,
  PurchaseSharesDto,
  RecordContributionPaymentDto,
  RecordInvestmentIncomeDto,
  RedeemSharesDto,
  ReviewShareTransactionDto,
  TransferSharesDto,
  UpdateInvestmentPeriodDto,
  UpdateMemberShareStatusDto,
  UpsertContributionArrangementDto,
  UpsertShareConfigurationDto,
  VerifyContributionPaymentDto,
  WaivePenaltyDto,
} from './dto/shares.dto';
import { SharesObligationsService } from './shares-obligations.service';
import { SharesService } from './shares.service';

@ApiTags('Share-Based Savings')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId/shares')
@UseGuards(AccountPermissionGuard)
export class SharesController {
  constructor(
    private readonly sharesService: SharesService,
    private readonly obligationsService: SharesObligationsService,
  ) {}

  @Get('summary')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get share configuration, pool position, and member shareholdings' })
  async getSummary(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.sharesService.getShareSummary(accountId, user.id, req.accountContext!);
  }

  @Get('pool-position')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get investment pool cash, receivables, reserves, and lending capacity' })
  async getPoolPosition(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.sharesService.getPoolPosition(accountId);
  }

  @Put('configuration')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure share rules, contributions, penalties, and lending limits' })
  async upsertConfiguration(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertShareConfigurationDto,
  ) {
    return this.sharesService.upsertConfiguration(accountId, user.id, req.accountContext!, dto);
  }

  @Get('periods')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List investment periods' })
  async listPeriods(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.sharesService.listInvestmentPeriods(accountId);
  }

  @Post('periods')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Create a fixed investment period' })
  async createPeriod(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateInvestmentPeriodDto,
  ) {
    return this.sharesService.createInvestmentPeriod(accountId, user.id, req.accountContext!, dto);
  }

  @Patch('periods/:periodId')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Update investment period status or distribution method' })
  async updatePeriod(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('periodId', ParseUUIDPipe) periodId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpdateInvestmentPeriodDto,
  ) {
    return this.sharesService.updateInvestmentPeriod(
      accountId,
      periodId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('transactions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List share purchase, transfer, and redemption history' })
  async listTransactions(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.sharesService.listShareTransactions(accountId, user.id, req.accountContext!);
  }

  @Post('purchase')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Record or submit a member share purchase' })
  async purchaseShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: PurchaseSharesDto,
  ) {
    return this.sharesService.purchaseShares(accountId, user.id, req.accountContext!, dto);
  }

  @Post('transactions/:shareTxId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Approve or reject a pending share purchase, transfer, or redemption' })
  async reviewShareTransaction(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('shareTxId', ParseUUIDPipe) shareTxId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ReviewShareTransactionDto,
  ) {
    return this.sharesService.reviewShareTransaction(
      accountId,
      shareTxId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('redeem')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Request or execute a share redemption (when enabled)' })
  async redeemShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RedeemSharesDto,
  ) {
    return this.sharesService.redeemShares(accountId, user.id, req.accountContext!, dto);
  }

  @Post('redemptions/:shareTxId/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Record actual payout for an approved share redemption' })
  async completeRedemption(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('shareTxId', ParseUUIDPipe) shareTxId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CompleteRedemptionDto,
  ) {
    return this.sharesService.completeRedemption(
      accountId,
      shareTxId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('transfer')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Request or execute a share transfer between members' })
  async transferShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: TransferSharesDto,
  ) {
    return this.sharesService.transferShares(accountId, user.id, req.accountContext!, dto);
  }

  @Patch('members/:userId/status')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Update member investment participation status (suspended, exited, etc.)' })
  async updateMemberStatus(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpdateMemberShareStatusDto,
  ) {
    return this.sharesService.updateMemberShareStatus(
      accountId,
      targetUserId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('arrangements')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List member periodic contribution arrangements' })
  async listArrangements(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.obligationsService.listArrangements(accountId, user.id, req.accountContext!);
  }

  @Post('arrangements')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Create or update a member periodic contribution arrangement' })
  async upsertArrangement(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertContributionArrangementDto,
  ) {
    return this.obligationsService.upsertContributionArrangement(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('obligations')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List periodic contribution obligations' })
  async listObligations(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Query('userId') userId?: string,
  ) {
    return this.obligationsService.listObligations(
      accountId,
      user.id,
      req.accountContext!,
      userId,
    );
  }

  @Get('payments')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List periodic contribution payments and prepayment allocations' })
  async listPayments(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.obligationsService.listPayments(accountId, user.id, req.accountContext!);
  }

  @Post('payments')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Record a periodic contribution payment or prepayment' })
  async recordPayment(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordContributionPaymentDto,
  ) {
    return this.obligationsService.recordContributionPayment(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('payments/:paymentId/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Verify or dispute a pending member contribution payment' })
  async verifyPayment(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: VerifyContributionPaymentDto,
  ) {
    return this.obligationsService.verifyContributionPayment(
      accountId,
      paymentId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('penalties')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List assessed, collected, disputed, and waived penalties' })
  async listPenalties(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.obligationsService.listPenalties(accountId, user.id, req.accountContext!);
  }

  @Post('penalties/assess')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Assess penalties on overdue unpaid obligations past grace period' })
  async assessPenalties(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.obligationsService.assessOverduePenalties(accountId, user.id, req.accountContext!);
  }

  @Post('penalties/:penaltyId/waive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Waive an assessed penalty with audit reason' })
  async waivePenalty(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('penaltyId', ParseUUIDPipe) penaltyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: WaivePenaltyDto,
  ) {
    return this.obligationsService.waivePenalty(
      accountId,
      penaltyId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('penalties/:penaltyId/dispute')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Dispute an assessed penalty' })
  async disputePenalty(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('penaltyId', ParseUUIDPipe) penaltyId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DisputePenaltyDto,
  ) {
    return this.obligationsService.disputePenalty(
      accountId,
      penaltyId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('income-expenses')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Record authorised investment income or expense on the pool ledger' })
  async recordIncomeOrExpense(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordInvestmentIncomeDto,
  ) {
    return this.sharesService.recordInvestmentIncomeOrExpense(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('distributions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List surplus distributions and end-of-period settlements' })
  async listDistributions(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.sharesService.listDistributions(accountId);
  }

  @Post('distributions')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Calculate and propose a surplus distribution and settlement with loan offsets' })
  async createDistribution(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateDistributionDto,
  ) {
    return this.sharesService.createDistribution(accountId, user.id, req.accountContext!, dto);
  }

  @Post('distributions/:distributionId/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('APPROVE_EXPENSE')
  @ApiOperation({ summary: 'Approve a surplus distribution / settlement and apply loan offsets' })
  async approveDistribution(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('distributionId', ParseUUIDPipe) distributionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ApproveDistributionDto,
  ) {
    return this.sharesService.approveDistribution(
      accountId,
      distributionId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('distributions/:distributionId/allocations/:allocationId/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Record actual settlement payout for an approved member allocation' })
  async paySettlementAllocation(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('distributionId', ParseUUIDPipe) distributionId: string,
    @Param('allocationId', ParseUUIDPipe) allocationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: PaySettlementAllocationDto,
  ) {
    return this.sharesService.paySettlementAllocation(
      accountId,
      distributionId,
      allocationId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('export/csv')
  @RequirePermissions('EXPORT_REPORTS')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export member shareholdings and obligations register as CSV' })
  async exportShareRegisterCsv(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ): Promise<string> {
    const summary = await this.sharesService.getShareSummary(accountId, user.id, req.accountContext!);
    const headers = [
      'Member',
      'Email',
      'Status',
      'Confirmed Shares',
      'Share Value',
      'Capital Contributed',
      'Total Obligations',
      'Amount Paid',
      'Outstanding Obligations',
      'Arrears',
      'Penalties Assessed',
      'Penalties Collected',
      'Paid In Advance',
      'Linked Loan Balance',
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = summary.shareholdings.map((sh) => {
      const s = sh.obligationsSummary;
      return [
        sh.user?.fullName ?? sh.userId,
        sh.user?.email ?? '',
        sh.membershipStatus ?? 'ACTIVE',
        sh.totalShares.toString(),
        sh.totalValue.toString(),
        (sh.capitalContributed ?? 0).toString(),
        s.totalObligations,
        s.amountPaid,
        s.outstandingObligations,
        s.arrears,
        s.penaltiesAssessed,
        s.penaltiesCollected,
        s.amountPaidInAdvance,
        s.linkedLoanBalance,
      ]
        .map(escape)
        .join(',');
    });
    return [headers.map(escape).join(','), ...rows].join('\n');
  }
}
