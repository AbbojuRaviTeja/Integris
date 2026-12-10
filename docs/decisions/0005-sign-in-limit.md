# 5. Limit password guessing per email and address

## Context

Without a limit, an attacker can keep guessing passwords. Locking an account after a few failures lets anyone lock out a user on purpose.

## Decision

Pause sign-in for 15 minutes after 5 wrong passwords for one email from one address, or 20 for one email from all addresses. Counters are kept in Redis under hashed keys.

## Consequences

- A typo or two costs nothing, and a correct password resets the count.
- An attacker at one address cannot lock the real user out elsewhere.
- An attacker using many addresses can still pause an account for 15 minutes.
- Sign-in is refused while Redis is down, because the limit cannot be enforced.
- This does not help when an attacker already has the password.
