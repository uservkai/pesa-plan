import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateContactSubmissionDto {
  @ApiProperty({ example: 'Amina Wanjiku', minLength: 2, maxLength: 120 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: 'Full name must be at least 2 characters.' })
  @MaxLength(120, { message: 'Full name must not exceed 120 characters.' })
  fullName!: string;

  @ApiProperty({ example: 'amina@example.com', maxLength: 254 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Please enter a valid email address.' })
  @MaxLength(254, { message: 'Email address must not exceed 254 characters.' })
  email!: string;

  @ApiProperty({ example: 'Group onboarding enquiry', minLength: 2, maxLength: 200 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: 'Subject must be at least 2 characters.' })
  @MaxLength(200, { message: 'Subject must not exceed 200 characters.' })
  subject!: string;

  @ApiProperty({
    example: 'We would like to learn more about setting up our chama on Pesa-plan.',
    minLength: 10,
    maxLength: 5000,
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10, { message: 'Message must be at least 10 characters.' })
  @MaxLength(5000, { message: 'Message must not exceed 5000 characters.' })
  message!: string;
}

export class ContactSubmissionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'NEW' })
  status!: string;

  @ApiProperty({ example: '2026-12-10T11:30:00.000Z' })
  createdAt!: Date;

  @ApiProperty({
    example:
      'Thank you for contacting Pesa-plan. Your message has been received successfully. Our team will review your enquiry and get back to you if a response is required.',
  })
  message!: string;
}
