import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';

export interface SanitizedUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  status: UserStatus;
  timezone: string;
  lastLoginAt: Date | null;
  createdAt: Date;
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

const BCRYPT_COST = 12;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) { }

  async register(dto: RegisterDto, meta: RequestMeta): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();
    const phone = dto.phone?.trim() || null;

    const existingEmail = await this.prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      throw new ConflictException('An account with this email address already exists.');
    }

    if (phone) {
      const existingPhone = await this.prisma.user.findUnique({ where: { phone } });
      if (existingPhone) {
        throw new ConflictException('An account with this phone number already exists.');
      }
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    const rawRefreshToken = this.generateOpaqueToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const refreshExpiresAt = this.computeRefreshExpiry();

    // Create the user and session atomically using a nested Prisma create.
    const createdUser = await this.prisma.user.create({
      data: {
        email,
        phone,
        fullName: dto.fullName.trim(),
        passwordHash,
        timezone:
          dto.timezone?.trim() ||
          this.configService.get<string>('timezone', 'Africa/Nairobi'),
        lastLoginAt: new Date(),
        sessions: {
          create: {
            refreshTokenHash,
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent?.slice(0, 512) ?? null,
            expiresAt: refreshExpiresAt,
          },
        },
      },
      include: {
        sessions: true,
      },
    });

    const session = createdUser.sessions[0];

    if (!session) {
      throw new Error('Registration session was not created.');
    }

    const user = createdUser;

    // Audit after successful user and session creation.
    await this.auditService.log({
      actorUserId: user.id,
      action: 'USER_REGISTERED',
      resourceType: 'User',
      resourceId: user.id,
      newValues: { email: user.email, fullName: user.fullName },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const accessToken = await this.signAccessToken(user.id, user.email, session.id);

    return {
      user: this.sanitizeUser(user),
      accessToken,
      refreshToken: rawRefreshToken,
      refreshExpiresAt,
      sessionId: session.id,
    };
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt !== null || user.status === UserStatus.DELETED) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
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

    if (user.status === UserStatus.PENDING_DELETION) {
      throw new UnauthorizedException(
        'Your account is scheduled for deletion. Cancel the deletion request to sign in again.',
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User account is suspended or inactive.');
    }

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
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.deletedAt === null && user.status === UserStatus.ACTIVE) {
      const rawToken = this.generateOpaqueToken();
      const tokenHash = this.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await this.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash,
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
    }

    return {
      message: 'If an active account matches that email, password reset instructions have been issued.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const tokenHash = this.hashToken(dto.token);
    const resetRecord = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!resetRecord || resetRecord.usedAt !== null || resetRecord.expiresAt <= new Date()) {
      throw new BadRequestException('Invalid or expired password reset token.');
    }

    const newHash = await bcrypt.hash(dto.newPassword, BCRYPT_COST);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash: newHash },
      });

      await tx.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: new Date() },
      });

      await tx.userSession.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorUserId: resetRecord.userId,
          action: 'PASSWORD_RESET_COMPLETED',
          resourceType: 'User',
          resourceId: resetRecord.userId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });

    return {
      message: 'Password has been reset successfully. Please log in with your new password.',
    };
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
      timezone: user.timezone,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    };
  }
}