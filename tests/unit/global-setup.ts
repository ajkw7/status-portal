import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** Removes the test databases after the workers that had them open are gone. */
export default function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "status-portal-test-"));
  process.env.STATUS_PORTAL_TEST_DIR = dir;
  return () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
