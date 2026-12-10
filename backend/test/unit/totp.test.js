// Unit tests for two-step verification codes.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  base32Encode,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  matchTotp,
  totpCode,
} = require("../../dist-test/auth/totp");

// The published test key from RFC 6238.
const rfcSecret = base32Encode(Buffer.from("12345678901234567890"));

describe("one-time codes", () => {
  for (const [seconds, expected] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ]) {
    it(`matches the RFC 6238 value at ${seconds} seconds`, () => {
      assert.equal(totpCode(rfcSecret, Math.floor(seconds / 30)), expected);
    });
  }

  const now = 1_700_000_000_000;
  const step = Math.floor(now / 30_000);

  it("allows one step of clock drift, but no more", () => {
    const secret = generateSecret();
    assert.equal(matchTotp(secret, totpCode(secret, step - 1), null, now), step - 1);
    assert.equal(matchTotp(secret, totpCode(secret, step + 1), null, now), step + 1);
    assert.equal(matchTotp(secret, totpCode(secret, step - 3), null, now), null);
  });

  it("refuses a code that was already used", () => {
    const secret = generateSecret();
    assert.equal(matchTotp(secret, totpCode(secret, step), step, now), null);
  });
});

describe("secret storage", () => {
  it("encrypts the secret and needs the same key to read it", () => {
    const secret = generateSecret();
    const stored = encryptSecret(secret, "key-one");
    assert.ok(!stored.includes(secret));
    assert.equal(decryptSecret(stored, "key-one"), secret);
    assert.throws(() => decryptSecret(stored, "key-two"));
  });

  it("creates distinct recovery codes that ignore case and dashes", () => {
    const codes = generateRecoveryCodes();
    assert.equal(new Set(codes).size, 10);
    assert.equal(
      hashRecoveryCode(codes[0]),
      hashRecoveryCode(codes[0].replace("-", "").toUpperCase()),
    );
  });
});
