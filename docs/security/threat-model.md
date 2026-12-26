# Threat model

What could go wrong, how Integris defends against it, where that is tested, and what risk is left.
"Not done" means exactly that. Nothing here is claimed without a test or a place in the code.

## What we protect

| Asset | Why it matters |
| --- | --- |
| Customer events and incidents | They describe how a customer's systems fail. They must not leak across workspaces. |
| API keys (ingestion) | Anyone holding one can write events into a workspace. |
| Accounts, sessions, 2FA secrets | Taking over an account means taking over a workspace. |
| Outbound requests (webhooks, issue trackers) | They run on our servers, so they can reach our network. |
| Availability of ingestion | Customers need their events accepted while their own systems are failing. |

## Who we worry about

1. An anonymous person on the internet.
2. A signed-in user of one workspace trying to reach another workspace.
3. A workspace member with a low role trying to do admin things.
4. Someone who has stolen one credential (a password, a session, an API key).
5. A customer's own system sending hostile or broken data.

## Threats

| # | Threat | Where | Defence | Test | Risk left |
| - | --- | --- | --- | --- | --- |
| 1 | A user reads or changes another workspace's data | Every table | Row-level security in PostgreSQL: the app database role cannot see rows of another workspace even if application code forgets a filter | `test/e2e/security.test.js` (tenant isolation) | A bug in the migration that adds a new table without a policy. Mitigation: a check in review; see ADR 0001 |
| 2 | Guessing or brute-forcing passwords | Sign-in | Sign-in limit per email and per address, kept in Redis, closed when Redis is down; scrypt password hashing | `security.test.js` (sign-in limit) | Distributed guessing from many addresses against one email is slowed, not stopped |
| 3 | Stolen access token keeps working | Sessions | 15 minute access tokens; password change, reset and "sign out everywhere" reject every token issued before that moment | `account-security.test.js` | Up to the revocation check the token is valid: ends immediately, because the check is on every request |
| 4 | Stolen refresh token | Sessions | Single use, rotated on every refresh; reuse revokes the whole family | `security.test.js` | None known |
| 5 | Password reset abused | Reset flow | Token is 32 random bytes, only its hash is stored, valid one hour, works once, same answer for unknown emails, rate limited per address and per email | `account-security.test.js` | The email account itself being compromised |
| 6 | Account without 2FA | Sign-in | Optional TOTP with recovery codes; codes cannot be replayed within a step | `two-factor.test.js` | 2FA is optional, not forced |
| 7 | API key stolen from a customer | Ingestion | Stored only as a SHA-256 hash; can be revoked or rotated (24 hour overlap); scopes; per-key rate limit; shown once | `security.test.js`, `account-security.test.js` | A key in a customer's repository works until they revoke it |
| 8 | Flooding the ingestion endpoint | Ingestion | Per-key rate limit, body size limit, request timeouts, queue absorbs bursts | k6 tests, `docs/system-design/performance-benchmarks.md` | One huge customer can still use the shared queue; per-customer fairness is not built |
| 9 | Replayed or duplicate events | Ingestion | Event id uniqueness, idempotent processing (ADR 0008) | `event-contract.test.js` | None known |
| 10 | Malformed or oversized payloads | Ingestion and API | Validation on every DTO, unknown fields rejected, size limits | `event-contract.test.js` | None known |
| 11 | SQL injection | Database | Prisma parameterises queries; the few raw queries use tagged templates | code review | New raw queries must keep the same style |
| 12 | Cross-site scripting | Web app | React escapes output; Content-Security-Policy allows scripts only from our own origin; no `dangerouslySetInnerHTML` | `account-security.spec.ts` (headers) | CSP still permits inline scripts, which Next.js needs. A nonce-based policy would be stricter |
| 13 | Cross-site request forgery | Web app | Session cookies are `HttpOnly`, `SameSite=Lax`; mutations are POST/PATCH/PUT/DELETE with a JSON body; the API itself uses bearer tokens, not cookies; CORS is off | `account-security.test.js` (no CORS headers) | Subdomains of the same site could send Lax cookies |
| 14 | Clickjacking | Web app | `frame-ancestors 'none'` and `X-Frame-Options: DENY` | `account-security.spec.ts` | None known |
| 15 | Server-side request forgery | Any outbound request to a user-given address | `common/safe-http.ts`: https only, no credentials in the address, port allow-list, every resolved address checked against private, loopback, link-local (cloud metadata), carrier-grade and reserved ranges (IPv4 and IPv6, including IPv4 hidden in IPv6), connection made to the checked address so a second DNS answer cannot change it, every redirect re-checked, deadline and response size cap | `test/unit/safe-http.test.js` | A name that resolves to a public address that later changes is handled by pinning; an attacker-owned public server can still receive what we send to it, by design |
| 16 | Secrets in logs | Logging | No code path logs headers, tokens or passwords (checked by searching the code); audit details hold names and ids only | `account-security.test.js` (raw key never in the audit log) | No automatic redaction yet: a future log line could leak. Redaction is part of the observability work |
| 17 | Leaking whether an email has an account | Sign-up, reset | Reset answers the same. Sign-up still says an email is taken | `account-security.test.js` | Sign-up reveals it. Accepted, because hiding it would make sign-up unusable |
| 18 | Someone deletes a workspace by mistake or with a stolen session | Workspace deletion | Owner only, and needs the password and the exact name | `account-security.test.js` | None known |
| 19 | Insider changes records | Audit log | The application database role may only insert and read audit rows | migration `20261220010000` | A database administrator can still change rows. Not defended |
| 20 | Vulnerable dependencies | Supply chain | Weekly Dependabot, `pnpm audit` and secret scanning in CI, lockfile enforced | `.github/workflows/security.yml` | See the security review for the open findings |

## Not covered here

Physical access, the cloud provider's own security, and attacks on the customer's own systems.
Denial of service at network level is expected to be handled by the load balancer and the
cloud provider; this is described in the deployment documents.
