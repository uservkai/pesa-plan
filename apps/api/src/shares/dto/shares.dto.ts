import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ContributionFrequency,
  DistributionMethod,
  InvestmentPeriodDuration,
  InvestmentPeriodStatus,
  PaymentMethod,
  PenaltyType,
  ShareMembershipStatus,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;

export class UpsertShareConfigurationDto {
  @ApiProperty({ example: '1000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'shareValue must be a positive decimal.' })
  shareValue!: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  minShares?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxShares?: number | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowMemberSelfPurchase?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  requirePurchaseApproval?: boolean;

  @ApiPropertyOptional({ enum: InvestmentPeriodDuration, default: InvestmentPeriodDuration.ANNUALLY })
  @IsOptional()
  @IsEnum(InvestmentPeriodDuration)
  investmentPeriodDuration?: InvestmentPeriodDuration;

  @ApiPropertyOptional({ example: '2000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'contributionAmount must be a valid decimal.' })
  contributionAmount?: string | null;

  @ApiPropertyOptional({ enum: ContributionFrequency, default: ContributionFrequency.MONTHLY })
  @IsOptional()
  @IsEnum(ContributionFrequency)
  contributionFrequency?: ContributionFrequency;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  contributionDueDay?: number | null;

  @ApiPropertyOptional({ example: 14 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  contributionCustomIntervalDays?: number | null;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  contributionGraceDays?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowMemberPaymentSubmission?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  requirePaymentVerification?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  penaltiesEnabled?: boolean;

  @ApiPropertyOptional({ enum: PenaltyType, default: PenaltyType.FIXED })
  @IsOptional()
  @IsEnum(PenaltyType)
  penaltyType?: PenaltyType;

  @ApiPropertyOptional({ example: '100.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'penaltyAmount must be a valid decimal.' })
  penaltyAmount?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  penaltyRecurring?: boolean;

  @ApiPropertyOptional({ example: '1000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'penaltyMaxCap must be a valid decimal.' })
  penaltyMaxCap?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  penaltyOnPartialPayment?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  penaltyCompounding?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowTransfer?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowRedemption?: boolean;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  minHoldingPeriodDays?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  redemptionNoticeDays?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowPartialRedemption?: boolean;

  @ApiPropertyOptional({ enum: DistributionMethod, default: DistributionMethod.TIME_WEIGHTED_SHARES })
  @IsOptional()
  @IsEnum(DistributionMethod)
  distributionMethod?: DistributionMethod;

  @ApiPropertyOptional({ example: '10.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'liquidityReservePercent must be a valid decimal.' })
  liquidityReservePercent?: string;

  @ApiPropertyOptional({ example: '0.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'minLiquidityReserve must be a valid decimal.' })
  minLiquidityReserve?: string;

  @ApiPropertyOptional({ example: '80.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'maxLendingPercent must be a valid decimal.' })
  maxLendingPercent?: string;

  @ApiPropertyOptional({ example: '50000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'maxIndividualLoan must be a valid decimal.' })
  maxIndividualLoan?: string | null;

  @ApiPropertyOptional({ example: '200000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'totalLendingExposureLimit must be a valid decimal.' })
  totalLendingExposureLimit?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  offsetPrincipal?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  offsetInterest?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  offsetPenalties?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  requireOffsetApproval?: boolean;
}

export class CreateInvestmentPeriodDto {
  @ApiProperty({ example: '2026 Annual Investment Cycle' })
  @IsString()
  @MaxLength(160)
  name!: string;

  @ApiPropertyOptional({ enum: InvestmentPeriodDuration, default: InvestmentPeriodDuration.ANNUALLY })
  @IsOptional()
  @IsEnum(InvestmentPeriodDuration)
  durationType?: InvestmentPeriodDuration;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  @IsDateString()
  startDate!: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ enum: DistributionMethod })
  @IsOptional()
  @IsEnum(DistributionMethod)
  distributionMethod?: DistributionMethod;
}

export class UpdateInvestmentPeriodDto {
  @ApiPropertyOptional({ enum: InvestmentPeriodStatus })
  @IsOptional()
  @IsEnum(InvestmentPeriodStatus)
  status?: InvestmentPeriodStatus;

  @ApiPropertyOptional({ enum: DistributionMethod })
  @IsOptional()
  @IsEnum(DistributionMethod)
  distributionMethod?: DistributionMethod;
}

export class PurchaseSharesDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ example: '5' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'shares must be a positive decimal.' })
  shares!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-SHR-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-05T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  transactionDate?: string;

  @ApiPropertyOptional({ example: 'Initial share purchase' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ example: 'Member submitted via mobile transfer' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBackdated?: boolean;

  @ApiPropertyOptional({ example: 'Late registration approved at AGM' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  backdateReason?: string;

  @ApiPropertyOptional({ example: 'share-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class ReviewShareTransactionDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsString()
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ example: 'Verified against M-Pesa statement' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ example: 'review-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class RedeemSharesDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ example: '2' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'shares must be a positive decimal.' })
  shares!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BANK-RED-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiProperty({ example: 'Member partial exit redemption' })
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ default: false, description: 'If true, submits a request requiring approval instead of immediate payout' })
  @IsOptional()
  @IsBoolean()
  requestOnly?: boolean;

  @ApiPropertyOptional({ example: 'redeem-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class CompleteRedemptionDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BANK-RED-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-08T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  paymentDate?: string;

  @ApiPropertyOptional({ example: 'complete-red-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class TransferSharesDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fromUserId?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toUserId!: string;

  @ApiProperty({ example: '2' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'shares must be a positive decimal.' })
  shares!: string;

  @ApiProperty({ example: 'Member-to-member share transfer' })
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requestOnly?: boolean;
}

export class UpsertContributionArrangementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  investmentPeriodId?: string;

  @ApiProperty({ example: '2000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'expectedAmount must be a positive decimal.' })
  expectedAmount!: string;

  @ApiProperty({ enum: ContributionFrequency, example: ContributionFrequency.MONTHLY })
  @IsEnum(ContributionFrequency)
  frequency!: ContributionFrequency;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  dueDay?: number;

  @ApiPropertyOptional({ example: 14 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  customIntervalDays?: number;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(90)
  graceDays?: number;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  @IsDateString()
  effectiveStartDate!: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isBackdated?: boolean;

  @ApiPropertyOptional({ example: 'Member joined in March, commitment backdated to January' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  backdateReason?: string;

  @ApiPropertyOptional({ example: 'Annual commitment increase' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeReason?: string;
}

export class RecordContributionPaymentDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ example: '6000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'amount must be a positive decimal.' })
  amount!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-CONT-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-03-05T10:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  actualPaymentDate?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  obligationIds?: string[];

  @ApiPropertyOptional({ example: 'Advance payment for Q1-Q2' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ example: 'cont-pay-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class VerifyContributionPaymentDto {
  @ApiProperty({ enum: ['VERIFIED', 'DISPUTED'] })
  @IsString()
  decision!: 'VERIFIED' | 'DISPUTED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class WaivePenaltyDto {
  @ApiProperty({ example: 'Hospitalisation hardship waiver approved' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class DisputePenaltyDto {
  @ApiProperty({ example: 'Payment was made before grace period ended' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class RecordInvestmentIncomeDto {
  @ApiProperty({ example: '15000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'amount must be a positive decimal.' })
  amount!: string;

  @ApiProperty({ enum: ['INCOME', 'EXPENSE'] })
  @IsString()
  kind!: 'INCOME' | 'EXPENSE';

  @ApiProperty({ example: 'Treasury bill dividend income' })
  @IsString()
  @MaxLength(500)
  description!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  transactionDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class CustomAllocationInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ example: '10000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX)
  amount!: string;
}

export class CreateDistributionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  investmentPeriodId?: string;

  @ApiPropertyOptional({ enum: DistributionMethod })
  @IsOptional()
  @IsEnum(DistributionMethod)
  allocationMethod?: DistributionMethod;

  @ApiPropertyOptional({ example: '120000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'totalIncome must be a valid decimal.' })
  totalIncome?: string;

  @ApiPropertyOptional({ example: '20000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'totalExpenses must be a valid decimal.' })
  totalExpenses?: string;

  @ApiPropertyOptional({ example: '5000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'requiredReserves must be a valid decimal.' })
  requiredReserves?: string;

  @ApiPropertyOptional({ example: '0.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'otherLiabilities must be a valid decimal.' })
  otherLiabilities?: string;

  @ApiPropertyOptional({ example: '80000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'distributedAmount must be a positive decimal.' })
  distributedAmount?: string;

  @ApiPropertyOptional({ type: [CustomAllocationInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomAllocationInputDto)
  customAllocations?: CustomAllocationInputDto[];
}

export class ApproveDistributionDto {
  @ApiPropertyOptional({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ example: 'BANK-DIV-2026' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ default: false, description: 'If true, only approves settlement & applies loan offsets without immediately paying out cash' })
  @IsOptional()
  @IsBoolean()
  approveOnly?: boolean;

  @ApiPropertyOptional({ example: 'dist-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class PaySettlementAllocationDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BANK-SET-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: 'settle-pay-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class UpdateMemberShareStatusDto {
  @ApiProperty({ enum: ShareMembershipStatus })
  @IsEnum(ShareMembershipStatus)
  membershipStatus!: ShareMembershipStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  statusNotes?: string;
}
