import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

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
}
