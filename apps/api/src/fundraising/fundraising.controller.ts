import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
  CreatePledgeDto,
  RecordContributionDto,
  ReverseContributionDto,
  UpsertFundraisingCampaignDto,
} from './dto/fundraising.dto';
import { FundraisingService } from './fundraising.service';

@ApiTags('Fundraising & Harambee')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId')
@UseGuards(AccountPermissionGuard)
export class FundraisingController {
  constructor(private readonly fundraisingService: FundraisingService) {}

  @Get('fundraising')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get fundraising campaign summary, totals, and progress' })
  async getSummary(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.fundraisingService.getFundraisingSummary(accountId, user.id, req.accountContext!);
  }

  @Put('fundraising/campaign')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Create or update fundraising campaign target and dates' })
  async upsertCampaign(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertFundraisingCampaignDto,
  ) {
    return this.fundraisingService.upsertCampaign(accountId, user.id, req.accountContext!, dto);
  }

  @Get('pledges')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List fundraising pledges (respects contribution privacy)' })
  async listPledges(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.fundraisingService.listPledges(accountId, user.id, req.accountContext!);
  }

  @Post('pledges')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Record a fundraising pledge (does not affect cash balance)' })
  async createPledge(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreatePledgeDto,
  ) {
    return this.fundraisingService.createPledge(accountId, user.id, req.accountContext!, dto);
  }

  @Patch('pledges/:pledgeId/cancel')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Cancel an unfulfilled pledge' })
  async cancelPledge(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('pledgeId', ParseUUIDPipe) pledgeId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.fundraisingService.cancelPledge(accountId, pledgeId, user.id, req.accountContext!);
  }

  @Get('contributions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List fundraising contributions (respects contribution privacy)' })
  async listContributions(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.fundraisingService.listContributions(accountId, user.id, req.accountContext!);
  }

  @Post('contributions')
  @RequirePermissions('RECORD_TRANSACTION')
  @ApiOperation({ summary: 'Record a fundraising contribution and post double-entry ledger lines' })
  async recordContribution(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordContributionDto,
  ) {
    return this.fundraisingService.recordContribution(
      accountId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('contributions/:contributionId/reverse')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Reverse a posted contribution and roll back pledge fulfilment' })
  async reverseContribution(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('contributionId', ParseUUIDPipe) contributionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ReverseContributionDto,
  ) {
    return this.fundraisingService.reverseContribution(
      accountId,
      contributionId,
      user.id,
      req.accountContext!,
      dto,
    );
  }
}
