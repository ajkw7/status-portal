import { describe, expect, it } from "vitest";
import { hashPassword, hashSessionToken, verifyPassword } from "@/lib/auth";

describe("auth crypto helpers", () => {
  it("hashes and verifies matching passwords", async () => {
    const hash = await hashPassword("CorrectHorseBatteryStaple!");
    expect(await verifyPassword("CorrectHorseBatteryStaple!", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("rejects malformed stored password hashes", async () => {
    expect(await verifyPassword("secret", "invalid")).toBe(false);
    expect(await verifyPassword("secret", "salt:")).toBe(false);
  });

  it("produces deterministic sha-256 session token hashes", () => {
    const first = hashSessionToken("token-123");
    const second = hashSessionToken("token-123");
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).not.toBe(hashSessionToken("token-456"));
  });
});
