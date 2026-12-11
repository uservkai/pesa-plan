import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class RequestAccountDeletionDto {
  @ApiProperty({ description: 'Current account password for verification' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty({
    description: 'Explicit confirmation phrase (must be DELETE MY ACCOUNT)',
    example: 'DELETE MY ACCOUNT',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  confirmationText!: string;
}

export class CancelAccountDeletionDto {
  @ApiProperty({ example: 'amina@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ description: 'Account password to authorize cancellation' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}
