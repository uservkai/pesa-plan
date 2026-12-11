import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthenticatedUser, CurrentUser, Public } from '../auth/auth.decorators';
import {
  CancelAccountDeletionDto,
  RequestAccountDeletionDto,
} from './dto/account-deletion.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

const REFRESH_COOKIE_NAME = 'pesa_refresh_token';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user profile' })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getProfile(user.id);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update authenticated user profile' })
  async updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, dto);
  }

  @Get('me/groups')
  @ApiOperation({ summary: 'List groups the authenticated user actively belongs to' })
  async getMyGroups(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getUserGroups(user.id);
  }

  @Get('me/invitations')
  @ApiOperation({ summary: 'List pending group invitations for the authenticated user' })
  async getMyInvitations(@CurrentUser() user: AuthenticatedUser) {
    return this.usersService.getPendingInvitations(user.id);
  }

  @Post('me/deletion-request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Request account deletion with 90-day grace period and immediate session revocation',
  })
  async requestDeletion(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestAccountDeletionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.usersService.requestAccountDeletion(user.id, dto, this.extractMeta(req));
    const isProd = this.configService.get<string>('nodeEnv') === 'production';
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      path: '/api/v1/auth',
    });
    return result;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('me/deletion-cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a pending account deletion request during the 90-day grace period',
  })
  async cancelDeletion(@Body() dto: CancelAccountDeletionDto, @Req() req: Request) {
    return this.usersService.cancelAccountDeletion(dto, this.extractMeta(req));
  }

  private extractMeta(req: Request) {
    const forwarded = req.headers['x-forwarded-for'];
    const ipAddress = Array.isArray(forwarded)
      ? forwarded[0]
      : (forwarded?.split(',')[0]?.trim() ?? req.ip);
    return {
      ipAddress,
      userAgent: req.headers['user-agent'],
    };
  }
}
