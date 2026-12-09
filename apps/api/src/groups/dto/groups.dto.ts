import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OfficialPosition } from '@prisma/client';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { GROUP_ROLE_CODES } from '../../rbac/rbac.constants';

export class CreateGroupDto {
  @ApiProperty({ example: 'Umoja Welfare Association' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ example: 'Community mutual support and savings group.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'Welfare' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional({ example: 'KE', default: 'KE' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  country?: string;

  @ApiPropertyOptional({ example: 'KES', default: 'KES' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @ApiPropertyOptional({ example: 'info@umoja.org' })
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  contactEmail?: string;

  @ApiPropertyOptional({ example: '+254712345678' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{9,15}$/)
  @MaxLength(32)
  contactPhone?: string;

  @ApiPropertyOptional({ example: 'REG-2026-001' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  registrationNumber?: string;
}

export class UpdateGroupDto {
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
  @MaxLength(100)
  category?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  country?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  contactEmail?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{9,15}$/)
  @MaxLength(32)
  contactPhone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  registrationNumber?: string | null;
}

export class CreateInvitationDto {
  @ApiPropertyOptional({ example: 'member@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({ example: '+254712345678' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{9,15}$/)
  @MaxLength(32)
  phone?: string;

  @ApiProperty({ enum: GROUP_ROLE_CODES, default: 'MEMBER' })
  @IsString()
  @IsIn(GROUP_ROLE_CODES)
  roleCode!: string;
}

export class ChangeMemberRoleDto {
  @ApiProperty({ enum: GROUP_ROLE_CODES })
  @IsString()
  @IsIn(GROUP_ROLE_CODES)
  roleCode!: string;
}

export class UpdateMemberPositionDto {
  @ApiPropertyOptional({ enum: OfficialPosition, nullable: true })
  @IsOptional()
  @IsEnum(OfficialPosition)
  officialPosition?: OfficialPosition | null;
}

export class TransferOwnershipDto {
  @ApiProperty({ description: 'Target active member userId to receive OWNER role' })
  @IsUUID()
  targetUserId!: string;

  @ApiPropertyOptional({
    enum: ['CHAIRPERSON', 'TREASURER', 'SECRETARY', 'AUDITOR', 'MEMBER'],
    default: 'CHAIRPERSON',
  })
  @IsOptional()
  @IsString()
  @IsIn(['CHAIRPERSON', 'TREASURER', 'SECRETARY', 'AUDITOR', 'MEMBER'])
  newRoleForPreviousOwner?: string;
}

export class JoinByCodeDto {
  @ApiProperty({ example: 'PP-AB12-CD34' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  inviteCode!: string;

  @ApiPropertyOptional({ example: 'Hello, I would like to join this group.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}

export class ReviewMembershipRequestDto {
  @ApiPropertyOptional({ enum: GROUP_ROLE_CODES, default: 'MEMBER' })
  @IsOptional()
  @IsString()
  @IsIn(GROUP_ROLE_CODES)
  roleCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reviewNote?: string;
}
