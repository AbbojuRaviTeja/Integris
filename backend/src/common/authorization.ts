import { ForbiddenException } from "@nestjs/common";
import type { OrganizationRole } from "../generated/prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types";

export function requireRoles(
  user: AuthenticatedUser,
  allowedRoles: readonly OrganizationRole[],
): void {
  if (!allowedRoles.includes(user.role)) {
    throw new ForbiddenException("You do not have permission to perform this action.");
  }
}

export const organizationAdministrators = ["OWNER", "ADMIN"] as const;
export const workspaceWriters = ["OWNER", "ADMIN", "DEVELOPER"] as const;
