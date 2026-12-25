import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify<string, string, number, Buffer>(scryptCallback);
const SCRYPT_KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, SCRYPT_KEY_LENGTH);
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derivedBuf = await scrypt(password, salt, SCRYPT_KEY_LENGTH);
  if (expectedBuf.length !== derivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, derivedBuf);
}

/** Matches no password; checking against it costs as much as a real check. */
export const UNKNOWN_USER_HASH = `${"0".repeat(32)}:${"0".repeat(128)}`;
