import {
  Body,
  Controller,
  Get,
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
  CreateExpenseDto,
  DecideExpenseDto,
  PayExpenseDto,
  UpsertExpenseApprovalRuleDto,
} from './dto/expenses.dto';
import { ExpensesService } from './expenses.service';

@ApiTags('Expenses & Disbursements')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId/expenses')
@UseGuards(AccountPermissionGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get('approval-rule')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get configured expense approval rules for this account' })
  async getApprovalRule(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.expensesService.getApprovalRule(accountId);
  }

  @Put('approval-rule')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure expense approval rules for this account' })
  async upsertApprovalRule(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertExpenseApprovalRuleDto,
  ) {
    return this.expensesService.upsertApprovalRule(accountId, user.id, req.accountContext!, dto);
  }

  @Get()
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List expenses, approval decisions, and payment status' })
  async listExpenses(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.expensesService.listExpenses(accountId);
  }

  @Post()
  @RequirePermissions('RECORD_EXPENSE')
  @ApiOperation({ summary: 'Submit an expense request for approval' })
  async createExpense(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.createExpense(accountId, user.id, req.accountContext!, dto);
  }

  @Post(':expenseId/decide')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('APPROVE_EXPENSE')
  @ApiOperation({ summary: 'Approve or reject a pending expense request' })
  async decideExpense(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DecideExpenseDto,
  ) {
    return this.expensesService.decideExpense(
      accountId,
      expenseId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post(':expenseId/pay')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Pay an approved expense and post double-entry ledger disbursement' })
  async payExpense(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: PayExpenseDto,
  ) {
    return this.expensesService.payExpense(
      accountId,
      expenseId,
      user.id,
      req.accountContext!,
      dto,
    );
  }
}
