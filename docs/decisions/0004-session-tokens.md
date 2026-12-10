# 4. Keep session tokens in HttpOnly cookies

## Context

Tokens stored where page scripts can read them can be stolen by any injected script. Short-lived tokens limit the damage but would sign people out constantly.

## Decision

The web app's server holds the tokens in HttpOnly cookies and forwards requests to the API. Access tokens last 15 minutes. Refresh tokens last up to seven days, work once, and are stored only as hashes. Reusing a spent token revokes the whole sign-in.

## Consequences

- Page scripts never see a token.
- A stolen refresh token is detected the next time either party uses it.
- Browser requests go through the web app's server.
- Concurrent refreshes have to be coordinated so one tab does not invalidate another.
