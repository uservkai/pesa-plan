import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { MailService } from './mail.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

describe('MailService', () => {
  const mockedCreateTransport = nodemailer.createTransport as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses mock/test mode when SMTP_HOST is not configured and does not claim real delivery', async () => {
    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          nodeEnv: 'development',
          'smtp.host': '',
          'smtp.from': 'no-reply@pesa-plan.local',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    const service = new MailService(configService);
    expect(service.getMode()).toBe('mock');

    const result = await service.sendEmailVerificationOtp({
      to: 'amina@example.com',
      fullName: 'Amina Wanjiku',
      otp: '482910',
      expiresInMinutes: 15,
      purpose: 'REGISTRATION',
    });

    expect(result.mode).toBe('mock');
    expect(result.delivered).toBe(false);
    expect(mockedCreateTransport).not.toHaveBeenCalled();

    const sent = service.getSentEmails();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('amina@example.com');
    expect(sent[0].delivered).toBe(false);
    expect(sent[0].text).toContain('482910');
    expect(sent[0].metadata).toEqual(
      expect.objectContaining({ purpose: 'REGISTRATION', otp: '482910' }),
    );
  });

  it('uses SMTP transport when SMTP_HOST is configured in non-test environment', async () => {
    const sendMailMock = jest.fn().mockResolvedValue({ messageId: '<smtp-msg-1@example.com>' });
    mockedCreateTransport.mockReturnValue({ sendMail: sendMailMock });

    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          nodeEnv: 'production',
          'smtp.host': 'smtp.example.com',
          'smtp.port': 587,
          'smtp.secure': false,
          'smtp.user': 'smtp-user',
          'smtp.pass': 'smtp-pass',
          'smtp.from': 'noreply@pesa-plan.com',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    const service = new MailService(configService);
    expect(service.getMode()).toBe('smtp');

    const result = await service.sendEmailVerificationOtp({
      to: 'amina@example.com',
      fullName: 'Amina',
      otp: '123456',
      expiresInMinutes: 15,
      purpose: 'EMAIL_CHANGE',
    });

    expect(result.mode).toBe('smtp');
    expect(result.delivered).toBe(true);
    expect(result.messageId).toBe('<smtp-msg-1@example.com>');
    expect(mockedCreateTransport).toHaveBeenCalledWith({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      auth: { user: 'smtp-user', pass: 'smtp-pass' },
    });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'noreply@pesa-plan.com',
        to: 'amina@example.com',
        subject: 'Pesa-plan: Confirm your new email address',
      }),
    );
  });

  it('runs verifySmtpConnection diagnostic for unconfigured, healthy, and failing SMTP', async () => {
    const mockConfig = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          nodeEnv: 'development',
          'smtp.host': '',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    const unconfiguredService = new MailService(mockConfig);
    await expect(unconfiguredService.verifySmtpConnection()).resolves.toEqual(
      expect.objectContaining({ configured: false, ok: false, mode: 'mock' }),
    );

    const verifyMock = jest.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('Auth failed'));
    mockedCreateTransport.mockReturnValue({ verify: verifyMock, sendMail: jest.fn() });

    const smtpConfig = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          nodeEnv: 'production',
          'smtp.host': 'smtp.example.com',
          'smtp.port': 587,
          'smtp.secure': false,
          'smtp.user': 'user',
          'smtp.pass': 'secret-pass',
          'smtp.from': 'noreply@pesa-plan.com',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    const smtpService = new MailService(smtpConfig);
    await expect(smtpService.verifySmtpConnection()).resolves.toEqual(
      expect.objectContaining({ configured: true, ok: true, mode: 'smtp' }),
    );

    const failedDiag = await smtpService.verifySmtpConnection();
    expect(failedDiag.configured).toBe(true);
    expect(failedDiag.ok).toBe(false);
    expect(failedDiag.message).not.toContain('secret-pass');
  });

  it('sends password reset OTP email without including any password', async () => {
    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          nodeEnv: 'test',
          'smtp.host': '',
          'smtp.from': 'no-reply@pesa-plan.local',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    const service = new MailService(configService);
    const res = await service.sendPasswordResetOtp({
      to: 'amina@example.com',
      fullName: 'Amina',
      otp: '908172',
      expiresInMinutes: 15,
    });

    expect(res.mode).toBe('mock');
    expect(res.delivered).toBe(false);
    const sent = service.getSentEmails();
    expect(sent[0].subject).toBe('Pesa-plan: Password reset code');
    expect(sent[0].text).toContain('908172');
  });
});
