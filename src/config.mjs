// Paths and settings for the night crew. Everything is relative to the repo root,
// so the shift runs the same way on a laptop and on a CI box.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export const PATHS = {
  root: ROOT,
  runs: join(ROOT, "runs"),
  state: join(ROOT, ".state"),
  reports: join(ROOT, "reports"),
  fixtures: join(ROOT, "fixtures"),
  shop: join(ROOT, "fixtures", "tiny-slug"),
  issues: join(ROOT, "fixtures", "issues.json"),
  worktrees: join(ROOT, ".worktrees")
};

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const config = {
  // One shift is a night. The crew paces itself so the work lasts the whole night.
  shiftHours: num(process.env.NIGHT_SHIFT_HOURS, 6.5),
  tickSeconds: num(process.env.NIGHT_TICK_SECONDS, 780),
  // Tirion, the coding agent the crew hands code changes to.
  tirionBin: process.env.TIRION_BIN || join(homedir(), ".local", "bin", "tirion"),
  tirionModelProfile: process.env.TIRION_MODEL_PROFILE || "local-small",
  tirionTimeoutMs: num(process.env.TIRION_TIMEOUT_MS, 480_000),
  // A fix is only "green" when the fixture's own tests pass and the SonarQube
  // gate of the public project says OK. Missing gate data is never green.
  sonarProjectKey: process.env.SONAR_PROJECT_KEY || ""
};

export const nowIso = () => new Date().toISOString();
