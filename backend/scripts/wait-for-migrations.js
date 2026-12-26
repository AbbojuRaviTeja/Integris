// Run before the worker starts. The API's release step applies migrations; when the API and the
// worker are released together, the worker would otherwise start against tables that do not
// exist yet. This waits until `prisma migrate status` reports nothing pending, then exits 0.
// Gives up (exit 1, which stops the release) after WAIT_FOR_MIGRATIONS_SECONDS, default 600.
const { spawnSync } = require("node:child_process");

const limitMs = Number(process.env.WAIT_FOR_MIGRATIONS_SECONDS || "600") * 1000;
const started = Date.now();

function upToDate() {
  const result = spawnSync("node", ["node_modules/prisma/build/index.js", "migrate", "status"], {
    encoding: "utf8",
  });
  return result.status === 0;
}

(async () => {
  while (!upToDate()) {
    if (Date.now() - started > limitMs) {
      console.error("Database migrations are still pending; giving up.");
      process.exit(1);
    }
    console.log("Waiting for database migrations to be applied...");
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  console.log("Database schema is up to date.");
})();
