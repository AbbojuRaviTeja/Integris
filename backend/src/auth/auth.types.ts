import type { OrganizationRole } from "../generated/prisma/client";

export type AccessTokenClaims = {
  sub: string;
  org: string;
  iat: number;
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
