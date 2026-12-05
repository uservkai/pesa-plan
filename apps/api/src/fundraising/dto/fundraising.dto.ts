import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ContributorType, PaymentMethod } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const MONEY_REGEX = /^\d+(\.\d{1,4})?$/;

export class UpsertFundraisingCampaignDto {
  @ApiPropertyOptional({ example: 'Community Medical Harambee' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ example: 'Raising funds for urgent hospital bills.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ example: '500000.00' })
  @IsString()
  @Matches(MONEY_REGEX, { message: 'targetAmount must be a positive decimal with up to 4 decimals.' })
  targetAmount!: string;

  @ApiProperty({ example: '2026-12-01T00:00:00.000Z' })
  @IsDateString()
  startDate!: string;

  @ApiPropertyOptional({ example: '2027-01-31T23:59:59.000Z' })
  @IsOptional()
  @IsDateString()
  endDate?: string | null;
}

export class CreatePledgeDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  memberUserId?: string;

  @ApiPropertyOptional({ example: 'Amina Wanjiku' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  pledgerName?: string;

  @ApiPropertyOptional({ example: '+254712345678' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pledgerContact?: string;

  @ApiProperty({ example: '10000.00' })
  @IsString()
  @Matches(MONEY_REGEX, { message: 'amount must be a positive decimal with up to 4 decimals.' })
  amount!: string;

  @ApiPropertyOptional({ example: 'Pledge towards hospital bill' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ example: '2026-12-05T10:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  pledgeDate?: string;

  @ApiPropertyOptional({ example: '2026-12-20T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  expectedDate?: string;
}

export class RecordContributionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  pledgeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  contributorUserId?: string;

  @ApiPropertyOptional({ enum: ContributorType, default: ContributorType.MEMBER })
  @IsOptional()
  @IsEnum(ContributorType)
  contributorType?: ContributorType;

  @ApiPropertyOptional({ example: 'John Kamau' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  contributorName?: string;

  @ApiProperty({ example: '5000.00' })
  @IsString()
  @Matches(MONEY_REGEX, { message: 'amount must be a positive decimal with up to 4 decimals.' })
  amount!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-QWE98765' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiProperty({ example: '2026-12-05T12:00:00.000Z' })
  @IsDateString()
  transactionDate!: string;

  @ApiPropertyOptional({ example: 'First partial contribution against pledge' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @ApiPropertyOptional({ example: 'contrib-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class ReverseContributionDto {
  @ApiProperty({ example: 'Wrong payment reference recorded' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}
