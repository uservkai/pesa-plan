import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  ContactSubmissionResponseDto,
  CreateContactSubmissionDto,
} from './dto/create-contact-submission.dto';

interface SubmissionMeta {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class ContactService {
  constructor(private readonly prisma: PrismaService) {}

  async createSubmission(
    dto: CreateContactSubmissionDto,
    meta: SubmissionMeta,
  ): Promise<ContactSubmissionResponseDto> {
    const created = await this.prisma.contactSubmission.create({
      data: {
        fullName: dto.fullName.trim(),
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
        ipAddress: meta.ipAddress ? meta.ipAddress.slice(0, 64) : null,
        userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
      },
      select: {
        id: true,
        status: true,
        createdAt: true,
      },
    });

    return {
      id: created.id,
      status: created.status,
      createdAt: created.createdAt,
      message:
        'Thank you for contacting Pesa-plan. Your message has been received successfully. Our team will review your enquiry and get back to you if a response is required.',
    };
  }
}
