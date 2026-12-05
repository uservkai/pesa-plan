import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LedgerAccountCategory,
  NormalBalance,
  PaymentMethod,
  TransactionCategory,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const MONEY_STRING_REGEX = /^\d+(\.\d{1,4})?$/;

export class CreateLedgerAccountDto {
  @ApiProperty({ example: '1050' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(32)
  code!: string;

  @ApiProperty({ example: 'Petty Cash' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: LedgerAccountCategory })
  @IsEnum(LedgerAccountCategory)
  category!: LedgerAccountCategory;

  @ApiProperty({ enum: NormalBalance })
  @IsEnum(NormalBalance)
  normalBalance!: NormalBalance;
}

export class JournalLineInputDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  ledgerAccountId!: string;

  @ApiProperty({ example: '1500.00' })
  @IsString()
  @Matches(MONEY_STRING_REGEX, {
    message: 'debitAmount must be a non-negative decimal with up to 4 decimal places.',
  })
  debitAmount!: string;

  @ApiProperty({ example: '0.00' })
  @IsString()
  @Matches(MONEY_STRING_REGEX, {
    message: 'creditAmount must be a non-negative decimal with up to 4 decimal places.',
  })
  creditAmount!: string;

  @ApiPropertyOptional({ example: 'Cash receipt from member' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  memo?: string;
}

export class CreateTransactionDto {
  @ApiProperty({
    enum: [
      TransactionCategory.CONTRIBUTION,
      TransactionCategory.PLEDGE_FULFILMENT,
      TransactionCategory.SAVINGS_DEPOSIT,
      TransactionCategory.SHARE_PURCHASE,
      TransactionCategory.SHARE_REDEMPTION,
      TransactionCategory.LOAN_DISBURSEMENT,
      TransactionCategory.LOAN_REPAYMENT,
      TransactionCategory.INTEREST_INCOME,
      TransactionCategory.EXPENSE,
      TransactionCategory.DISTRIBUTION,
      TransactionCategory.WITHDRAWAL,
      TransactionCategory.ADJUSTMENT,
    ],
    example: TransactionCategory.CONTRIBUTION,
  })
  @IsEnum(TransactionCategory)
  category!: TransactionCategory;

  @ApiProperty({ example: '1500.00' })
  @IsString()
  @Matches(MONEY_STRING_REGEX, {
    message: 'amount must be a positive decimal with up to 4 decimal places.',
  })
  amount!: string;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({ example: 'MPESA-QWE12345' })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  externalReference?: string;

  @ApiProperty({ example: 'Monthly welfare contribution receipt' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(1000)
  description!: string;

  @ApiProperty({ example: '2026-12-05T10:00:00.000Z' })
  @IsDateString()
  transactionDate!: string;

  @ApiPropertyOptional({ example: 'idem-20261205-001' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'If true, validates and posts immediately (requires MANAGE_TRANSACTIONS).',
  })
  @IsOptional()
  @IsBoolean()
  postImmediately?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional reference to an original transaction when recording an ADJUSTMENT.',
  })
  @IsOptional()
  @IsUUID()
  referenceTransactionId?: string;

  @ApiProperty({ type: [JournalLineInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalLineInputDto)
  lines!: JournalLineInputDto[];
}

export class PostTransactionDto {
  @ApiPropertyOptional({ type: [JournalLineInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalLineInputDto)
  lines?: JournalLineInputDto[];
}

export class ReverseTransactionDto {
  @ApiProperty({ example: 'Duplicate entry recorded in error' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;
}
