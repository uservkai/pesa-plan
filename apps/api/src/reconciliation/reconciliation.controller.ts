import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { AccountPermissionGuard, AccountScopedRequest } from '../rbac/account-permission.guard';
import { RequirePermissions } from '../rbac/rbac.decorators';
import {
  CompleteReconciliationDto,
  ConfirmImportDto,
  CreateReconciliationSessionDto,
  DecideMatchDto,
  DisputeExternalDto,
  ManualMatchDto,
  UploadStatementDto,
} from './dto/reconciliation.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Statement Import & Reconciliation')
@ApiBearerAuth('access-token')
@Controller('accounts/:accountId')
@UseGuards(AccountPermissionGuard)
export class ReconciliationController {
  constructor(private readonly reconciliationService: ReconciliationService) {}

  @Post('statements/upload')
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload and preview a CSV or XLSX external statement' })
  async uploadStatement(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @UploadedFile() file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    @Body() dto: UploadStatementDto,
  ) {
    if (!file) {
      throw new BadRequestException('Statement file is required.');
    }
    return this.reconciliationService.uploadStatement(
      accountId,
      user.id,
      req.accountContext!,
      file,
      dto,
    );
  }

  @Post('statements/:statementId/import')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Confirm and import validated rows from a previewed statement' })
  async confirmImport(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ConfirmImportDto,
  ) {
    return this.reconciliationService.confirmImport(
      accountId,
      statementId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('statements')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List uploaded and imported external statements for this account' })
  async listStatements(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.reconciliationService.listStatements(accountId);
  }

  @Get('statements/:statementId')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get statement metadata and imported external transactions' })
  async getStatementDetail(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
  ) {
    return this.reconciliationService.getStatementDetail(accountId, statementId);
  }

  @Get('statements/:statementId/download')
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Download original uploaded statement file securely' })
  async downloadStatement(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('statementId', ParseUUIDPipe) statementId: string,
    @Res() res: Response,
  ) {
    const file = await this.reconciliationService.downloadStatementFile(accountId, statementId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName.replace(/"/g, '')}"`,
    );
    res.send(file.buffer);
  }

  @Get('reconciliation/sessions')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'List historical and active reconciliation sessions' })
  async listSessions(@Param('accountId', ParseUUIDPipe) accountId: string) {
    return this.reconciliationService.listSessions(accountId);
  }

  @Post('reconciliation/sessions')
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Create a reconciliation session and run automated matching' })
  async createSession(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CreateReconciliationSessionDto,
  ) {
    return this.reconciliationService.createSession(accountId, user.id, req.accountContext!, dto);
  }

  @Get('reconciliation/sessions/:sessionId')
  @RequirePermissions('VIEW_ACCOUNT')
  @ApiOperation({ summary: 'Get reconciliation session details, matches, unmatched items, and discrepancies' })
  async getSessionDetail(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.reconciliationService.getSessionDetail(accountId, sessionId);
  }

  @Post('reconciliation/sessions/:sessionId/matches/manual')
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Manually match an external statement entry to a posted ledger transaction' })
  async createManualMatch(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: ManualMatchDto,
  ) {
    return this.reconciliationService.createManualMatch(
      accountId,
      sessionId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('reconciliation/sessions/:sessionId/matches/:matchId/decide')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Confirm, reject, or dispute a suggested reconciliation match' })
  async decideMatch(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DecideMatchDto,
  ) {
    return this.reconciliationService.decideMatch(
      accountId,
      sessionId,
      matchId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('reconciliation/sessions/:sessionId/external/:externalTxId/dispute')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Flag an unmatched external statement entry as disputed for investigation' })
  async flagDiscrepancy(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('externalTxId', ParseUUIDPipe) externalTxId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: DisputeExternalDto,
  ) {
    return this.reconciliationService.flagExternalDiscrepancy(
      accountId,
      sessionId,
      externalTxId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Post('reconciliation/sessions/:sessionId/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('RECONCILE_TRANSACTIONS')
  @ApiOperation({ summary: 'Complete or finalize a reconciliation session status' })
  async completeSession(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AccountScopedRequest,
    @Body() dto: CompleteReconciliationDto,
  ) {
    return this.reconciliationService.completeSession(
      accountId,
      sessionId,
      user.id,
      req.accountContext!,
      dto,
    );
  }

  @Get('reconciliation/sessions/:sessionId/report.csv')
  @RequirePermissions('EXPORT_REPORTS')
  @ApiOperation({ summary: 'Export reconciliation report as CSV' })
  async exportReportCsv(
    @Param('accountId', ParseUUIDPipe) accountId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Res() res: Response,
  ) {
    const csv = await this.reconciliationService.exportSessionReportCsv(accountId, sessionId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="reconciliation-${sessionId.slice(0, 8)}.csv"`,
    );
    res.send(csv);
  }
}
