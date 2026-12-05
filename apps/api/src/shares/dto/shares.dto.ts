import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ContributionFrequency,
  DistributionMethod,
  PaymentMethod,
} from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';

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

  @ApiPropertyOptional({ enum: ContributionFrequency, default: ContributionFrequency.MONTHLY })
  @IsOptional()
  @IsEnum(ContributionFrequency)
  contributionFrequency?: ContributionFrequency;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowTransfer?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  allowRedemption?: boolean;

  @ApiPropertyOptional({ enum: DistributionMethod, default: DistributionMethod.PROPORTIONAL_SHARES })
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

  @ApiPropertyOptional({ example: 'share-idem-001' })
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

  @ApiPropertyOptional({ example: 'redeem-idem-001' })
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
}

export class CreateDistributionDto {
  @ApiProperty({ example: '120000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'totalIncome must be a valid decimal.' })
  totalIncome!: string;

  @ApiProperty({ example: '20000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'totalExpenses must be a valid decimal.' })
  totalExpenses!: string;

  @ApiProperty({ example: '80000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'distributedAmount must be a positive decimal.' })
  distributedAmount!: string;
}

export class ApproveDistributionDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.BANK_TRANSFER })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'BANK-DIV-2026' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: 'dist-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
