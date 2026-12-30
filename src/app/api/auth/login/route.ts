import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import {
  DEVICE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  createSession,
  knownDeviceKey,
  rememberDevice,
  verifyPassword,
} from "@/lib/auth";
import { getClientAddress, reserveLoginAttempt } from "@/lib/login-limiter";
import { UNKNOWN_USER_HASH } from "@/lib/password";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid credentials format", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const deviceToken = (await cookies()).get(DEVICE_COOKIE_NAME)?.value;
  const deviceKey = await knownDeviceKey(normalizedEmail, deviceToken);
  const attempt = await reserveLoginAttempt({
    email: normalizedEmail,
    deviceKey,
    clientAddress: getClientAddress(request.headers),
  });
  if (!attempt.allowed) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(attempt.retryAfterSeconds) } }
    );
  }

  const db = await getDb();
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  const user = rows[0];
  // Unknown emails must not answer faster than known ones.
  const passwordMatches = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? UNKNOWN_USER_HASH
  );
  if (!user || !passwordMatches) {
    return NextResponse.json(
      { error: "Invalid email or password" },
      { status: 401 }
    );
  }

  await attempt.succeeded();
  const { rawToken, expiresAt } = await createSession(user.id);
  const response = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
  });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    rawToken,
    buildSessionCookieOptions(expiresAt)
  );
  if (!deviceKey) {
    const device = await rememberDevice(user.id);
    response.cookies.set(
      DEVICE_COOKIE_NAME,
      device.rawToken,
      buildSessionCookieOptions(device.expiresAt)
    );
  }
  return response;
}
