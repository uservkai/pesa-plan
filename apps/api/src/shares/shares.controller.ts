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
  ApproveDistributionDto,
  CreateDistributionDto,
  PurchaseSharesDto,
  RedeemSharesDto,
  TransferSharesDto,
  UpsertShareConfigurationDto,
} from './dto/shares.dto';
import { SharesService } from './shares.service';

@ApiTags('Share-Based Savings')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId/shares')
@UseGuards(AccountPermissionGuard)
export class SharesController {
  constructor(private readonly sharesService: SharesService) {}

  @Get('summary')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get share configuration, aggregate totals, and member shareholdings' })
  async getSummary(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.sharesService.getShareSummary(accountId, user.id, req.accountContext!);
  }

  @Put('configuration')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure share price, limits, and distribution policy' })
  async upsertConfiguration(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertShareConfigurationDto,
  ) {
    return this.sharesService.upsertConfiguration(accountId, user.id, req.accountContext!, dto);
  }

  @Get('transactions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List share purchase and redemption history' })
  async listTransactions(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.sharesService.listShareTransactions(accountId, user.id, req.accountContext!);
  }

  @Post('purchase')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Record a member share purchase and post to ledger' })
  async purchaseShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: PurchaseSharesDto,
  ) {
    return this.sharesService.purchaseShares(accountId, user.id, req.accountContext!, dto);
  }

  @Post('redeem')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Redeem member shares (when enabled) and post to ledger' })
  async redeemShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RedeemSharesDto,
  ) {
    return this.sharesService.redeemShares(accountId, user.id, req.accountContext!, dto);
  }

  @Post('transfer')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Transfer shares between members when enabled' })
  async transferShares(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: TransferSharesDto,
  ) {
    return this.sharesService.transferShares(accountId, user.id, req.accountContext!, dto);
  }

  @Get('distributions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List surplus distributions and member allocations' })
  async listDistributions(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.sharesService.listDistributions(accountId);
  }

  @Post('distributions')
  @RequirePermissions('MANAGE_SHARES')
  @ApiOperation({ summary: 'Calculate and create a pending surplus distribution' })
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
  @ApiOperation({ summary: 'Approve a surplus distribution and post ledger payout' })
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
}
