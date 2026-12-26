# Security review

Result of the Part 3 audit of the code in this repository, 2026-12-20. It is a review by the people who built the
system, not an independent penetration test. Statuses: **Fixed** (change made and tested), **Mitigated** (reduced, not
removed), **Open** (known, not fixed), **Accepted** (known, decision recorded).

## Findings and what was done
| # | Finding | Severity | Status | Where |
| --- | --- | --- | --- | --- |
| 1 | Sign-in, sign-up and reset routes could be hammered (guessing, mail flooding) | High | Fixed: Redis rate limits per route and address | `backend/src/security` |
| 2 | Password change or reset did not end other sessions; stolen tokens kept working up to 15 minutes | High | Fixed: `sessionsRevokedAt` plus token issue time check | `auth.guard.ts`, `account-security.service.ts` |
| 3 | No way to recover a lost password or confirm an email | High | Fixed: single-use, hashed, expiring tokens (reset 1 h, confirm 24 h) | `account-security.service.ts` |
| 4 | Security-relevant actions left no record | Medium | Fixed: append-only audit log (the app role cannot update or delete it) | `backend/src/audit`, migration `account_security` |
| 5 | Outbound calls to user-supplied URLs (webhooks, issue trackers) could reach internal services (SSRF) | High | Fixed: https only, port allow-list, private/reserved addresses blocked (IPv4, IPv6, IPv4-in-IPv6), address resolved once and pinned, redirects re-checked or refused, size and time caps | `common/safe-http.ts` |
| 6 | Stored tokens and secrets (2FA, webhook targets, GitHub/Jira tokens) | High | Fixed: AES-256-GCM, a separate derived key per purpose | `auth/totp.ts` |
| 7 | Stripe webhooks could be forged or replayed | High | Fixed: signature over the raw bytes, five-minute tolerance, event id stored once | `billing/` |
| 8 | Missing browser and API security headers | Medium | Fixed: helmet (HSTS two years), CSP, frame blocking, nosniff, referrer and permissions policy, no CORS, `no-store` on the API | `main.ts`, `next.config.ts` |
| 9 | Logs could contain secrets | Medium | Fixed: structured logger removes passwords, tokens, keys, cookies and authorization values | `observability/logger.ts` |
| 10 | Workspace deletion and ownership change were unprotected | Medium | Fixed: owner only, password re-entry, exact name for deletion, audited | `workspace.service.ts` |
| 11 | Test-only switches could reach production | Medium | Fixed: `ALLOW_PRIVATE_OUTBOUND` and `MAIL_CAPTURE_FILE` throw at start-up when `NODE_ENV=production` | `safe-http.ts`, `mail.service.ts` |
| 12 | Containers ran as root with writable disks | Medium | Fixed: non-root user, read-only root filesystem for API and worker (run once to confirm) | Dockerfiles, task definitions |
| 13 | Database credentials: the app could change its own schema | Medium | Fixed: separate migrator and app roles; the app role has no BYPASSRLS and no DDL | `scripts/release.js` |
| 14 | Production dependencies with known vulnerabilities (`effect` via the Prisma CLI config, `tar` via the Kafka client) | High (as rated by the audit) | **Open**: see below | `pnpm audit --prod` |
| 15 | No web application firewall in front of the load balancer | Medium | **Open**: AWS WAF costs money and was not added; rate limits cover only what the app sees | `docs/deployment/aws.md` |
| 16 | Nobody checks that the CSP works in every browser view | Low | **Open**: the CSP allows inline scripts and styles because Next.js needs them; nonces would be stricter | `next.config.ts` |
| 17 | Email verification is shown but not required to use the product | Low | **Accepted**: a reminder banner only; change if abuse appears | |
| 18 | Access tokens live 15 minutes and cannot be revoked one by one | Low | **Accepted**: "sign out everywhere" revokes all of them | |

## Finding 14 in detail
`pnpm audit --prod` lists `effect` (reached through the Prisma config tooling) and `tar` (reached through the
optional Kafka client's install tooling). Neither is imported by request-handling code, and neither processes
untrusted input in this product. They are still reported as high by the registry, so they are tracked here until
upstream releases a fixed version. Nothing was force-overridden, because forcing a major version into the Prisma or
Kafka client packages could break them in ways only a full test run would reveal.

## Checks that run on every change
Dependency audit, secret scanning (gitleaks) and CodeQL run in `.github/workflows/security.yml`; Dependabot proposes
updates weekly (`.github/dependabot.yml`). Updates are reviewed and go through the same test pipeline as any change.

## Reporting a vulnerability
Send details privately to the maintainers (the contact address is set when the repository is published). Do not open
a public issue for a security problem. (The response time to promise is a decision for the owner; none is promised here.)
