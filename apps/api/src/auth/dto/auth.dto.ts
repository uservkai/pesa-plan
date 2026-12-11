import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Amina Wanjiku' })
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;

  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiPropertyOptional({ example: '+254712345678' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{9,15}$/, {
    message: 'Phone number must contain 9 to 15 digits and may start with +.',
  })
  @MaxLength(32)
  phone?: string;

  @ApiProperty({ minLength: 8, maxLength: 128, example: 'StrongPass123!' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ example: 'Africa/Nairobi' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class LoginDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: 'StrongPass123!' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}

export class RefreshTokenDto {
  @ApiPropertyOptional({
    description: 'Optional fallback when httpOnly refresh cookie is not used (e.g. non-browser clients)',
  })
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: '123456', description: '6-digit password reset code' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Reset code must be a 6-digit number.' })
  code!: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class VerifyEmailDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: '123456', description: '6-digit one-time verification code' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Verification code must be a 6-digit number.' })
  code!: string;
}

export class ResendVerificationDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  @MaxLength(255)
  email!: string;
}

export class RequestEmailChangeDto {
  @ApiProperty({ example: 'CurrentPass123!' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({ example: 'amina.new@example.com' })
  @IsEmail()
  @MaxLength(255)
  newEmail!: string;
}

export class ConfirmEmailChangeDto {
  @ApiProperty({ example: 'amina.new@example.com' })
  @IsEmail()
  @MaxLength(255)
  newEmail!: string;

  @ApiProperty({ example: '123456', description: '6-digit one-time verification code' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Verification code must be a 6-digit number.' })
  code!: string;
}
