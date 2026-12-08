import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

dotenv.config({ path: "../.env" });

const migrationUrl = process.env.DATABASE_MIGRATION_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  ...(migrationUrl ? { datasource: { url: migrationUrl } } : {}),
});
