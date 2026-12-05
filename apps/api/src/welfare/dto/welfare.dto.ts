import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import {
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
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;

export class UpsertWelfareConfigurationDto {
  @ApiPropertyOptional({ example: '1000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'minContributionTotal must be a non-negative decimal.' })
  minContributionTotal?: string;

  @ApiPropertyOptional({ example: '50000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'maxAssistanceAmount must be a positive decimal.' })
  maxAssistanceAmount?: string | null;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @IsInt()
  @Min(0)
  waitingPeriodDays?: number;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  allowSelfApproval?: boolean;
}

export class RecordWelfareContributionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ example: '1000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'amount must be a positive decimal.' })
  amount!: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-WEL-001' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  paymentReference?: string;

  @ApiPropertyOptional({ example: '2026-12-05T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  transactionDate?: string;

  @ApiPropertyOptional({ example: 'Monthly welfare contribution' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({ example: 'wel-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class CreateWelfareRequestDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  beneficiaryUserId?: string;

  @ApiProperty({ example: 'Bereavement Assistance' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'Family bereavement support request' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(2000)
  description!: string;

  @ApiProperty({ example: '20000.00' })
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'requestedAmount must be a positive decimal.' })
  requestedAmount!: string;
}

export class ReviewWelfareRequestDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ example: '15000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX, { message: 'approvedAmount must be a positive decimal.' })
  approvedAmount?: string;
}

export class DisburseWelfareRequestDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiProperty({ example: 'MPESA-WEL-PAY-001' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  paymentReference!: string;

  @ApiPropertyOptional({ example: '2026-12-05T15:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @ApiPropertyOptional({ example: 'wel-disb-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}
