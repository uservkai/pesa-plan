import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ReconciliationMatchStatus,
  ReconciliationSessionStatus,
  StatementSourceType,
} from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const MONEY_REGEX = /^-?\d+(\.\d{1,4})?$/;
const POSITIVE_MONEY_REGEX = /^\d+(\.\d{1,4})?$/;

export class UploadStatementDto {
  @ApiProperty({ enum: StatementSourceType, example: StatementSourceType.MPESA })
  @IsEnum(StatementSourceType)
  sourceType!: StatementSourceType;

  @ApiPropertyOptional({ example: '15000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'openingBalance must be a valid decimal.' })
  openingBalance?: string;

  @ApiPropertyOptional({ example: '42500.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'closingBalance must be a valid decimal.' })
  closingBalance?: string;

  @ApiPropertyOptional({ description: 'Optional JSON string of column mapping overrides' })
  @IsOptional()
  @IsString()
  columnMapping?: string;
}

export class ConfirmImportDto {
  @ApiPropertyOptional({ example: '15000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'openingBalance must be a valid decimal.' })
  openingBalance?: string;

  @ApiPropertyOptional({ example: '42500.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'closingBalance must be a valid decimal.' })
  closingBalance?: string;

  @ApiPropertyOptional({ description: 'Optional JSON string of column mapping overrides' })
  @IsOptional()
  @IsString()
  columnMapping?: string;
}

export class CreateReconciliationSessionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  statementId?: string;

  @ApiProperty({ example: '2026-12-01T00:00:00.000Z' })
  @IsDateString()
  periodStart!: string;

  @ApiProperty({ example: '2026-12-31T23:59:59.000Z' })
  @IsDateString()
  periodEnd!: string;

  @ApiPropertyOptional({ example: '15000.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'openingExternalBalance must be a valid decimal.' })
  openingExternalBalance?: string;

  @ApiPropertyOptional({ example: '42500.00' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX, { message: 'closingExternalBalance must be a valid decimal.' })
  closingExternalBalance?: string;

  @ApiPropertyOptional({ example: 'December 2026 M-Pesa statement reconciliation' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class ManualMatchDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  externalTransactionId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  internalTransactionId!: string;

  @ApiPropertyOptional({ example: '2500.00' })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_MONEY_REGEX, { message: 'matchedAmount must be a positive decimal.' })
  matchedAmount?: string;

  @ApiPropertyOptional({ example: 'Matched by reference variation' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class DecideMatchDto {
  @ApiProperty({ enum: ['CONFIRMED', 'REJECTED', 'DISPUTED'] })
  @IsIn([
    ReconciliationMatchStatus.CONFIRMED,
    ReconciliationMatchStatus.REJECTED,
    ReconciliationMatchStatus.DISPUTED,
  ])
  decision!: 'CONFIRMED' | 'REJECTED' | 'DISPUTED';

  @ApiPropertyOptional({ example: 'Confirmed against M-Pesa receipt' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DisputeExternalDto {
  @ApiProperty({ example: 'Bank charge requires treasurer review and ledger adjustment' })
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}

export class CompleteReconciliationDto {
  @ApiPropertyOptional({
    enum: [
      ReconciliationSessionStatus.RECONCILED,
      ReconciliationSessionStatus.PARTIALLY_RECONCILED,
      ReconciliationSessionStatus.DISCREPANCY_DETECTED,
      ReconciliationSessionStatus.UNDER_REVIEW,
    ],
  })
  @IsOptional()
  @IsIn([
    ReconciliationSessionStatus.RECONCILED,
    ReconciliationSessionStatus.PARTIALLY_RECONCILED,
    ReconciliationSessionStatus.DISCREPANCY_DETECTED,
    ReconciliationSessionStatus.UNDER_REVIEW,
  ])
  status?:
    | 'RECONCILED'
    | 'PARTIALLY_RECONCILED'
    | 'DISCREPANCY_DETECTED'
    | 'UNDER_REVIEW';

  @ApiPropertyOptional({ example: 'All statement items verified against ledger.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
