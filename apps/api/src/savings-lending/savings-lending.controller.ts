import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { AccountPermissionGuard, AccountScopedRequest } from '../rbac/account-permission.guard';
import { RequirePermissions } from '../rbac/rbac.decorators';
import {
  AssessInterestDto,
  CreateLoanApplicationDto,
  DisburseLoanDto,
  RecordLoanRepaymentDto,
  RecordSavingsDto,
  ReviewLoanApplicationDto,
  UpsertLoanConfigurationDto,
  UpsertSavingsConfigurationDto,
} from './dto/savings-lending.dto';
import { SavingsLendingService } from './savings-lending.service';

@ApiTags('Savings & Lending')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId')
@UseGuards(AccountPermissionGuard)
export class SavingsLendingController {
  constructor(private readonly savingsLendingService: SavingsLendingService) {}

  @Get('savings')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get member savings balances and transaction records' })
  async getSavings(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.savingsLendingService.getSavingsSummary(accountId, user.id, req.accountContext!);
  }

  @Get('savings/configuration')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get savings withdrawal rules configuration' })
  async getSavingsConfig(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.savingsLendingService.getSavingsConfiguration(accountId);
  }

  @Put('savings/configuration')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure savings withdrawal rules for this account' })
  async upsertSavingsConfig(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertSavingsConfigurationDto,
  ) {
    return this.savingsLendingService.upsertSavingsConfiguration(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('savings/deposits')
  @RequirePermissions('RECORD_TRANSACTION')
  @ApiOperation({ summary: 'Record a member savings deposit and post to ledger' })
  async depositSavings(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordSavingsDto,
  ) {
    return this.savingsLendingService.recordSavingsDeposit(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('savings/withdrawals')
  @RequirePermissions('MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Record an authorised member savings withdrawal and post to ledger' })
  async withdrawSavings(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordSavingsDto,
  ) {
    return this.savingsLendingService.recordSavingsWithdrawal(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('loans/configuration')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get loan interest, eligibility, and funding pool configuration' })
  async getLoanConfig(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Req() req: AccountScopedRequest,
  ) {
    return this.savingsLendingService.getLoanConfiguration(accountId, req.accountContext);
  }

  @Put('loans/configuration')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure loan interest rate, method, and repayment allocation' })
  async upsertLoanConfig(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertLoanConfigurationDto,
  ) {
    return this.savingsLendingService.upsertLoanConfiguration(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('loans/applications')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List loan applications (own for members, all for loan managers)' })
  async listApplications(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.savingsLendingService.listLoanApplications(
      accountId,
      user.id,
      req.accountContext!,
    );
  }

  @Post('loans/applications')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Submit a loan application with proposed repayment schedule' })
  async createApplication(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateLoanApplicationDto,
  ) {
    return this.savingsLendingService.createLoanApplication(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('loans/applications/:applicationId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_LOANS')
  @ApiOperation({ summary: 'Approve or reject a pending loan application' })
  async reviewApplication(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ReviewLoanApplicationDto,
  ) {
    return this.savingsLendingService.reviewLoanApplication(
      accountId,
      applicationId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('loans/applications/:applicationId/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Withdraw own pending loan application' })
  async withdrawApplication(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.savingsLendingService.withdrawLoanApplication(
      accountId,
      applicationId,
      user.id,
      req.accountContext!,
    );
  }

  @Get('loans')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List loans (own for borrowers, all for loan managers)' })
  async listLoans(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.savingsLendingService.listLoans(accountId, user.id, req.accountContext!);
  }

  @Post('loans/:loanId/disburse')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_LOANS', 'MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Disburse an approved loan and post double-entry ledger entries' })
  async disburseLoan(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('loanId', ParseUUIDPipe) loanId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DisburseLoanDto,
  ) {
    return this.savingsLendingService.disburseLoan(
      accountId,
      loanId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('loans/:loanId/assess-interest')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_LOANS')
  @ApiOperation({ summary: 'Assess monthly interest on outstanding principal and post to ledger' })
  async assessInterest(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('loanId', ParseUUIDPipe) loanId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: AssessInterestDto,
  ) {
    return this.savingsLendingService.assessLoanInterest(
      accountId,
      loanId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('loans/:loanId/repayments')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Record a partial or full loan repayment with interest/principal allocation' })
  async recordRepayment(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('loanId', ParseUUIDPipe) loanId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordLoanRepaymentDto,
  ) {
    return this.savingsLendingService.recordLoanRepayment(
      accountId,
      loanId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('loans/export/csv')
  @RequirePermissions('EXPORT_REPORTS')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export loan portfolio and funding pool linkage as CSV' })
  async exportLoansCsv(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ): Promise<string> {
    const loans = await this.savingsLendingService.listLoans(accountId, user.id, req.accountContext!);
    const headers = [
      'Loan ID',
      'Borrower',
      'Funding Account ID',
      'Principal',
      'Outstanding Principal',
      'Outstanding Interest',
      'Outstanding Penalties',
      'Status',
      'Disbursed At',
    ];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = loans.map((l) =>
      [
        l.id,
        l.borrower?.fullName ?? l.borrowerUserId,
        l.fundingAccountId ?? 'Standalone',
        l.principalAmount.toString(),
        l.outstandingPrincipal.toString(),
        l.outstandingInterest.toString(),
        (l.outstandingPenalties ?? 0).toString(),
        l.status,
        l.disbursedAt ? l.disbursedAt.toISOString() : 'Pending Disbursement',
      ]
        .map(escape)
        .join(','),
    );
    return [headers.map(escape).join(','), ...rows].join('\n');
  }
}
