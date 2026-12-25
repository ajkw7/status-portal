import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { runSeed } from "../../src/db/seed";

async function main() {
  const e2eDbFile = path.resolve(process.cwd(), "data", "e2e-test.db");
  mkdirSync(path.dirname(e2eDbFile), { recursive: true });
  for (const candidate of [e2eDbFile, `${e2eDbFile}-shm`, `${e2eDbFile}-wal`]) {
    if (existsSync(candidate)) {
      rmSync(candidate, { force: true });
    }
  }
  process.env.DATABASE_URL = "file:./data/e2e-test.db";
  await runSeed();
  process.exit(0);
}

main().catch((err) => {
  console.error("E2E seed failed:", err);
  process.exit(1);
});
