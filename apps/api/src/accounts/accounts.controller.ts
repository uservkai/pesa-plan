import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { AccountPermissionGuard, AccountScopedRequest } from '../rbac/account-permission.guard';
import { GroupPermissionGuard } from '../rbac/group-permission.guard';
import { RequirePermissions } from '../rbac/rbac.decorators';
import { RbacService } from '../rbac/rbac.service';
import { AccountsService } from './accounts.service';
import {
  AddAccountMemberDto,
  CreateAccountDto,
  DeactivateAccountDto,
  ReopenAccountDto,
  UpdateAccountDto,
  UpdateAccountMemberDto,
} from './dto/accounts.dto';

@ApiTags('Financial Accounts')
@ApiBearerAuth('access-token')
@Controller()
export class AccountsController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly rbacService: RbacService,
  ) {}

  @Post('groups/:groupId/accounts')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Create a new financial account within a group' })
  async createAccount(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAccountDto,
  ) {
    return this.accountsService.createAccount(groupId, user.id, dto);
  }

  @Get('groups/:groupId/accounts')
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'List financial accounts in a group accessible to the current user' })
  async listGroupAccounts(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.accountsService.listGroupAccounts(groupId, user.id);
  }

  @Get('accounts/:accountId')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get financial account details and derived ledger balance' })
  async getAccountDetails(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Req() req: AccountScopedRequest,
  ) {
    return this.accountsService.getAccountDetails(accountId, req.accountContext!);
  }

  @Patch('accounts/:accountId')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Update financial account metadata or status' })
  async updateAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.accountsService.updateAccount(accountId, user.id, req.accountContext!, dto);
  }

  @Post('accounts/:accountId/deactivate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('CLOSE_ACCOUNT')
  @ApiOperation({ summary: 'Deactivate or close a financial account while preserving history' })
  async deactivateAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DeactivateAccountDto,
  ) {
    return this.accountsService.deactivateAccount(accountId, user.id, req.accountContext!, dto);
  }

  @Post('accounts/:accountId/reopen')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('REOPEN_FINANCIAL_ACCOUNT')
  @ApiOperation({ summary: 'Reopen a closed financial account while preserving closure and ledger history' })
  async reopenAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ReopenAccountDto,
  ) {
    return this.accountsService.reopenAccount(accountId, user.id, req.accountContext!, dto);
  }

  @Delete('accounts/:accountId')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('CLOSE_ACCOUNT')
  @ApiOperation({ summary: 'Delete an unused financial account (blocked if posted activity exists)' })
  async deleteAccount(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.accountsService.deleteAccount(accountId, user.id, req.accountContext!);
  }

  @Get('accounts/:accountId/audit-logs')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_AUDIT_LOG')
  @ApiOperation({ summary: 'List immutable audit log records for this financial account' })
  async listAccountAuditLogs(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.accountsService.listAccountAuditLogs(accountId, {
      limit: limit ? Number.parseInt(limit, 10) : undefined,
      offset: offset ? Number.parseInt(offset, 10) : undefined,
    });
  }

  @Get('accounts/:accountId/roles')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List assignable roles for financial account access' })
  async listAssignableRoles() {
    return this.rbacService.listAccountAssignableRoles();
  }

  @Get('accounts/:accountId/members')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List members with access to this financial account' })
  async listAccountMembers(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.accountsService.listAccountMembers(accountId);
  }

  @Post('accounts/:accountId/members')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Grant a group member access to this financial account' })
  async addAccountMember(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: AddAccountMemberDto,
  ) {
    return this.accountsService.addAccountMember(accountId, user.id, req.accountContext!, dto);
  }

  @Patch('accounts/:accountId/members/:memberId')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('MANAGE_ROLES')
  @ApiOperation({ summary: 'Update account member role, status, or permission overrides' })
  async updateAccountMember(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpdateAccountMemberDto,
  ) {
    return this.accountsService.updateAccountMember(
      accountId,
      memberId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Delete('accounts/:accountId/members/:memberId')
  @UseGuards(AccountPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Revoke a member access to this financial account' })
  async removeAccountMember(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.accountsService.removeAccountMember(
      accountId,
      memberId,
      user.id,
      req.accountContext!,
    );
  }
}
