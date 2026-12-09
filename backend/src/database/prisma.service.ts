import { PrismaPg } from "@prisma/adapter-pg";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, PrismaClient } from "../generated/prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.getOrThrow<string>("DATABASE_URL"),
      }),
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async withOrganization<T>(
    organizationId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
    options: { maxWait?: number; timeout?: number } = {},
  ): Promise<T> {
    return this.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
        return operation(transaction);
      },
      {
        maxWait: options.maxWait ?? 2_000,
        timeout: options.timeout ?? 5_000,
      },
    );
  }

  async withUser<T>(
    userId: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.current_user_id', ${userId}, true)`;
      return operation(transaction);
    });
  }

  async withApiKeyHash<T>(
    keyHash: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.current_api_key_hash', ${keyHash}, true)`;
      return operation(transaction);
    });
  }

  async withRefreshTokenHash<T>(
    tokenHash: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.current_refresh_token_hash', ${tokenHash}, true)`;
      return operation(transaction);
    });
  }

  async withInvitationTokenHash<T>(
    tokenHash: string,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT set_config('app.current_invitation_token_hash', ${tokenHash}, true)`;
      return operation(transaction);
    });
  }
}
