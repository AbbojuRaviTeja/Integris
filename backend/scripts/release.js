// Run before each release (as its own container task, not inside the API):
//   1. makes sure the application's database role exists, with the right password and no more
//      rights than it needs (it must not bypass row-level security);
//   2. applies database migrations.
// Safe to run again. Needs DATABASE_MIGRATION_URL (the owner of the tables) and APP_DB_PASSWORD.
const { spawnSync } = require("node:child_process");
const { Client } = require("pg");

async function ensureAppRole() {
  const url = process.env.DATABASE_MIGRATION_URL;
  const appUser = process.env.APP_DB_USER || "integris_app";
  const appPassword = process.env.APP_DB_PASSWORD;
  if (!url || !appPassword) throw new Error("DATABASE_MIGRATION_URL and APP_DB_PASSWORD must be set.");
  if (!/^[a-z_][a-z0-9_]*$/.test(appUser)) throw new Error("APP_DB_USER is not a plain role name.");

  const client = new Client({ connectionString: url, ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true } });
  await client.connect();
  try {
    const owner = (await client.query("SELECT current_user AS name, current_database() AS db")).rows[0];
    const exists = (await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [appUser])).rowCount > 0;
    // Role names cannot be passed as parameters, so the name was checked above and is quoted here.
    const quote = (value) => `"${value.replace(/"/g, '""')}"`;
    const literal = (value) => `'${value.replace(/'/g, "''")}'`;
    const verb = exists ? "ALTER" : "CREATE";
    await client.query(
      `${verb} ROLE ${quote(appUser)} LOGIN PASSWORD ${literal(appPassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
    );
    await client.query(`GRANT CONNECT ON DATABASE ${quote(owner.db)} TO ${quote(appUser)}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${quote(appUser)}`);
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${quote(owner.name)} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${quote(appUser)}`,
    );
    console.log(`Database role ${appUser} is ready.`);
  } finally {
    await client.end();
  }
}

ensureAppRole()
  .then(() => {
    const result = spawnSync("node", ["node_modules/prisma/build/index.js", "migrate", "deploy"], { stdio: "inherit" });
    process.exit(result.status ?? 1);
  })
  .catch((error) => {
    console.error(String(error.message ?? error));
    process.exit(1);
  });
