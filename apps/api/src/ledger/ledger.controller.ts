import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { AccountPermissionGuard, AccountScopedRequest } from '../rbac/account-permission.guard';
import { RequirePermissions } from '../rbac/rbac.decorators';
import {
  CreateLedgerAccountDto,
  CreateTransactionDto,
  PostTransactionDto,
  ReverseTransactionDto,
} from './dto/ledger.dto';
import { LedgerService } from './ledger.service';

@ApiTags('Ledger & Transactions')
@ApiBearerAuth('access-token')
@Controller()
export class LedgerController {
  constructor(private readonly ledgerService: LedgerService) {}

  @Get('accounts/:accountId/ledger')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_SUMMARY')
  @ApiOperation({ summary: 'Get derived ledger account balances and trial balance summary' })
  async getLedgerSummary(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.ledgerService.getAccountLedgerSummary(accountId);
  }

  @Get('accounts/:accountId/ledger/integrity')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Verify cross-product ledger and operational financial integrity' })
  async getIntegrityReport(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.ledgerService.getFinancialIntegrityReport(accountId);
  }

  @Get('accounts/:accountId/ledger-accounts')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List chart of accounts for a financial account' })
  async listLedgerAccounts(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.ledgerService.listLedgerAccounts(accountId);
  }

  @Post('accounts/:accountId/ledger-accounts')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Create a custom ledger account within a financial account' })
  async createLedgerAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateLedgerAccountDto,
  ) {
    return this.ledgerService.createLedgerAccount(accountId, user.id, dto);
  }

  @Post('accounts/:accountId/transactions')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('RECORD_TRANSACTION')
  @ApiOperation({ summary: 'Record a draft or immediately posted double-entry transaction' })
  async createTransaction(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateTransactionDto,
  ) {
    return this.ledgerService.createTransaction(accountId, user.id, req.accountContext!, dto);
  }

  @Get('accounts/:accountId/transactions')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List financial transactions and journal entries for an account' })
  async listTransactions(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.ledgerService.listTransactions(accountId, {
      limit: limit ? Number.parseInt(limit, 10) : undefined,
      offset: offset ? Number.parseInt(offset, 10) : undefined,
    });
  }

  @Get('transactions/:transactionId')
  @ApiOperation({ summary: 'Get transaction and journal entry details' })
  async getTransaction(
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ledgerService.getTransactionById(transactionId, user.id);
  }

  @Post('transactions/:transactionId/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit a draft transaction for posting' })
  async submitTransaction(
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.ledgerService.submitTransaction(transactionId, user.id);
  }

  @Post('transactions/:transactionId/post')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Post a draft or submitted transaction to the double-entry ledger' })
  async postTransaction(
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PostTransactionDto,
  ) {
    return this.ledgerService.postTransaction(transactionId, user.id, dto);
  }

  @Post('transactions/:transactionId/reverse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reverse a posted transaction with an immutable reversing journal entry' })
  async reverseTransaction(
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReverseTransactionDto,
  ) {
    return this.ledgerService.reverseTransaction(transactionId, user.id, dto);
  }
}
