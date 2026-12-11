import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EmailVerificationPurpose, User, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ChangePasswordDto,
  ConfirmEmailChangeDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  RequestEmailChangeDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';

export interface SanitizedUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  status: UserStatus;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  timezone: string;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface RegisterResult {
  requiresEmailVerification: true;
  email: string;
  message: string;
}

export interface AuthSessionResult {
  user: SanitizedUser;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  sessionId: string;
}

interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Future-ready MFA evaluation result.
 * Authenticator-app (TOTP) MFA is deferred to a future release and is NOT enabled here.
 */
interface MfaEvaluationResult {
  required: boolean;
}

const BCRYPT_COST = 12;

@Injectable()
export class AuthService {
  private readonly resendCooldowns = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async register(dto: RegisterDto, meta: RequestMeta): Promise<RegisterResult> {
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone?.trim() || null;

    const existingEmail = await this.prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      // Avoid email enumeration: return the same generic response as a fresh registration.
      if (
        existingEmail.deletedAt === null &&
        existingEmail.status === UserStatus.ACTIVE &&
        !existingEmail.emailVerifiedAt
      ) {
        const cooldownKey = `REGISTRATION:${email}`;
        if (!this.isOnResendCooldown(cooldownKey)) {
          this.markResendCooldown(cooldownKey);
          await this.issueAndSendVerificationOtp({
            userId: existingEmail.id,
            fullName: existingEmail.fullName,
            targetEmail: email,
            purpose: EmailVerificationPurpose.REGISTRATION,
            meta,
            auditAction: 'EMAIL_VERIFICATION_RESENT',
          });
        }
      }

      return {
        requiresEmailVerification: true,
        email,
        message:
          'Registration received. Please check your email for a 6-digit verification code to activate your account.',
      };
    }

    if (phone) {
      const existingPhone = await this.prisma.user.findUnique({ where: { phone } });
      if (existingPhone) {
        throw new ConflictException('An account with this phone number already exists.');
      }
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);

    // Do NOT create a session or issue tokens until email ownership is verified.
    const user = await this.prisma.user.create({
      data: {
        email,
        phone,
        fullName: dto.fullName.trim(),
        passwordHash,
        emailVerifiedAt: null,
        timezone:
          dto.timezone?.trim() ||
          this.configService.get<string>('timezone', 'Africa/Nairobi'),
      },
    });

    await this.auditService.log({
      actorUserId: user.id,
      action: 'USER_REGISTERED',
      resourceType: 'User',
      resourceId: user.id,
      newValues: { email: user.email, fullName: user.fullName },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    this.markResendCooldown(`REGISTRATION:${email}`);
    await this.issueAndSendVerificationOtp({
      userId: user.id,
      fullName: user.fullName,
      targetEmail: email,
      purpose: EmailVerificationPurpose.REGISTRATION,
      meta,
      auditAction: 'EMAIL_VERIFICATION_SENT',
    });

    return {
      requiresEmailVerification: true,
      email,
      message:
        'Registration received. Please check your email for a 6-digit verification code to activate your account.',
    };
  }

  async verifyEmail(
    dto: VerifyEmailDto,
    meta: RequestMeta,
  ): Promise<{ verified: true; message: string }> {
    const email = dto.email.trim().toLowerCase();
    const code = dto.code.trim();

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt !== null || user.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Invalid verification code. Please request a new code.');
    }

    const tokenRecord = await this.prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        targetEmail: email,
        purpose: EmailVerificationPurpose.REGISTRATION,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!tokenRecord) {
      if (user.emailVerifiedAt !== null) {
        throw new BadRequestException('This email address is already verified. Please sign in.');
      }
      throw new BadRequestException('Invalid verification code. Please request a new code.');
    }

    if (tokenRecord.usedAt !== null) {
      throw new BadRequestException(
        'This verification code has already been used. Please request a new code.',
      );
    }

    if (tokenRecord.invalidatedAt !== null) {
      throw new BadRequestException(
        'This verification code is no longer valid. Please request a new code.',
      );
    }

    if (tokenRecord.expiresAt <= new Date()) {
      throw new BadRequestException('This verification code has expired. Please request a new code.');
    }

    if (tokenRecord.attempts >= tokenRecord.maxAttempts) {
      throw new BadRequestException(
        'Too many failed verification attempts. Please request a new code.',
      );
    }

    const candidateHash = this.hashVerificationOtp(
      EmailVerificationPurpose.REGISTRATION,
      email,
      code,
    );

    if (!this.timingSafeEqualHex(candidateHash, tokenRecord.tokenHash)) {
      const nextAttempts = tokenRecord.attempts + 1;
      await this.prisma.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= tokenRecord.maxAttempts ? { invalidatedAt: new Date() } : {}),
        },
      });
      await this.auditService.log({
        actorUserId: user.id,
        action: 'EMAIL_VERIFICATION_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new BadRequestException('Invalid verification code.');
    }

    const verifiedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: verifiedAt },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: user.emailVerifiedAt ?? verifiedAt },
      });

      await this.notificationsService.create(
        {
          userId: user.id,
          type: 'EMAIL_VERIFIED',
          title: 'Email Verified',
          message: 'Your email address has been verified. You can now sign in and access Pesa-plan.',
        },
        tx,
      );

      await this.auditService.log(
        {
          actorUserId: user.id,
          action: 'EMAIL_VERIFIED',
          resourceType: 'User',
          resourceId: user.id,
          newValues: { email },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    return {
      verified: true,
      message: 'Email verified successfully. You can now sign in.',
    };
  }

  async resendVerification(
    dto: ResendVerificationDto,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const cooldownKey = `REGISTRATION:${email}`;

    // Enforce cooldown before user lookup to prevent email enumeration.
    if (this.isOnResendCooldown(cooldownKey)) {
      throw new HttpException(
        'Please wait before requesting another verification code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.markResendCooldown(cooldownKey);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && user.deletedAt === null && user.status === UserStatus.ACTIVE && !user.emailVerifiedAt) {
      await this.issueAndSendVerificationOtp({
        userId: user.id,
        fullName: user.fullName,
        targetEmail: email,
        purpose: EmailVerificationPurpose.REGISTRATION,
        meta,
        auditAction: 'EMAIL_VERIFICATION_RESENT',
      });
    }

    return {
      message: 'If an unverified account matches that email, a verification code has been sent.',
    };
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();

    // Stage 1: Primary credential verification
    const user = await this.verifyCredentials(email, dto.password, meta);

    // Stage 2: Mandatory email ownership verification gate
    await this.assertEmailVerifiedForAuth(user, meta);

    // Stage 3: Future-ready MFA evaluation hook (TOTP MFA deferred to future release)
    const mfaEvaluation = this.evaluateMfaRequirement(user);
    if (mfaEvaluation.required) {
      throw new ForbiddenException('Additional authentication factor required.');
    }

    // Stage 4: Session & token issuance
    return this.issueSessionForUser(user, meta);
  }

  async refresh(rawToken: string | undefined, meta: RequestMeta): Promise<AuthSessionResult> {
    if (!rawToken) {
      throw new UnauthorizedException('Refresh token is missing.');
    }

    const tokenHash = this.hashToken(rawToken);
    const existingSession = await this.prisma.userSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!existingSession) {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    if (existingSession.revokedAt !== null) {
      await this.prisma.$transaction(async (tx) => {
        await tx.userSession.updateMany({
          where: { userId: existingSession.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await this.auditService.log(
          {
            actorUserId: existingSession.userId,
            action: 'SECURITY_REFRESH_TOKEN_REUSE',
            resourceType: 'UserSession',
            resourceId: existingSession.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      });
      throw new UnauthorizedException('Refresh token reuse detected. All sessions revoked.');
    }

    if (existingSession.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token has expired.');
    }

    if (existingSession.user.deletedAt !== null || existingSession.user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User account is not active.');
    }

    if (
      !existingSession.user.emailVerifiedAt &&
      !this.isDevDemoBypassAllowed(existingSession.user.email)
    ) {
      await this.prisma.userSession.update({
        where: { id: existingSession.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Email verification is required.');
    }

    const nextRawRefreshToken = this.generateOpaqueToken();
    const nextRefreshTokenHash = this.hashToken(nextRawRefreshToken);
    const nextExpiresAt = this.computeRefreshExpiry();

    const nextSession = await this.prisma.$transaction(async (tx) => {
      await tx.userSession.update({
        where: { id: existingSession.id },
        data: { revokedAt: new Date() },
      });

      return tx.userSession.create({
        data: {
          userId: existingSession.userId,
          refreshTokenHash: nextRefreshTokenHash,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          expiresAt: nextExpiresAt,
        },
      });
    });

    const accessToken = await this.signAccessToken(
      existingSession.user.id,
      existingSession.user.email,
      nextSession.id,
    );

    return {
      user: this.sanitizeUser(existingSession.user),
      accessToken,
      refreshToken: nextRawRefreshToken,
      refreshExpiresAt: nextExpiresAt,
      sessionId: nextSession.id,
    };
  }

  async logout(
    sessionId: string | undefined,
    rawRefreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    if (sessionId) {
      const session = await this.prisma.userSession.findUnique({ where: { id: sessionId } });
      if (session && session.revokedAt === null) {
        await this.prisma.userSession.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });
        await this.auditService.log({
          actorUserId: session.userId,
          action: 'USER_LOGOUT',
          resourceType: 'UserSession',
          resourceId: session.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
      return;
    }

    if (rawRefreshToken) {
      const tokenHash = this.hashToken(rawRefreshToken);
      const session = await this.prisma.userSession.findUnique({
        where: { refreshTokenHash: tokenHash },
      });
      if (session && session.revokedAt === null) {
        await this.prisma.userSession.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });
        await this.auditService.log({
          actorUserId: session.userId,
          action: 'USER_LOGOUT',
          resourceType: 'UserSession',
          resourceId: session.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
    }
  }

  async logoutAll(userId: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log(
        {
          actorUserId: userId,
          action: 'USER_LOGOUT_ALL',
          resourceType: 'User',
          resourceId: userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return sessions.map((session) => ({
      ...session,
      isCurrent: session.id === currentSessionId,
    }));
  }

  async revokeSession(userId: string, targetSessionId: string, meta: RequestMeta): Promise<void> {
    const session = await this.prisma.userSession.findFirst({
      where: { id: targetSessionId, userId },
    });

    if (!session) {
      throw new BadRequestException('Session not found.');
    }

    if (session.revokedAt === null) {
      await this.prisma.userSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorUserId: userId,
        action: 'SESSION_REVOKED',
        resourceType: 'UserSession',
        resourceId: session.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
  }

  async getMe(userId: string): Promise<SanitizedUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException('User not found.');
    }
    return this.sanitizeUser(user);
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ): Promise<void> {
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('New password must be different from current password.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException('User not found.');
    }

    const matches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    const newHash = await bcrypt.hash(dto.newPassword, BCRYPT_COST);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      });

      await tx.userSession.updateMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          action: 'USER_PASSWORD_CHANGED',
          resourceType: 'User',
          resourceId: userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const cooldownKey = `PASSWORD_RESET:${email}`;

    // Enforce cooldown before user lookup to prevent email enumeration.
    if (this.isOnResendCooldown(cooldownKey)) {
      throw new HttpException(
        'Please wait before requesting another password reset code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.markResendCooldown(cooldownKey);

    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.deletedAt === null && user.status === UserStatus.ACTIVE) {
      const ttlMinutes = this.configService.get<number>('emailVerification.otpTtlMinutes', 15);
      const maxAttempts = this.configService.get<number>('emailVerification.maxAttempts', 5);
      const rawOtp = this.generateNumericOtp();
      const tokenHash = this.hashVerificationOtp(
        EmailVerificationPurpose.PASSWORD_RESET,
        email,
        rawOtp,
      );
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
      const now = new Date();

      await this.prisma.$transaction(async (tx) => {
        await tx.emailVerificationToken.updateMany({
          where: {
            userId: user.id,
            purpose: EmailVerificationPurpose.PASSWORD_RESET,
            usedAt: null,
            invalidatedAt: null,
          },
          data: { invalidatedAt: now },
        });

        await tx.emailVerificationToken.create({
          data: {
            userId: user.id,
            purpose: EmailVerificationPurpose.PASSWORD_RESET,
            targetEmail: email,
            tokenHash,
            maxAttempts,
            expiresAt,
          },
        });

        await this.auditService.log(
          {
            actorUserId: user.id,
            action: 'PASSWORD_RESET_REQUESTED',
            resourceType: 'User',
            resourceId: user.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
          },
          tx,
        );
      });

      await this.mailService.sendPasswordResetOtp({
        to: email,
        fullName: user.fullName,
        otp: rawOtp,
        expiresInMinutes: ttlMinutes,
      });
    }

    return {
      message: 'If an active account matches that email, a 6-digit password reset code has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const code = dto.code.trim();

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt !== null || user.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Invalid or expired password reset code.');
    }

    const tokenRecord = await this.prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        targetEmail: email,
        purpose: EmailVerificationPurpose.PASSWORD_RESET,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!tokenRecord) {
      throw new BadRequestException('Invalid or expired password reset code.');
    }
    if (tokenRecord.usedAt !== null) {
      throw new BadRequestException('This password reset code has already been used.');
    }
    if (tokenRecord.invalidatedAt !== null) {
      throw new BadRequestException('This password reset code is no longer valid.');
    }
    if (tokenRecord.expiresAt <= new Date()) {
      throw new BadRequestException('This password reset code has expired. Please request a new one.');
    }
    if (tokenRecord.attempts >= tokenRecord.maxAttempts) {
      throw new BadRequestException('Too many failed reset attempts. Please request a new code.');
    }

    const candidateHash = this.hashVerificationOtp(
      EmailVerificationPurpose.PASSWORD_RESET,
      email,
      code,
    );

    if (!this.timingSafeEqualHex(candidateHash, tokenRecord.tokenHash)) {
      const nextAttempts = tokenRecord.attempts + 1;
      await this.prisma.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= tokenRecord.maxAttempts ? { invalidatedAt: new Date() } : {}),
        },
      });
      await this.auditService.log({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new BadRequestException('Invalid password reset code.');
    }

    const newHash = await bcrypt.hash(dto.newPassword, BCRYPT_COST);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash },
      });

      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: now },
      });

      await tx.emailVerificationToken.updateMany({
        where: {
          userId: user.id,
          purpose: EmailVerificationPurpose.PASSWORD_RESET,
          id: { not: tokenRecord.id },
          usedAt: null,
          invalidatedAt: null,
        },
        data: { invalidatedAt: now },
      });

      await tx.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await this.notificationsService.create(
        {
          userId: user.id,
          type: 'PASSWORD_RESET_COMPLETED',
          title: 'Password Reset',
          message: 'Your password was reset. All previous sessions have been signed out.',
        },
        tx,
      );

      await this.auditService.log(
        {
          actorUserId: user.id,
          action: 'PASSWORD_RESET_COMPLETED',
          resourceType: 'User',
          resourceId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    return {
      message: 'Password has been reset successfully. Please sign in with your new password.',
    };
  }

  async requestEmailChange(
    userId: string,
    dto: RequestEmailChangeDto,
    meta: RequestMeta,
  ): Promise<{ pendingEmail: string; message: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User not found.');
    }

    if (!user.emailVerifiedAt && !this.isDevDemoBypassAllowed(user.email)) {
      throw new ForbiddenException('Please verify your current email address first.');
    }

    const passwordMatches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    const newEmail = dto.newEmail.trim().toLowerCase();
    if (newEmail === user.email) {
      throw new BadRequestException('New email address must be different from your current email.');
    }

    const existingOwner = await this.prisma.user.findUnique({ where: { email: newEmail } });
    if (existingOwner && existingOwner.id !== userId) {
      throw new ConflictException('This email address is already associated with another account.');
    }

    const cooldownKey = `EMAIL_CHANGE:${userId}`;
    if (this.isOnResendCooldown(cooldownKey)) {
      throw new HttpException(
        'Please wait before requesting another email change verification code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.markResendCooldown(cooldownKey);

    await this.issueAndSendVerificationOtp({
      userId: user.id,
      fullName: user.fullName,
      targetEmail: newEmail,
      purpose: EmailVerificationPurpose.EMAIL_CHANGE,
      meta,
      auditAction: 'EMAIL_CHANGE_REQUESTED',
    });

    return {
      pendingEmail: newEmail,
      message: 'A 6-digit verification code has been sent to your new email address.',
    };
  }

  async confirmEmailChange(
    userId: string,
    currentSessionId: string,
    dto: ConfirmEmailChangeDto,
    meta: RequestMeta,
  ): Promise<{ user: SanitizedUser; message: string }> {
    const newEmail = dto.newEmail.trim().toLowerCase();
    const code = dto.code.trim();

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User not found.');
    }

    const tokenRecord = await this.prisma.emailVerificationToken.findFirst({
      where: {
        userId,
        targetEmail: newEmail,
        purpose: EmailVerificationPurpose.EMAIL_CHANGE,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!tokenRecord) {
      throw new BadRequestException('Invalid email change verification code.');
    }
    if (tokenRecord.usedAt !== null) {
      throw new BadRequestException('This verification code has already been used.');
    }
    if (tokenRecord.invalidatedAt !== null) {
      throw new BadRequestException('This verification code is no longer valid.');
    }
    if (tokenRecord.expiresAt <= new Date()) {
      throw new BadRequestException('This verification code has expired. Please request a new one.');
    }
    if (tokenRecord.attempts >= tokenRecord.maxAttempts) {
      throw new BadRequestException('Too many failed verification attempts. Please request a new code.');
    }

    const candidateHash = this.hashVerificationOtp(
      EmailVerificationPurpose.EMAIL_CHANGE,
      newEmail,
      code,
    );

    if (!this.timingSafeEqualHex(candidateHash, tokenRecord.tokenHash)) {
      const nextAttempts = tokenRecord.attempts + 1;
      await this.prisma.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= tokenRecord.maxAttempts ? { invalidatedAt: new Date() } : {}),
        },
      });
      throw new BadRequestException('Invalid verification code.');
    }

    const existingOwner = await this.prisma.user.findUnique({ where: { email: newEmail } });
    if (existingOwner && existingOwner.id !== userId) {
      throw new ConflictException('This email address is already associated with another account.');
    }

    const now = new Date();
    const updatedUser = await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: now },
      });

      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          email: newEmail,
          emailVerifiedAt: now,
        },
      });

      await tx.userSession.updateMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await this.notificationsService.create(
        {
          userId,
          type: 'EMAIL_CHANGED',
          title: 'Email Address Updated',
          message: `Your account email address has been updated and verified as ${newEmail}.`,
        },
        tx,
      );

      await this.auditService.log(
        {
          actorUserId: userId,
          action: 'USER_EMAIL_CHANGED',
          resourceType: 'User',
          resourceId: userId,
          previousValues: { email: user.email },
          newValues: { email: newEmail },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return updated;
    });

    return {
      user: this.sanitizeUser(updatedUser),
      message: 'Email address updated and verified successfully.',
    };
  }

  isDevDemoBypassAllowed(email: string): boolean {
    const nodeEnv = this.configService.get<string>('nodeEnv', 'development');
    if (nodeEnv === 'production') {
      return false;
    }
    const allowBypass = this.configService.get<boolean>('auth.allowDevDemoBypass', false);
    if (!allowBypass) {
      return false;
    }
    const demoEmails = this.configService.get<string[]>('auth.devDemoEmails', []);
    return demoEmails.includes(email.trim().toLowerCase());
  }

  private async verifyCredentials(email: string, password: string, meta: RequestMeta): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt !== null) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      await this.auditService.log({
        actorUserId: user.id,
        action: 'USER_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User account is suspended or inactive.');
    }

    return user;
  }

  private async assertEmailVerifiedForAuth(user: User, meta: RequestMeta): Promise<void> {
    if (user.emailVerifiedAt !== null || this.isDevDemoBypassAllowed(user.email)) {
      return;
    }

    await this.auditService.log({
      actorUserId: user.id,
      action: 'USER_LOGIN_BLOCKED_UNVERIFIED',
      resourceType: 'User',
      resourceId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    throw new ForbiddenException({
      code: 'EMAIL_NOT_VERIFIED',
      requiresEmailVerification: true,
      email: user.email,
      message:
        'Please verify your email address before signing in. You can request a new verification code.',
    });
  }

  /**
   * Future-ready hook for authenticator-app MFA.
   * TOTP enrolment and MFA challenges are intentionally deferred to a future release.
   */
  private evaluateMfaRequirement(_user: User): MfaEvaluationResult {
    return { required: false };
  }

  private async issueSessionForUser(user: User, meta: RequestMeta): Promise<AuthSessionResult> {
    const rawRefreshToken = this.generateOpaqueToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const refreshExpiresAt = this.computeRefreshExpiry();

    const { updatedUser, session } = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });

      const createdSession = await tx.userSession.create({
        data: {
          userId: user.id,
          refreshTokenHash,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
          expiresAt: refreshExpiresAt,
        },
      });

      await this.auditService.log(
        {
          actorUserId: user.id,
          action: 'USER_LOGIN',
          resourceType: 'UserSession',
          resourceId: createdSession.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );

      return { updatedUser: updated, session: createdSession };
    });

    const accessToken = await this.signAccessToken(updatedUser.id, updatedUser.email, session.id);

    return {
      user: this.sanitizeUser(updatedUser),
      accessToken,
      refreshToken: rawRefreshToken,
      refreshExpiresAt,
      sessionId: session.id,
    };
  }

  private async issueAndSendVerificationOtp(params: {
    userId: string;
    fullName: string;
    targetEmail: string;
    purpose: 'REGISTRATION' | 'EMAIL_CHANGE';
    meta: RequestMeta;
    auditAction: string;
  }): Promise<void> {
    const ttlMinutes = this.configService.get<number>('emailVerification.otpTtlMinutes', 15);
    const maxAttempts = this.configService.get<number>('emailVerification.maxAttempts', 5);
    const rawOtp = this.generateNumericOtp();
    const tokenHash = this.hashVerificationOtp(params.purpose, params.targetEmail, rawOtp);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerificationToken.updateMany({
        where: {
          userId: params.userId,
          purpose: params.purpose,
          usedAt: null,
          invalidatedAt: null,
        },
        data: { invalidatedAt: now },
      });

      await tx.emailVerificationToken.create({
        data: {
          userId: params.userId,
          purpose: params.purpose,
          targetEmail: params.targetEmail,
          tokenHash,
          maxAttempts,
          expiresAt,
        },
      });

      await this.auditService.log(
        {
          actorUserId: params.userId,
          action: params.auditAction,
          resourceType: 'User',
          resourceId: params.userId,
          newValues: { targetEmail: params.targetEmail, purpose: params.purpose },
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
        },
        tx,
      );
    });

    await this.mailService.sendEmailVerificationOtp({
      to: params.targetEmail,
      fullName: params.fullName,
      otp: rawOtp,
      expiresInMinutes: ttlMinutes,
      purpose: params.purpose,
    });
  }

  private isOnResendCooldown(key: string): boolean {
    const cooldownSeconds = this.configService.get<number>(
      'emailVerification.resendCooldownSeconds',
      60,
    );
    if (cooldownSeconds <= 0) {
      return false;
    }
    const lastSentAt = this.resendCooldowns.get(key);
    if (!lastSentAt) {
      return false;
    }
    return Date.now() - lastSentAt < cooldownSeconds * 1000;
  }

  private markResendCooldown(key: string): void {
    this.resendCooldowns.set(key, Date.now());
  }

  private generateNumericOtp(): string {
    return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private hashVerificationOtp(
    purpose: EmailVerificationPurpose,
    targetEmail: string,
    rawOtp: string,
  ): string {
    return crypto
      .createHash('sha256')
      .update(`${purpose}:${targetEmail.trim().toLowerCase()}:${rawOtp}`)
      .digest('hex');
  }

  private timingSafeEqualHex(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length) {
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private async signAccessToken(userId: string, email: string, sessionId: string): Promise<string> {
    const expiresIn = this.configService.get<string>('jwt.accessExpiresIn', '15m');
    return this.jwtService.signAsync(
      { sub: userId, email, sessionId, type: 'access' },
      {
        secret: this.configService.get<string>('jwt.accessSecret'),
        expiresIn: expiresIn as `${number}${'s' | 'm' | 'h' | 'd'}` | number,
      },
    );
  }

  private generateOpaqueToken(): string {
    return crypto.randomBytes(48).toString('hex');
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  private computeRefreshExpiry(): Date {
    const raw = this.configService.get<string>('jwt.refreshExpiresIn', '7d');
    const match = /^(\d+)([smhd])$/.exec(raw.trim());
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    const ms = match ? Number(match[1]) * multipliers[match[2]] : 7 * 24 * 60 * 60 * 1000;
    return new Date(Date.now() + ms);
  }

  private sanitizeUser(user: {
    id: string;
    email: string;
    phone: string | null;
    fullName: string;
    status: UserStatus;
    emailVerifiedAt: Date | null;
    timezone: string;
    lastLoginAt: Date | null;
    createdAt: Date;
  }): SanitizedUser {
    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      timezone: user.timezone,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    };
  }
}