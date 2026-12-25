import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { loadEnvConfig } from "@next/env";
import { eq } from "drizzle-orm";
import { USER_ROLES, type UserRole } from "../lib/domain";
import { hashPassword } from "../lib/password";
import { recordAuditLog } from "../lib/queries";
import { loginSchema } from "../lib/validation";
import { withTransaction } from "./client";
import { knownDevices, sessions, users } from "./schema";

const MIN_PASSWORD_LENGTH = 12;

const USAGE = `Usage: npm run user:set -- --email <email> [--role admin|operator] [--name <name>]

Creates the user, or changes the password (and role or name, if given) of an
existing one. Asks for the password, or takes it from STATUS_PORTAL_PASSWORD.`;

export interface SetUserInput {
  email: string;
  password: string;
  role?: UserRole;
  name?: string;
}

/** Creates or updates a user and signs an existing one out everywhere. */
export async function setUser(input: SetUserInput): Promise<"created" | "updated"> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors).join(", ");
    throw new Error(`Invalid ${fields}`);
  }
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `The password needs at least ${MIN_PASSWORD_LENGTH} characters`
    );
  }
  const email = parsed.data.email.toLowerCase();
  const passwordHash = await hashPassword(input.password);

  return withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    const existing = rows[0];
    const role = input.role ?? existing?.role ?? "operator";
    const name = input.name ?? existing?.name ?? email.split("@")[0] ?? email;
    const id = existing?.id ?? `user-${randomUUID()}`;

    if (existing) {
      await tx
        .update(users)
        .set({ role, name, passwordHash })
        .where(eq(users.id, id));
      await tx.delete(sessions).where(eq(sessions.userId, id));
      await tx.delete(knownDevices).where(eq(knownDevices.userId, id));
    } else {
      await tx
        .insert(users)
        .values({ id, email, name, role, passwordHash, createdAt: Date.now() });
    }
    await recordAuditLog(tx, {
      actorId: id,
      actorEmail: email,
      action: existing ? "user.updated" : "user.created",
      targetType: "user",
      targetId: id,
      details: { via: "command line", role },
    });
    return existing ? "updated" : "created";
  });
}

function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({
    input: process.stdin,
    output: silent,
    terminal: true,
  });
  return new Promise((resolve, reject) => {
    reader.once("SIGINT", () => {
      reader.close();
      reject(new Error("Cancelled"));
    });
    reader.question("", (answer) => {
      reader.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function readPassword(): Promise<string> {
  const fromEnv = process.env.STATUS_PORTAL_PASSWORD;
  if (fromEnv) {
    return fromEnv;
  }
  if (!process.stdin.isTTY) {
    throw new Error("Set STATUS_PORTAL_PASSWORD when there is no terminal");
  }
  const password = await askHidden("New password: ");
  if ((await askHidden("Repeat password: ")) !== password) {
    throw new Error("The passwords do not match");
  }
  return password;
}

async function main(): Promise<void> {
  // The same .env files as the server.
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      role: { type: "string" },
      name: { type: "string" },
    },
  });
  if (!values.email) {
    throw new Error(USAGE);
  }
  const role = USER_ROLES.find((r) => r === values.role);
  if (values.role !== undefined && !role) {
    throw new Error(`Unknown role. ${USAGE}`);
  }
  const outcome = await setUser({
    email: values.email,
    password: await readPassword(),
    role,
    name: values.name,
  });
  console.log(`User ${values.email.toLowerCase()} ${outcome}.`);
}

const isDirectRun = /set-user\.[jt]s$/.test(process.argv[1] ?? "");

if (isDirectRun) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
