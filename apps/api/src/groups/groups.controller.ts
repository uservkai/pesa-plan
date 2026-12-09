import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser } from '../auth/auth.decorators';
import { GroupPermissionGuard, GroupScopedRequest } from '../rbac/group-permission.guard';
import { RequireGroupOwner, RequirePermissions } from '../rbac/rbac.decorators';
import { RbacService } from '../rbac/rbac.service';
import {
  ChangeMemberRoleDto,
  CreateGroupDto,
  CreateInvitationDto,
  JoinByCodeDto,
  ReviewMembershipRequestDto,
  TransferOwnershipDto,
  UpdateGroupDto,
  UpdateMemberPositionDto,
} from './dto/groups.dto';
import { GroupsService } from './groups.service';

@ApiTags('Groups')
@ApiBearerAuth('access-token')
@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groupsService: GroupsService,
    private readonly rbacService: RbacService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a new group and assign creator as OWNER' })
  async createGroup(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGroupDto) {
    return this.groupsService.createGroup(user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List groups the authenticated user belongs to' })
  async listMyGroups(@CurrentUser() user: AuthenticatedUser) {
    return this.groupsService.listMyGroups(user.id);
  }

  @Post('join-requests')
  @ApiOperation({ summary: 'Submit a membership request using a group invitation code' })
  async requestJoinByCode(@CurrentUser() user: AuthenticatedUser, @Body() dto: JoinByCodeDto) {
    return this.groupsService.requestJoinByCode(user.id, dto);
  }

  @Get(':groupId')
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'Get group details for an active group member' })
  async getGroupDetails(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Req() req: GroupScopedRequest,
  ) {
    return this.groupsService.getGroupDetails(groupId, req.groupContext!);
  }

  @Patch(':groupId')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_GROUP')
  @ApiOperation({ summary: 'Update group profile and settings' })
  async updateGroup(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateGroupDto,
  ) {
    return this.groupsService.updateGroup(groupId, user.id, dto);
  }

  @Post(':groupId/archive')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_GROUP')
  @ApiOperation({ summary: 'Archive a group' })
  async archiveGroup(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.groupsService.archiveGroup(groupId, user.id);
  }

  @Post(':groupId/switch')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'Switch active group context for the authenticated user' })
  async switchGroup(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
  ) {
    return this.groupsService.switchGroup(groupId, user.id, req.groupContext!);
  }

  @Get(':groupId/roles')
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'List available group-scoped roles and permissions' })
  async listRoles() {
    return this.rbacService.listGroupRoles();
  }

  @Get(':groupId/members')
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'List active members of the group' })
  async listMembers(@Param('groupId', ParseUUIDPipe) groupId: string) {
    return this.groupsService.listMembers(groupId);
  }

  @Patch(':groupId/members/:memberId/role')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_ROLES')
  @ApiOperation({ summary: 'Change a group member role' })
  async changeMemberRole(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
    @Body() dto: ChangeMemberRoleDto,
  ) {
    return this.groupsService.changeMemberRole(groupId, memberId, user.id, req.groupContext!, dto);
  }

  @Patch(':groupId/members/:memberId/position')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_ROLES')
  @ApiOperation({ summary: 'Assign or clear a group member official position' })
  async updateMemberPosition(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
    @Body() dto: UpdateMemberPositionDto,
  ) {
    return this.groupsService.updateMemberPosition(groupId, memberId, user.id, req.groupContext!, dto);
  }

  @Post(':groupId/transfer-ownership')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @RequireGroupOwner()
  @ApiOperation({ summary: 'Transfer group ownership to another active member' })
  async transferOwnership(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.groupsService.transferOwnership(groupId, user.id, dto);
  }

  @Delete(':groupId/members/:memberId')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Remove a member from the group while preserving historical records' })
  async removeMember(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
  ) {
    return this.groupsService.removeMember(groupId, memberId, user.id, req.groupContext!);
  }

  @Post(':groupId/leave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @ApiOperation({ summary: 'Leave a group voluntarily while preserving historical records' })
  async leaveGroup(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.groupsService.leaveGroup(groupId, user.id);
  }

  @Post(':groupId/invitations')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Invite a person to join the group' })
  async createInvitation(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.groupsService.createInvitation(groupId, user.id, req.groupContext!, dto);
  }

  @Get(':groupId/invitations')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'List invitations for the group' })
  async listInvitations(@Param('groupId', ParseUUIDPipe) groupId: string) {
    return this.groupsService.listGroupInvitations(groupId);
  }

  @Delete(':groupId/invitations/:invitationId')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Revoke a pending group invitation' })
  async revokeInvitation(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.groupsService.revokeInvitation(groupId, invitationId, user.id);
  }

  @Get(':groupId/requests')
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'List pending membership requests for the group' })
  async listMembershipRequests(@Param('groupId', ParseUUIDPipe) groupId: string) {
    return this.groupsService.listMembershipRequests(groupId);
  }

  @Post(':groupId/requests/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Approve a pending membership request' })
  async approveMembershipRequest(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: GroupScopedRequest,
    @Body() dto: ReviewMembershipRequestDto,
  ) {
    return this.groupsService.approveMembershipRequest(
      groupId,
      requestId,
      user.id,
      req.groupContext!,
      dto,
    );
  }

  @Post(':groupId/requests/:requestId/reject')
  @HttpCode(HttpStatus.OK)
  @UseGuards(GroupPermissionGuard)
  @RequirePermissions('MANAGE_MEMBERS')
  @ApiOperation({ summary: 'Reject a pending membership request' })
  async rejectMembershipRequest(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReviewMembershipRequestDto,
  ) {
    return this.groupsService.rejectMembershipRequest(groupId, requestId, user.id, dto);
  }
}
