import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { Prisma, OrganizationRole } from "../generated/prisma/client";
import { AuthService } from "../auth/auth.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { verifyPassword } from "../auth/password";
import { UsageService } from "../billing/usage.service";
import { AuditService } from "../audit/audit.service";
import { PrismaService } from "../database/prisma.service";
import { MailService } from "../mail/mail.service";
import { organizationAdministrators, requireRoles } from "../common/authorization";
import type {
  AcceptInvitationDto,
  CreateInvitationDto,
  UpdateMemberRoleDto,
  UpdateOrganizationDto,
  UpdateProfileDto,
} from "./workspace.dto";

function isUniqueConstraint(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

@Injectable()
export class WorkspaceService {
  private readonly logger = new Logger(WorkspaceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly usage: UsageService,
  ) {}

  private record(
    auth: AuthenticatedUser,
    action: string,
    resourceType: string,
    resourceId?: string,
    details?: Record<string, string | number | boolean | null>,
  ) {
    return this.audit.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action,
      resourceType,
      resourceId,
      details,
    });
  }

  async getOrganization(auth: AuthenticatedUser) {
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { id: true, name: true, slug: true, createdAt: true },
      }),
    );
  }

  async updateOrganization(auth: AuthenticatedUser, input: UpdateOrganizationDto) {
    requireRoles(auth, organizationAdministrators);
    try {
      const updated = await this.prisma.withOrganization(auth.organizationId, (transaction) =>
        transaction.organization.update({
          where: { id: auth.organizationId },
          data: { name: input.name.trim(), slug: input.slug.trim() },
          select: { id: true, name: true, slug: true, createdAt: true },
        }),
      );
      await this.record(auth, "organization.updated", "organization", auth.organizationId);
      return updated;
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("This workspace slug is already in use.");
      }
      throw error;
    }
  }

  /**
   * Deletes the workspace with all its integrations, events, incidents, keys and history,
   * and the accounts of people who belonged to no other workspace. Only the owner may do it,
   * and must give their password and the workspace name, so a stolen session or a slip of the
   * mouse is not enough.
   */
  async deleteOrganization(
    auth: AuthenticatedUser,
    input: { password: string; confirmName: string },
  ): Promise<void> {
    requireRoles(auth, ["OWNER"]);
    const owner = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { passwordHash: true },
    });
    if (!owner || !(await verifyPassword(input.password, owner.passwordHash))) {
      throw new ForbiddenException("The password is not correct.");
    }
    const memberIds = await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const organization = await transaction.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { name: true },
      });
      if (input.confirmName.trim() !== organization.name) {
        throw new BadRequestException("The workspace name does not match.");
      }
      const members = await transaction.membership.findMany({ select: { userId: true } });
      // Everything that belongs to the workspace goes with it (foreign keys cascade).
      await transaction.organization.delete({ where: { id: auth.organizationId } });
      return members.map((member) => member.userId);
    });
    // People who belonged only to this workspace have nothing left to sign in to.
    for (const userId of memberIds) {
      await this.prisma.withUser(userId, async (transaction) => {
        const remaining = await transaction.membership.count({ where: { userId } });
        if (remaining === 0) await transaction.user.delete({ where: { id: userId } });
      });
    }
    this.logger.warn(`Workspace ${auth.organizationId} was deleted by its owner.`);
  }

  /** Hands the workspace to another member. There is always exactly one owner. */
  async transferOwnership(
    auth: AuthenticatedUser,
    input: { userId: string; password: string },
  ): Promise<void> {
    requireRoles(auth, ["OWNER"]);
    if (input.userId === auth.userId) {
      throw new BadRequestException("Choose another member.");
    }
    const owner = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { passwordHash: true },
    });
    if (!owner || !(await verifyPassword(input.password, owner.passwordHash))) {
      throw new ForbiddenException("The password is not correct.");
    }
    await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const target = await transaction.membership.findUnique({
        where: { organizationId_userId: { organizationId: auth.organizationId, userId: input.userId } },
        select: { role: true },
      });
      if (!target) throw new NotFoundException("Workspace member not found.");
      await transaction.membership.update({
        where: { organizationId_userId: { organizationId: auth.organizationId, userId: input.userId } },
        data: { role: OrganizationRole.OWNER },
      });
      await transaction.membership.update({
        where: { organizationId_userId: { organizationId: auth.organizationId, userId: auth.userId } },
        data: { role: OrganizationRole.ADMIN },
      });
    });
    await this.record(auth, "organization.ownership_transferred", "user", input.userId);
  }

  async getProfile(auth: AuthenticatedUser) {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, name: true, email: true },
    });
    if (!user) {
      throw new NotFoundException("User not found.");
    }
    return user;
  }

  async updateProfile(auth: AuthenticatedUser, input: UpdateProfileDto) {
    try {
      return await this.prisma.user.update({
        where: { id: auth.userId },
        data: { name: input.name.trim(), email: input.email.trim().toLowerCase() },
        select: { id: true, name: true, email: true },
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("This email address is already in use.");
      }
      throw error;
    }
  }

  async listMembers(auth: AuthenticatedUser) {
    return this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const members = await transaction.membership.findMany({
        where: { organizationId: auth.organizationId },
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return members.map((membership) => ({
        id: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        role: membership.role,
        status: "Active" as const,
      }));
    });
  }

  async listInvitations(auth: AuthenticatedUser) {
    requireRoles(auth, organizationAdministrators);
    return this.prisma.withOrganization(auth.organizationId, (transaction) =>
      transaction.organizationInvite.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 100,
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          createdAt: true,
          invitedBy: { select: { name: true, email: true } },
        },
      }),
    );
  }

  async createInvitation(auth: AuthenticatedUser, input: CreateInvitationDto) {
    requireRoles(auth, organizationAdministrators);
    await this.usage.assertCanAdd(auth.organizationId, "members");
    const email = input.email.trim().toLowerCase();
    const token = `invite_${randomBytes(32).toString("base64url")}`;
    const tokenHash = digest(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const created = await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const lockKey = `${auth.organizationId}:${email}`;
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const existingMember = await transaction.membership.findFirst({
        where: { organizationId: auth.organizationId, user: { email } },
        select: { id: true },
      });
      if (existingMember) {
        throw new ConflictException("This user is already a member of the workspace.");
      }
      await transaction.organizationInvite.updateMany({
        where: {
          organizationId: auth.organizationId,
          email,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { lte: new Date() },
        },
        data: { revokedAt: new Date() },
      });
      const pending = await transaction.organizationInvite.findFirst({
        where: {
          organizationId: auth.organizationId,
          email,
          acceptedAt: null,
          revokedAt: null,
        },
        select: { id: true },
      });
      if (pending) {
        throw new ConflictException("An active invitation already exists for this email.");
      }
      const invitation = await transaction.organizationInvite.create({
        data: {
          organizationId: auth.organizationId,
          email,
          role: input.role,
          tokenHash,
          expiresAt,
          invitedById: auth.userId,
        },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          createdAt: true,
        },
      });
      const organization = await transaction.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { name: true },
      });
      return { invitation, organizationName: organization.name };
    });

    // Sent after the transaction, so a slow mail server cannot hold the database open.
    const emailSent = await this.mail.sendInvitation({
      to: email,
      organizationName: created.organizationName,
      role: input.role,
      token,
      expiresAt,
    });
    await this.record(auth, "invitation.created", "invitation", created.invitation.id, {
      role: input.role,
    });
    return { ...created.invitation, token, emailSent };
  }

  async revokeInvitation(auth: AuthenticatedUser, invitationId: string): Promise<void> {
    requireRoles(auth, organizationAdministrators);
    await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const result = await transaction.organizationInvite.updateMany({
        where: {
          id: invitationId,
          organizationId: auth.organizationId,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      if (result.count === 0) {
        throw new NotFoundException("Active invitation not found.");
      }
    });
    await this.record(auth, "invitation.revoked", "invitation", invitationId);
  }

  async acceptInvitation(auth: AuthenticatedUser, input: AcceptInvitationDto) {
    const tokenHash = digest(input.token);
    const invitation = await this.prisma.withInvitationTokenHash(tokenHash, (transaction) =>
      transaction.organizationInvite.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
        },
      }),
    );
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= new Date()
    ) {
      throw new NotFoundException("This invitation is no longer valid.");
    }
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { email: true },
    });
    if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ForbiddenException("Sign in with the email address this invitation was sent to.");
    }

    try {
      await this.prisma.withOrganization(invitation.organizationId, async (transaction) => {
        const alreadyMember = await transaction.membership.findUnique({
          where: {
            organizationId_userId: {
              organizationId: invitation.organizationId,
              userId: auth.userId,
            },
          },
          select: { id: true },
        });
        if (alreadyMember) {
          throw new ConflictException("You are already a member of this workspace.");
        }
        const claimed = await transaction.organizationInvite.updateMany({
          where: {
            id: invitation.id,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { acceptedAt: new Date() },
        });
        if (claimed.count === 0) {
          throw new ConflictException("This invitation has already been accepted or revoked.");
        }
        await transaction.membership.create({
          data: {
            organizationId: invitation.organizationId,
            userId: auth.userId,
            role: invitation.role,
          },
        });
      });
    } catch (error) {
      if (isUniqueConstraint(error)) {
        throw new ConflictException("This invitation has already been accepted.");
      }
      throw error;
    }

    await this.audit.record({
      organizationId: invitation.organizationId,
      actorId: auth.userId,
      action: "invitation.accepted",
      resourceType: "invitation",
    });
    return this.authService.issueSessionForOrganization(auth.userId, invitation.organizationId);
  }

  async updateMemberRole(auth: AuthenticatedUser, userId: string, input: UpdateMemberRoleDto) {
    requireRoles(auth, organizationAdministrators);
    const { updated, previousRole } = await this.prisma.withOrganization(
      auth.organizationId,
      async (transaction) => {
        const membership = await transaction.membership.findUnique({
          where: {
            organizationId_userId: { organizationId: auth.organizationId, userId },
          },
          select: { role: true },
        });
        if (!membership) {
          throw new NotFoundException("Workspace member not found.");
        }
        if (membership.role === OrganizationRole.OWNER) {
          throw new ForbiddenException("The workspace owner role cannot be changed here.");
        }
        const changed = await transaction.membership.update({
          where: {
            organizationId_userId: { organizationId: auth.organizationId, userId },
          },
          data: { role: input.role },
          select: { userId: true, role: true },
        });
        return { updated: changed, previousRole: membership.role };
      },
    );
    await this.record(auth, "member.role_changed", "user", userId, {
      from: previousRole,
      to: input.role,
    });
    return updated;
  }

  async removeMember(auth: AuthenticatedUser, userId: string): Promise<void> {
    requireRoles(auth, organizationAdministrators);
    await this.prisma.withOrganization(auth.organizationId, async (transaction) => {
      const membership = await transaction.membership.findUnique({
        where: {
          organizationId_userId: { organizationId: auth.organizationId, userId },
        },
        select: { role: true },
      });
      if (!membership) {
        throw new NotFoundException("Workspace member not found.");
      }
      if (membership.role === OrganizationRole.OWNER) {
        throw new ForbiddenException("The workspace owner cannot be removed.");
      }
      await transaction.membership.delete({
        where: {
          organizationId_userId: { organizationId: auth.organizationId, userId },
        },
      });
    });
    await this.record(auth, "member.removed", "user", userId);
  }
}
