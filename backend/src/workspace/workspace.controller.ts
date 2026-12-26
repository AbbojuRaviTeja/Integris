import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RateLimit } from "../security/rate-limit.guard";
import {
  AcceptInvitationDto,
  DeleteOrganizationDto,
  TransferOwnershipDto,
  CreateInvitationDto,
  UpdateMemberRoleDto,
  UpdateOrganizationDto,
  UpdateProfileDto,
} from "./workspace.dto";
import { WorkspaceService } from "./workspace.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("workspace")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  @Get("organization")
  @ApiOperation({ summary: "Read the current organization settings" })
  getOrganization(@Req() request: AuthenticatedRequest) {
    return this.workspaceService.getOrganization(request.auth);
  }

  @Patch("organization")
  @ApiOperation({ summary: "Update organization name and slug" })
  updateOrganization(@Req() request: AuthenticatedRequest, @Body() body: UpdateOrganizationDto) {
    return this.workspaceService.updateOrganization(request.auth, body);
  }

  @Delete("organization")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit("sensitive")
  @ApiOperation({
    summary: "Permanently delete this workspace and everything in it (owner only)",
  })
  deleteOrganization(@Req() request: AuthenticatedRequest, @Body() body: DeleteOrganizationDto) {
    return this.workspaceService.deleteOrganization(request.auth, body);
  }

  @Post("organization/transfer-ownership")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit("sensitive")
  @ApiOperation({ summary: "Make another member the owner; you become an admin (owner only)" })
  transferOwnership(@Req() request: AuthenticatedRequest, @Body() body: TransferOwnershipDto) {
    return this.workspaceService.transferOwnership(request.auth, body);
  }

  @Get("profile")
  @ApiOperation({ summary: "Read the current user's profile" })
  getProfile(@Req() request: AuthenticatedRequest) {
    return this.workspaceService.getProfile(request.auth);
  }

  @Patch("profile")
  @ApiOperation({ summary: "Update the current user's profile" })
  updateProfile(@Req() request: AuthenticatedRequest, @Body() body: UpdateProfileDto) {
    return this.workspaceService.updateProfile(request.auth, body);
  }

  @Get("organization/members")
  @ApiOperation({ summary: "List organization members" })
  listMembers(@Req() request: AuthenticatedRequest) {
    return this.workspaceService.listMembers(request.auth);
  }

  @Patch("organization/members/:userId")
  @ApiOperation({ summary: "Change a member's organization role" })
  updateMemberRole(
    @Req() request: AuthenticatedRequest,
    @Param("userId") userId: string,
    @Body() body: UpdateMemberRoleDto,
  ) {
    return this.workspaceService.updateMemberRole(request.auth, userId, body);
  }

  @Delete("organization/members/:userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a member from the organization" })
  async removeMember(
    @Req() request: AuthenticatedRequest,
    @Param("userId") userId: string,
  ): Promise<void> {
    await this.workspaceService.removeMember(request.auth, userId);
  }

  @Get("organization/invitations")
  @ApiOperation({ summary: "List organization invitations" })
  listInvitations(@Req() request: AuthenticatedRequest) {
    return this.workspaceService.listInvitations(request.auth);
  }

  @Post("organization/invitations")
  @ApiOperation({ summary: "Create a one-time organization invitation link" })
  createInvitation(@Req() request: AuthenticatedRequest, @Body() body: CreateInvitationDto) {
    return this.workspaceService.createInvitation(request.auth, body);
  }

  @Post("organization/invitations/accept")
  @ApiOperation({ summary: "Accept an invitation for the authenticated user's email" })
  acceptInvitation(@Req() request: AuthenticatedRequest, @Body() body: AcceptInvitationDto) {
    return this.workspaceService.acceptInvitation(request.auth, body);
  }

  @Delete("organization/invitations/:invitationId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Revoke a pending invitation" })
  async revokeInvitation(
    @Req() request: AuthenticatedRequest,
    @Param("invitationId") invitationId: string,
  ): Promise<void> {
    await this.workspaceService.revokeInvitation(request.auth, invitationId);
  }
}
