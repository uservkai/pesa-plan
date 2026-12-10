import { Body, Controller, Post, Req } from '@nestjs/common';
import { ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../auth/auth.decorators';
import { ContactService } from './contact.service';
import {
  ContactSubmissionResponseDto,
  CreateContactSubmissionDto,
} from './dto/create-contact-submission.dto';

@ApiTags('Contact')
@Controller('contact')
export class ContactController {
  constructor(private readonly contactService: ContactService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post()
  @ApiOperation({ summary: 'Submit a public contact enquiry' })
  @ApiCreatedResponse({ type: ContactSubmissionResponseDto })
  async submit(
    @Body() dto: CreateContactSubmissionDto,
    @Req() req: Request,
  ): Promise<ContactSubmissionResponseDto> {
    const forwardedFor = req.headers['x-forwarded-for'];
    const ipAddress = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : typeof forwardedFor === 'string'
        ? forwardedFor.split(',')[0]?.trim()
        : req.ip;

    return this.contactService.createSubmission(dto, {
      ipAddress,
      userAgent: req.headers['user-agent'],
    });
  }
}
