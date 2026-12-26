import type { OrganizationRole } from "../generated/prisma/client";

export type AccessTokenClaims = {
  sub: string;
  org: string;
  iat: number;
  /** The same moment in milliseconds, so a revocation can be told apart within one second. */
  iatMs?: number;
  exp: number;
  iss: "integris-api";
  aud: "integris-web";
};

export type AuthenticatedUser = {
  userId: string;
  organizationId: string;
  role: OrganizationRole;
};

export type AuthSession = {
  user: {
    id: string;
    email: string;
    name: string;
    /** Only reported by GET /auth/me. */
    emailVerified?: boolean;
  };
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  role: OrganizationRole;
};

export type AuthTokenResponse = AuthSession & {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
};
