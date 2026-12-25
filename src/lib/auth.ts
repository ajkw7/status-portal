import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq, and, gt, lte } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, withTransaction } from "@/db/client";
import { knownDevices, sessions, users } from "@/db/schema";
import type { UserRole } from "./domain";

export { hashPassword, verifyPassword } from "./password";

export const SESSION_COOKIE_NAME = "sp_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Marks a browser that has signed in before; see knownDeviceKey. */
export const DEVICE_COOKIE_NAME = "sp_device";
const DEVICE_TTL_MS = 180 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function createSession(
  userId: string
): Promise<{ rawToken: string; expiresAt: number }> {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await withTransaction((tx) =>
    tx.insert(sessions).values({
      id: randomUUID(),
      tokenHash,
      userId,
      expiresAt,
      createdAt: now,
    })
  );

  return { rawToken, expiresAt };
}

export async function destroySession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  await withTransaction((tx) =>
    tx.delete(sessions).where(eq(sessions.tokenHash, tokenHash))
  );
}

/**
 * Identifies the browser if it has signed in to this account before. Such a
 * browser has its own allowance of login attempts, so that somebody guessing
 * passwords for the account cannot lock its owner out.
 */
export async function knownDeviceKey(
  email: string,
  rawDeviceToken: string | undefined
): Promise<string | null> {
  if (!rawDeviceToken) {
    return null;
  }
  const db = await getDb();
  const tokenHash = hashSessionToken(rawDeviceToken);
  const rows = await db
    .select({ tokenHash: knownDevices.tokenHash })
    .from(knownDevices)
    .innerJoin(users, eq(knownDevices.userId, users.id))
    .where(
      and(
        eq(knownDevices.tokenHash, tokenHash),
        eq(users.email, email),
        gt(knownDevices.createdAt, Date.now() - DEVICE_TTL_MS)
      )
    )
    .limit(1);
  return rows[0]?.tokenHash ?? null;
}

export async function rememberDevice(
  userId: string
): Promise<{ rawToken: string; expiresAt: number }> {
  const rawToken = randomBytes(32).toString("base64url");
  const now = Date.now();
  await withTransaction(async (tx) => {
    await tx
      .delete(knownDevices)
      .where(lte(knownDevices.createdAt, now - DEVICE_TTL_MS));
    await tx.insert(knownDevices).values({
      tokenHash: hashSessionToken(rawToken),
      userId,
      createdAt: now,
    });
  });
  return { rawToken, expiresAt: now + DEVICE_TTL_MS };
}

export async function getUserBySessionToken(
  rawToken: string | undefined
): Promise<AuthenticatedUser | null> {
  if (!rawToken) {
    return null;
  }
  const db = await getDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .limit(1);

  return rows[0] ?? null;
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserBySessionToken(rawToken);
}

/** `isAllowed` limits the request to some roles. */
export async function requireAuth(
  isAllowed?: (role: UserRole) => boolean
): Promise<
  | { ok: true; user: AuthenticatedUser }
  | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  if (isAllowed && !isAllowed(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Insufficient permissions" },
        { status: 403 }
      ),
    };
  }
  return { ok: true, user };
}

function secureCookies(): boolean {
  const configured = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (configured === "true" || configured === "false") {
    return configured === "true";
  }
  return process.env.NODE_ENV === "production";
}

export function buildSessionCookieOptions(expiresAt: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: secureCookies(),
    expires: new Date(expiresAt),
  };
}
