import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { PrismaService } from "../database/prisma.service";
import { AuthService } from "./auth.service";
import type { AuthenticatedUser } from "./auth.types";

type AuthenticatedRequest = Request & { auth?: AuthenticatedUser };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      throw new UnauthorizedException("Authentication is required.");
    }

    const claims = this.authService.verifyAccessToken(authorization.slice(7));
    const membership = await this.prisma.withOrganization(claims.org, (transaction) =>
      transaction.membership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: claims.org,
            userId: claims.sub,
          },
        },
        select: { role: true },
      }),
    );
    if (!membership) {
      throw new UnauthorizedException("Authentication is required.");
    }
    // After a password change or "sign out everywhere", older access tokens stop working at
    // once instead of living out their fifteen minutes.
    const user = await this.prisma.user.findUnique({
      where: { id: claims.sub },
      select: { sessionsRevokedAt: true },
    });
    if (!user || (user.sessionsRevokedAt && (claims.iatMs ?? claims.iat * 1000) <= user.sessionsRevokedAt.getTime())) {
      throw new UnauthorizedException("Authentication is required.");
    }

    request.auth = {
      userId: claims.sub,
      organizationId: claims.org,
      role: membership.role,
    };
    return true;
  }
}
