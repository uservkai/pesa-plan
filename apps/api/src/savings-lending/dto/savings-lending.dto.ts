import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  InterestMethod,
  PaymentMethod,
  RepaymentAllocationMethod,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;

export class UpsertSavingsConfigurationDto {
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowWithdrawals?: boolean;

  @ApiPropertyOptional({ example: '500.00', default: '0.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'minRemainingBalance must be a non-negative decimal.' })
  minRemainingBalance?: string;
}

export class RecordSavingsDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ example: '2000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'amount must be a positive decimal.' })
  amount!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-SAV-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-05T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  transactionDate?: string;

  @ApiPropertyOptional({ example: 'sav-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class UpsertLoanConfigurationDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Eligible same-group SHARE_SAVINGS account funding this loan account' })
  @IsOptional()
  @IsUUID()
  fundingAccountId?: string | null;

  @ApiProperty({ example: '2.5', description: 'Monthly interest rate percentage (e.g. 2.5 for 2.5%)' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'monthlyInterestRate must be a non-negative decimal.' })
  monthlyInterestRate!: string;

  @ApiPropertyOptional({ enum: InterestMethod, default: InterestMethod.DECLINING_PRINCIPAL_SIMPLE })
  @IsOptional()
  @IsEnum(InterestMethod)
  interestMethod?: InterestMethod;

  @ApiPropertyOptional({ enum: RepaymentAllocationMethod, default: RepaymentAllocationMethod.INTEREST_FIRST })
  @IsOptional()
  @IsEnum(RepaymentAllocationMethod)
  repaymentAllocation?: RepaymentAllocationMethod;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowPartialRepayment?: boolean;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(4)
  roundingDecimals?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  minMembershipDays?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  minSharesRequired?: number;

  @ApiPropertyOptional({ example: '0.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'minContributionAmount must be a non-negative decimal.' })
  minContributionAmount?: string;

  @ApiPropertyOptional({ example: '50000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'maxLoanAmount must be a positive decimal.' })
  maxLoanAmount?: string | null;

  @ApiPropertyOptional({ example: '3.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'maxLoanToShareRatio must be a positive decimal.' })
  maxLoanToShareRatio?: string | null;

  @ApiPropertyOptional({ default: 24 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  maxRepaymentMonths?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requireGuarantors?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  minGuarantors?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  blockIfArrears?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  blockIfExistingLoan?: boolean;
}

export class CreateLoanApplicationDto {
  @ApiProperty({ example: '15000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'requestedAmount must be a positive decimal.' })
  requestedAmount!: string;

  @ApiProperty({ example: 'Small business inventory restock' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(1000)
  purpose!: string;

  @ApiProperty({ example: 6 })
  @IsInt()
  @Min(1)
  @Max(120)
  repaymentMonths!: number;

  @ApiPropertyOptional({ example: 'Business cashflow statement attached' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  supportingInfo?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  guarantorUserIds?: string[];
}

export class ReviewLoanApplicationDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED'] })
  @IsIn(['APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED'])
  decision!: 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUIRED';

  @ApiPropertyOptional({ example: 'Approved based on active savings history.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reviewNotes?: string;
}

export class DisburseLoanDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-LOAN-DISB-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-05T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  disbursedAt?: string;

  @ApiPropertyOptional({ example: 'disb-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class AssessInterestDto {
  @ApiPropertyOptional({ example: '2026-12-01T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  periodStart?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  periodEnd?: string;

  @ApiPropertyOptional({ example: 'int-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class RecordLoanRepaymentDto {
  @ApiProperty({ example: '3000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'amount must be a positive decimal.' })
  amount!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-REP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-05T15:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  repaidAt?: string;

  @ApiPropertyOptional({ example: 'rep-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
