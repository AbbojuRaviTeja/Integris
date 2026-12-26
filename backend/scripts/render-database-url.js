// Prints the address the API and worker use to reach PostgreSQL on Render: the restricted
// application role (created by release.js) on the Render database. Render gives the parts
// separately, and the generated password may hold characters that must be escaped in a URL.
const { APP_DB_USER = "integris_app", APP_DB_PASSWORD, DB_HOST, DB_PORT, DB_NAME } = process.env;

if (!APP_DB_PASSWORD || !DB_HOST || !DB_PORT || !DB_NAME) {
  console.error("APP_DB_PASSWORD, DB_HOST, DB_PORT and DB_NAME must be set.");
  process.exit(1);
}

const user = encodeURIComponent(APP_DB_USER);
const password = encodeURIComponent(APP_DB_PASSWORD);
process.stdout.write(`postgresql://${user}:${password}@${DB_HOST}:${DB_PORT}/${encodeURIComponent(DB_NAME)}`);
