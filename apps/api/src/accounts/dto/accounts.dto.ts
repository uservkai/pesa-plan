import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AccountMembershipStatus,
  AccountStatus,
  AccountType,
  ContributionVisibility,
  ReconciliationPolicy,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateAccountDto {
  @ApiProperty({ example: 'Medical Emergency Harambee' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: AccountType, example: AccountType.FUNDRAISING })
  @IsEnum(AccountType)
  accountType!: AccountType;

  @ApiPropertyOptional({ example: 'Emergency medical support fund for member family.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'Raise KES 250,000 for hospital bills' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  purpose?: string;

  @ApiPropertyOptional({ example: 'KES' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @ApiPropertyOptional({ enum: ContributionVisibility, default: ContributionVisibility.TRANSPARENT })
  @IsOptional()
  @IsEnum(ContributionVisibility)
  contributionVisibility?: ContributionVisibility;

  @ApiPropertyOptional({ enum: [AccountStatus.DRAFT, AccountStatus.ACTIVE], default: AccountStatus.ACTIVE })
  @IsOptional()
  @IsIn([AccountStatus.DRAFT, AccountStatus.ACTIVE])
  status?: AccountStatus;

  @ApiPropertyOptional({
    enum: ReconciliationPolicy,
    default: ReconciliationPolicy.EXTERNAL_RECONCILIATION_OPTIONAL,
  })
  @IsOptional()
  @IsEnum(ReconciliationPolicy)
  reconciliationPolicy?: ReconciliationPolicy;
}

export class UpdateAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  purpose?: string | null;

  @ApiPropertyOptional({ enum: ContributionVisibility })
  @IsOptional()
  @IsEnum(ContributionVisibility)
  contributionVisibility?: ContributionVisibility;

  @ApiPropertyOptional({ enum: [AccountStatus.DRAFT, AccountStatus.ACTIVE, AccountStatus.SUSPENDED] })
  @IsOptional()
  @IsIn([AccountStatus.DRAFT, AccountStatus.ACTIVE, AccountStatus.SUSPENDED])
  status?: AccountStatus;

  @ApiPropertyOptional({ enum: ReconciliationPolicy })
  @IsOptional()
  @IsEnum(ReconciliationPolicy)
  reconciliationPolicy?: ReconciliationPolicy;
}

export class DeactivateAccountDto {
  @ApiPropertyOptional({ enum: [AccountStatus.SUSPENDED, AccountStatus.CLOSED], default: AccountStatus.CLOSED })
  @IsOptional()
  @IsIn([AccountStatus.SUSPENDED, AccountStatus.CLOSED])
  status?: AccountStatus;
}

export class ReopenAccountDto {
  @ApiProperty({ example: 'Account was closed prematurely before final pledge settlement.' })
  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class PermissionOverrideInputDto {
  @ApiProperty({ example: 'VIEW_SUMMARY' })
  @IsString()
  @IsNotEmpty()
  permissionCode!: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  granted!: boolean;
}

export class AddAccountMemberDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;

  @ApiProperty({ example: 'ACCOUNT_MANAGER' })
  @IsString()
  @IsNotEmpty()
  roleCode!: string;

  @ApiPropertyOptional({ type: [PermissionOverrideInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermissionOverrideInputDto)
  permissionOverrides?: PermissionOverrideInputDto[];
}

export class UpdateAccountMemberDto {
  @ApiPropertyOptional({ example: 'TREASURER' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  roleCode?: string;

  @ApiPropertyOptional({ enum: [AccountMembershipStatus.ACTIVE, AccountMembershipStatus.SUSPENDED] })
  @IsOptional()
  @IsIn([AccountMembershipStatus.ACTIVE, AccountMembershipStatus.SUSPENDED])
  status?: AccountMembershipStatus;

  @ApiPropertyOptional({ type: [PermissionOverrideInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PermissionOverrideInputDto)
  permissionOverrides?: PermissionOverrideInputDto[];
}
