import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApprovalDecisionType, PaymentMethod } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const MONEY_REGEX = /^\d+(\.\d{1,4})?$/;

export class CreateExpenseDto {
  @ApiProperty({ example: 'Hospital Deposit' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'Initial hospital admission deposit for member' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(2000)
  description!: string;

  @ApiProperty({ example: 'Medical' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category!: string;

  @ApiProperty({ example: 'Kenyatta National Hospital' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  payee!: string;

  @ApiProperty({ example: '25000.00' })
  @IsString()
  @Matches(MONEY_REGEX, { message: 'amount must be a positive decimal with up to 4 decimals.' })
  amount!: string;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ example: '2026-12-10T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  requestedPaymentDate?: string;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class DecideExpenseDto {
  @ApiProperty({ enum: ApprovalDecisionType })
  @IsEnum(ApprovalDecisionType)
  decision!: ApprovalDecisionType;

  @ApiPropertyOptional({ example: 'Verified invoice and supporting receipt.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class PayExpenseDto {
  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.MPESA })
  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @ApiProperty({ example: 'MPESA-PAY-001' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  paymentReference!: string;

  @ApiPropertyOptional({ example: '2026-12-05T14:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @ApiPropertyOptional({ example: 'pay-exp-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;
}

export class UpsertExpenseApprovalRuleDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  @Max(10)
  requiredApprovals!: number;

  @ApiProperty({ example: false })
  @IsBoolean()
  allowSelfApproval!: boolean;
}
