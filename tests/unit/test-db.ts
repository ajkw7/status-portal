import { mkdtempSync } from "node:fs";
import path from "node:path";
import { closeDb, withTransaction } from "@/db/client";
import { components, users } from "@/db/schema";
import type { ComponentStatus } from "@/lib/domain";

export const TEST_USER = {
  id: "user-test",
  email: "op@example.test",
  name: "Test Operator",
  role: "operator" as const,
};

/** Points DATABASE_URL to a new file in the temp folder. The files go after the run. */
export function useTemporaryDatabase(): { remove: () => void } {
  const dir = mkdtempSync(path.join(process.env.STATUS_PORTAL_TEST_DIR!, "db-"));
  const file = path.join(dir, "test.db");
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `file:${file.replace(/\\/g, "/")}`;
  return {
    remove: () => {
      closeDb();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    },
  };
}

export const TEST_ADMIN = {
  id: "user-admin",
  email: "admin@example.test",
  name: "Test Admin",
  role: "admin" as const,
};

export async function addTestAdmin(): Promise<void> {
  await withTransaction((tx) =>
    tx
      .insert(users)
      .values({ ...TEST_ADMIN, passwordHash: "x:x", createdAt: 1 })
  );
}

export async function addTestUser(passwordHash = "x:x"): Promise<void> {
  await withTransaction((tx) =>
    tx.insert(users).values({ ...TEST_USER, passwordHash, createdAt: 1 })
  );
}

export async function addComponent(
  id: string,
  status: ComponentStatus = "operational",
  updatedAt = Date.now()
): Promise<void> {
  await withTransaction((tx) =>
    tx.insert(components).values({
      id,
      slug: id,
      name: `Name of ${id}`,
      groupName: "Group",
      description: "Description",
      status,
      updatedAt,
    })
  );
}
