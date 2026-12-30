import { createHash, randomUUID } from "node:crypto";
import { desc, eq, gt, lte, or } from "drizzle-orm";
import { withTransaction } from "@/db/client";
import { loginAttempts } from "@/db/schema";

const WINDOW_MS = 5 * 60 * 1000;

/** Failed attempts allowed within the window. */
const LIMITS = {
  /** One browser that has signed in to the account before. */
  device: 10,
  /** One account, from anywhere else. */
  account: 10,
  /** One account, when the address of the client is known. */
  accountFromClient: 10,
  accountFromAllClients: 50,
  /** One client address, over all accounts. */
  client: 30,
};

export type LoginAttempt =
  | { allowed: true; succeeded: () => Promise<void> }
  | { allowed: false; retryAfterSeconds: number };

/** Whatever was typed as an email, or a client address, need not be readable in the database. */
function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Counts the attempt before the password is checked, so that parallel requests
 * cannot slip through; a successful sign-in takes it back. Refused attempts are
 * not counted: once an attack stops, the wait is at most the window.
 *
 * The attempts are in the database, so a restart does not forget them and
 * several processes count together.
 */
export async function reserveLoginAttempt(
  who: { email: string; deviceKey: string | null; clientAddress: string | null },
  now = Date.now()
): Promise<LoginAttempt> {
  const { email, deviceKey, clientAddress } = who;
  const rules: [key: string, limit: number][] = deviceKey
    ? [[`device:${deviceKey}`, LIMITS.device]]
    : clientAddress
      ? [
          [`client:${clientAddress}`, LIMITS.client],
          [`account-client:${clientAddress}:${email}`, LIMITS.accountFromClient],
          [`account:${email}`, LIMITS.accountFromAllClients],
        ]
      : [[`account:${email}`, LIMITS.account]];
  const attemptId = randomUUID();

  const blockedUntil = await withTransaction(async (tx) => {
    // Times far in the future are from before the clock was set back.
    await tx
      .delete(loginAttempts)
      .where(
        or(
          lte(loginAttempts.attemptedAt, now - WINDOW_MS),
          gt(loginAttempts.attemptedAt, now + WINDOW_MS)
        )
      );
    let blocked = 0;
    for (const [key, limit] of rules) {
      const rows = await tx
        .select({ time: loginAttempts.attemptedAt })
        .from(loginAttempts)
        .where(eq(loginAttempts.keyHash, hashKey(key)))
        .orderBy(desc(loginAttempts.attemptedAt))
        .limit(1)
        .offset(limit - 1);
      if (rows[0]) {
        blocked = Math.max(blocked, rows[0].time + WINDOW_MS);
      }
    }
    if (blocked === 0) {
      await tx.insert(loginAttempts).values(
        rules.map(([key]) => ({ attemptId, keyHash: hashKey(key), attemptedAt: now }))
      );
    }
    return blocked;
  });
  if (blockedUntil > 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
    };
  }

  return {
    allowed: true,
    succeeded: async () => {
      await withTransaction((tx) =>
        tx.delete(loginAttempts).where(eq(loginAttempts.attemptId, attemptId))
      );
    },
  };
}

/**
 * The client address, or null if it is not known reliably. Next.js passes on
 * an `X-Forwarded-For` header sent by the client itself, so the header counts
 * only when TRUSTED_PROXY_HOPS says how many proxies of ours append to it.
 */
export function getClientAddress(headers: Headers): string | null {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? "0");
  if (!Number.isInteger(hops) || hops < 1) {
    return null;
  }
  const chain = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim());
  return chain.at(-hops) || null;
}
