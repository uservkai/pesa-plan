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
  CreateWelfareRequestDto,
  DisburseWelfareRequestDto,
  RecordWelfareContributionDto,
  ReviewWelfareRequestDto,
  UpsertWelfareConfigurationDto,
} from './dto/welfare.dto';
import { WelfareService } from './welfare.service';

@ApiTags('Welfare & Emergency Funds')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId/welfare')
@UseGuards(AccountPermissionGuard)
export class WelfareController {
  constructor(private readonly welfareService: WelfareService) {}

  @Get('summary')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get welfare fund summary, eligibility rules, and requests' })
  async getSummary(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
  ) {
    return this.welfareService.getWelfareSummary(accountId, user.id, req.accountContext!);
  }

  @Put('configuration')
  @RequirePermissions('MANAGE_ACCOUNT_SETTINGS')
  @ApiOperation({ summary: 'Configure welfare eligibility and approval rules' })
  async upsertConfig(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: UpsertWelfareConfigurationDto,
  ) {
    return this.welfareService.upsertConfiguration(accountId, user.id, req.accountContext!, dto);
  }

  @Post('contributions')
  @RequirePermissions('RECORD_TRANSACTION')
  @ApiOperation({ summary: 'Record a member welfare contribution and post to ledger' })
  async recordContribution(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: RecordWelfareContributionDto,
  ) {
    return this.welfareService.recordContribution(accountId, user.id, req.accountContext!, dto);
  }

  @Post('requests')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Submit a welfare assistance request (validates eligibility rules)' })
  async createRequest(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateWelfareRequestDto,
  ) {
    return this.welfareService.createRequest(accountId, user.id, req.accountContext!, dto);
  }

  @Post('requests/:requestId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('APPROVE_EXPENSE')
  @ApiOperation({ summary: 'Approve or reject a welfare assistance request' })
  async reviewRequest(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ReviewWelfareRequestDto,
  ) {
    return this.welfareService.reviewRequest(
      accountId,
      requestId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('requests/:requestId/disburse')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('MANAGE_TRANSACTIONS')
  @ApiOperation({ summary: 'Disburse an approved welfare request and post to ledger' })
  async disburseRequest(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DisburseWelfareRequestDto,
  ) {
    return this.welfareService.disburseRequest(
      accountId,
      requestId,
      user.id,
      req.accountContext!,
      dto,
    );
  }
}
