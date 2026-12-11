import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html: string;
  metadata?: Record<string, unknown>;
}

export interface SentEmailRecord {
  to: string;
  from: string;
  subject: string;
  text: string;
  html: string;
  metadata?: Record<string, unknown>;
  mode: 'smtp' | 'mock';
  delivered: boolean;
  messageId: string;
  sentAt: Date;
}

export interface SendMailResult {
  delivered: boolean;
  mode: 'smtp' | 'mock';
  messageId: string;
}

export interface SmtpDiagnosticResult {
  configured: boolean;
  ok: boolean;
  mode: 'smtp' | 'mock';
  message: string;
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private readonly sentEmails: SentEmailRecord[] = [];
  private transporter: Transporter | null = null;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit(): Promise<void> {
    const nodeEnv = this.configService.get<string>('nodeEnv', 'development');
    if (nodeEnv === 'test') {
      return;
    }

    if (!this.isSmtpConfigured()) {
      this.logger.warn(
        'SMTP_HOST is not configured. Running in non-sending MOCK mailer mode — real emails will NOT be delivered. Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and SMTP_FROM to enable real email delivery.',
      );
      return;
    }

    await this.verifySmtpConnection();
  }

  async verifySmtpConnection(): Promise<SmtpDiagnosticResult> {
    const host = this.configService.get<string>('smtp.host', '').trim();
    const port = this.configService.get<number>('smtp.port', 587);
    const secure = this.configService.get<boolean>('smtp.secure', false);
    const from = this.configService.get<string>('smtp.from', 'no-reply@pesa-plan.local');

    if (!host) {
      return {
        configured: false,
        ok: false,
        mode: 'mock',
        message: 'SMTP_HOST is not configured; mock mailer is active and real emails are not delivered.',
      };
    }

    try {
      const transporter = this.getOrCreateTransporter();
      await transporter.verify();
      this.logger.log(
        `SMTP transporter verified (${host}:${port}, secure=${secure}, from=${from}).`,
      );
      return {
        configured: true,
        ok: true,
        mode: 'smtp',
        message: 'SMTP transporter connection verified.',
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown SMTP verification error';
      this.logger.error(`SMTP transporter verification failed (${host}:${port}): ${reason}`);
      return {
        configured: true,
        ok: false,
        mode: 'smtp',
        message: `SMTP transporter verification failed: ${reason}`,
      };
    }
  }

  isSmtpConfigured(): boolean {
    const nodeEnv = this.configService.get<string>('nodeEnv', 'development');
    const host = this.configService.get<string>('smtp.host', '').trim();
    return nodeEnv !== 'test' && host.length > 0;
  }

  getMode(): 'smtp' | 'mock' {
    return this.isSmtpConfigured() ? 'smtp' : 'mock';
  }

  getSentEmails(): readonly SentEmailRecord[] {
    return this.sentEmails;
  }

  clearSentEmails(): void {
    this.sentEmails.length = 0;
  }

  async sendMail(options: SendMailOptions): Promise<SendMailResult> {
    const from = this.configService.get<string>('smtp.from', 'no-reply@pesa-plan.local');

    if (this.isSmtpConfigured()) {
      const transporter = this.getOrCreateTransporter();
      try {
        const info = await transporter.sendMail({
          from,
          to: options.to,
          subject: options.subject,
          text: options.text,
          html: options.html,
        });

        const messageId = info.messageId || `smtp-${Date.now()}`;
        this.logger.log(`SMTP email sent to ${options.to} (messageId=${messageId})`);
        return {
          delivered: true,
          mode: 'smtp',
          messageId,
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown SMTP error';
        this.logger.error(`Failed to send SMTP email to ${options.to}: ${reason}`);
        throw error;
      }
    }

    const messageId = `mock-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const record: SentEmailRecord = {
      to: options.to,
      from,
      subject: options.subject,
      text: options.text,
      html: options.html,
      metadata: options.metadata,
      mode: 'mock',
      delivered: false,
      messageId,
      sentAt: new Date(),
    };
    this.sentEmails.push(record);
    if (this.sentEmails.length > 200) {
      this.sentEmails.shift();
    }

    this.logger.warn(
      `[MOCK MAILER - NOT DELIVERED] SMTP_HOST is not configured. Captured email to=${options.to} subject="${options.subject}" (messageId=${messageId}).`,
    );

    return {
      delivered: false,
      mode: 'mock',
      messageId,
    };
  }

  async sendEmailVerificationOtp(params: {
    to: string;
    fullName: string;
    otp: string;
    expiresInMinutes: number;
    purpose: 'REGISTRATION' | 'EMAIL_CHANGE';
  }): Promise<SendMailResult> {
    const isEmailChange = params.purpose === 'EMAIL_CHANGE';
    const subject = isEmailChange
      ? 'Pesa-plan: Confirm your new email address'
      : 'Pesa-plan: Verify your email address';

    const actionDescription = isEmailChange
      ? 'confirm your new email address'
      : 'verify your email address and activate your Pesa-plan account';

    const text = [
      `Hello ${params.fullName},`,
      '',
      `Use the one-time verification code below to ${actionDescription}:`,
      '',
      `Verification code: ${params.otp}`,
      '',
      `This code expires in ${params.expiresInMinutes} minutes and can only be used once.`,
      'If you did not request this, you can safely ignore this email.',
      '',
      '— Pesa-plan Security',
    ].join('\n');

    const html = [
      `<p>Hello ${this.escapeHtml(params.fullName)},</p>`,
      `<p>Use the one-time verification code below to ${actionDescription}:</p>`,
      `<p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${this.escapeHtml(params.otp)}</p>`,
      `<p>This code expires in ${params.expiresInMinutes} minutes and can only be used once.</p>`,
      '<p>If you did not request this, you can safely ignore this email.</p>',
      '<p>— Pesa-plan Security</p>',
    ].join('\n');

    return this.sendMail({
      to: params.to,
      subject,
      text,
      html,
      metadata: {
        purpose: params.purpose,
        otp: params.otp,
        expiresInMinutes: params.expiresInMinutes,
      },
    });
  }

  async sendPasswordResetOtp(params: {
    to: string;
    fullName: string;
    otp: string;
    expiresInMinutes: number;
  }): Promise<SendMailResult> {
    const subject = 'Pesa-plan: Password reset code';

    const text = [
      `Hello ${params.fullName},`,
      '',
      'Use the one-time verification code below to reset your Pesa-plan password:',
      '',
      `Password reset code: ${params.otp}`,
      '',
      `This code expires in ${params.expiresInMinutes} minutes and can only be used once.`,
      'If you did not request a password reset, you can safely ignore this email.',
      '',
      '— Pesa-plan Security',
    ].join('\n');

    const html = [
      `<p>Hello ${this.escapeHtml(params.fullName)},</p>`,
      '<p>Use the one-time verification code below to reset your Pesa-plan password:</p>',
      `<p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${this.escapeHtml(params.otp)}</p>`,
      `<p>This code expires in ${params.expiresInMinutes} minutes and can only be used once.</p>`,
      '<p>If you did not request a password reset, you can safely ignore this email.</p>',
      '<p>— Pesa-plan Security</p>',
    ].join('\n');

    return this.sendMail({
      to: params.to,
      subject,
      text,
      html,
      metadata: {
        purpose: 'PASSWORD_RESET',
        otp: params.otp,
        expiresInMinutes: params.expiresInMinutes,
      },
    });
  }

  private getOrCreateTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    const host = this.configService.get<string>('smtp.host', '');
    const port = this.configService.get<number>('smtp.port', 587);
    const secure = this.configService.get<boolean>('smtp.secure', false);
    const user = this.configService.get<string>('smtp.user', '');
    const pass = this.configService.get<string>('smtp.pass', '');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass } : undefined,
    });

    return this.transporter;
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
