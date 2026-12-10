import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const passwordKeyBytes = 64;
const passwordSaltBytes = 16;
const passwordScryptCost = 16_384;
const passwordScryptBlockSize = 8;
const passwordScryptParallelization = 1;
const passwordScryptMaxMemory = 64 * 1024 * 1024;
export const dummyPasswordSalt = Buffer.alloc(passwordSaltBytes, 0x5a);

export function derivePasswordKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      passwordKeyBytes,
      {
        N: passwordScryptCost,
        r: passwordScryptBlockSize,
        p: passwordScryptParallelization,
        maxmem: passwordScryptMaxMemory,
      },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(passwordSaltBytes);
  const derivedKey = await derivePasswordKey(password, salt);
  return [
    "scrypt",
    passwordScryptCost,
    passwordScryptBlockSize,
    passwordScryptParallelization,
    salt.toString("base64url"),
    derivedKey.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const [algorithm, cost, blockSize, parallelization, saltText, keyText, extra] =
    encodedHash.split("$");
  if (
    algorithm !== "scrypt" ||
    cost !== String(passwordScryptCost) ||
    blockSize !== String(passwordScryptBlockSize) ||
    parallelization !== String(passwordScryptParallelization) ||
    !saltText ||
    !keyText ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]+$/.test(saltText) ||
    !/^[A-Za-z0-9_-]+$/.test(keyText)
  ) {
    return false;
  }

  const salt = Buffer.from(saltText, "base64url");
  const storedKey = Buffer.from(keyText, "base64url");
  if (salt.length !== passwordSaltBytes || storedKey.length !== passwordKeyBytes) {
    return false;
  }

  const derivedKey = await derivePasswordKey(password, salt);
  return timingSafeEqual(derivedKey, storedKey);
}
