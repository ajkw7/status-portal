const WINDOW_MS = 5 * 60 * 1000;
const MAX_KEYS = 10_000;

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

// Shared between the separately bundled routes of one server process.
const globalForLimiter = globalThis as unknown as {
  __statusPortalLoginAttempts?: Map<string, number[]>;
};

function attemptMap(): Map<string, number[]> {
  globalForLimiter.__statusPortalLoginAttempts ??= new Map();
  return globalForLimiter.__statusPortalLoginAttempts;
}

export type LoginAttempt =
  | { allowed: true; succeeded: () => void }
  | { allowed: false; retryAfterSeconds: number };

/**
 * Counts the attempt before the password is checked, so that parallel requests
 * cannot slip through; a successful sign-in takes it back. Refused attempts are
 * not counted: once an attack stops, the wait is at most the window.
 */
export function reserveLoginAttempt(
  who: { email: string; deviceKey: string | null; clientAddress: string | null },
  now = Date.now()
): LoginAttempt {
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

  const attempts = attemptMap();
  const recent = rules.map(([key]) =>
    (attempts.get(key) ?? []).filter((time) => time > now - WINDOW_MS)
  );

  let blockedUntil = 0;
  rules.forEach(([, limit], i) => {
    const times = recent[i] ?? [];
    const oldestCounting = times.at(-limit);
    if (oldestCounting !== undefined) {
      blockedUntil = Math.max(blockedUntil, oldestCounting + WINDOW_MS);
    }
  });
  if (blockedUntil > 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
    };
  }

  rules.forEach(([key], i) => {
    // Re-inserting keeps the map ordered by last use for the eviction below.
    attempts.delete(key);
    attempts.set(key, [...(recent[i] ?? []), now]);
  });
  for (const key of attempts.keys()) {
    if (attempts.size <= MAX_KEYS) break;
    attempts.delete(key);
  }

  return {
    allowed: true,
    succeeded: () => {
      for (const [key] of rules) {
        const times = attempts.get(key);
        const index = times?.lastIndexOf(now) ?? -1;
        if (times && index >= 0) {
          times.splice(index, 1);
        }
      }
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
