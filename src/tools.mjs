// The tools the crew's agents use. Every side effect the agents have on the
// world goes through one of these, so the night's work is auditable: each tool
// writes what it did to the run log.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tool } from "@future-agi/omega-core";
import { PATHS, config, nowIso } from "./config.mjs";
import { info, warn } from "./log.mjs";
import { loadState, updateState } from "./store.mjs";

const readJson = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fallback;
  }
};

const readIssues = () => readJson(PATHS.issues, []);

// Agent steps answer in text. Anything that needs a field from that text parses
// it here, in one place, and never trusts it blindly.
export function parseTriage(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return {};
  const start = value.indexOf("{");
  const end = value.lastIndexOf("}");
  if (start < 0 || end <= start) return {};
  try {
    return JSON.parse(value.slice(start, end + 1));
  } catch {
    return {};
  }
}

export const pickIssue = tool({
  name: "pick_issue",
  description: "Take the next untriaged issue from the queue. Returns the issue, or null when the queue is empty.",
  inputSchema: {},
  execute: () => {
    const state = loadState();
    const done = new Set(state.processed);
    const issues = readIssues();
    const next = issues.find((issue) => !done.has(issue.id));
    if (!next) {
      info("queue", "queue is empty, nothing left to triage");
      return { issue: null, remaining: 0 };
    }
    updateState((s) => ({ ...s, currentIssueId: next.id, startedAt: s.startedAt ?? nowIso() }));
    info("queue", `picked #${next.id} ${next.title}`, { issueId: next.id });
    // Duplicates are only ever judged against issues the crew has already seen:
    // the first report of a bug is the canonical one, later ones are the dups.
    const issue = {
      ...next,
      knownIssues: issues.filter((i) => done.has(i.id)).map((i) => ({ id: i.id, title: i.title }))
    };
    return {
      issue,
      // The agents' prompts take this string, so the issue reaches the model as
      // text exactly once, with no template guesswork in between.
      issueJson: JSON.stringify(issue),
      remaining: issues.length - done.size
    };
  }
});

export const applyLabels = tool({
  name: "apply_labels",
  description: "Apply the triage labels to an issue in the fixture repository.",
  inputSchema: { issueId: "string", triage: "string" },
  execute: ({ issueId, triage }) => {
    const labels = parseTriage(triage).labels ?? [];
    const dir = join(PATHS.shop, ".issues");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${issueId}.json`);
    const previous = readJson(file, { id: issueId, labels: [] });
    const merged = [...new Set([...(previous.labels ?? []), ...(labels ?? [])])];
    writeFileSync(file, `${JSON.stringify({ id: issueId, labels: merged, at: nowIso() }, null, 2)}\n`);
    info("labels", `#${issueId} labelled ${merged.join(", ")}`, { issueId, labels: merged });
    return { issueId, labels: merged };
  }
});

const copyShop = (issueId) => {
  const dir = join(PATHS.worktrees, `issue-${issueId}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(PATHS.shop, dir, { recursive: true });
  return dir;
};

const diffDirs = (a, b) => {
  const run = spawnSync("/usr/bin/diff", ["-ru", "--exclude=.issues", "--exclude=node_modules", a, b], {
    encoding: "utf8",
    timeout: 30_000,
    env: { PATH: "/usr/bin:/bin", LANG: "C" }
  });
  return run.stdout ?? "";
};

export const tirionFix = tool({
  name: "tirion_fix",
  description:
    "Hand a code change to Tirion, the coding agent, in a scratch copy of the repository. Returns the patch it wrote, or why it skipped.",
  inputSchema: { issueId: "string", title: "string", body: "string", triage: "string" },
  execute: ({ issueId, title, body, triage }) => {
    const { fixable } = parseTriage(triage);
    if (!fixable) {
      info("tirion", `#${issueId} skipped, triage says no code change`, { issueId });
      return { issueId, attempted: false, reason: "triage says this needs a human, not a patch" };
    }
    // A checkpoint can only be taken between steps, so a host that sleeps in the
    // middle of a Tirion call makes the same step run again on resume. One retry
    // per issue is enough: if the second attempt is interrupted too, the issue is
    // recorded honestly as interrupted and the crew moves on instead of looping.
    const attempts = (loadState().fixAttempts ?? {})[issueId] ?? 0;
    if (attempts >= 1) {
      warn("tirion", `#${issueId} an earlier attempt was interrupted, leaving it for a human`, { issueId, attempts });
      return { issueId, attempted: false, interrupted: true, reason: "the previous Tirion attempt was interrupted by a restart" };
    }
    updateState((s) => ({ ...s, fixAttempts: { ...(s.fixAttempts ?? {}), [issueId]: attempts + 1 } }));
    const worktree = copyShop(issueId);
    // The prompt is deliberately small and concrete: the model behind Tirion may be
    // a tiny local one, and a short, unambiguous edit request is what it can act on.
    const prompt = [
      `Fix a bug in src/slugify.mjs in this directory.`,
      `Issue #${issueId}: ${title}`,
      body,
      ``,
      `Use your edit tool to change the code in src/slugify.mjs so the reported behaviour is correct.`,
      `Do not edit anything under test/. Do not explain. Make the edit, then stop.`
    ].join("\n");

    const args = ["--prompt", prompt, "--cd", worktree, "--access", "workspace", "--mode", "build"];
    info("tirion", `#${issueId} handing the fix to Tirion (${config.tirionModelProfile})`, { issueId });
    const started = Date.now();
    const run = spawnSync(config.tirionBin, args, {
      encoding: "utf8",
      timeout: config.tirionTimeoutMs,
      // A fixed environment for the child: no inherited PATH, so what Tirion runs
      // cannot be redirected by a modified PATH.
      env: {
        HOME: process.env.HOME ?? "/tmp",
        PATH: "/usr/local/bin:/usr/bin:/bin",
        TERM: "dumb",
        ...(process.env.TIRION_MODEL_PROFILE ? { TIRION_MODEL_PROFILE: process.env.TIRION_MODEL_PROFILE } : {})
      },
      maxBuffer: 20 * 1024 * 1024
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    const patch = diffDirs(PATHS.shop, worktree);
    const changed = patch
      .split("\n")
      .filter((line) => line.startsWith("+++ ") || line.startsWith("--- "))
      .map((line) => {
        const rest = line.slice(4);
        const tab = rest.indexOf("\t");
        return tab === -1 ? rest : rest.slice(0, tab);
      })
      .filter((path) => !path.startsWith("/dev/null"));
    mkdirSync(PATHS.runs, { recursive: true });
    writeFileSync(join(PATHS.runs, `tirion-${issueId}.log`), `${run.stdout ?? ""}\n${run.stderr ?? ""}`);

    if (run.status !== 0) warn("tirion", `#${issueId} exited ${run.status} after ${seconds}s`, { issueId });
    else info("tirion", `#${issueId} finished in ${seconds}s, ${changed.length} file(s) touched`, { issueId });

    return {
      issueId,
      attempted: true,
      exitCode: run.status,
      seconds,
      worktree,
      changedFiles: [...new Set(changed)],
      patch: patch.slice(0, 8000)
    };
  }
});

export const runTests = tool({
  name: "run_tests",
  description: "Run the repository's test suite in the scratch copy and report whether it passes.",
  inputSchema: { issueId: "string" },
  execute: ({ issueId }) => {
    const worktree = join(PATHS.worktrees, `issue-${issueId}`);
    if (!existsSync(worktree)) {
      return { issueId, passed: false, reason: "no scratch copy, nothing was changed" };
    }
    const run = spawnSync(process.execPath, ["--test"], { cwd: worktree, encoding: "utf8", timeout: 120_000 });
    const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
    writeFileSync(join(PATHS.runs, `tests-${issueId}.log`), output);
    const passed = run.status === 0;
    const failed = (output.match(/^not ok \d+ - (.+)$/gm) ?? []).map((l) => l.replace(/^not ok \d+ - /, ""));
    if (passed) info("tests", `#${issueId} test suite passes`, { issueId });
    else warn("tests", `#${issueId} ${failed.length || "some"} test(s) still failing`, { issueId, failed });
    return { issueId, passed, failed, exitCode: run.status, output: output.slice(-4000) };
  }
});

export const sonarGate = tool({
  name: "sonar_gate",
  description: "Read the SonarQube quality gate for the project. A fix only counts as green when this is OK.",
  inputSchema: {},
  execute: () => {
    const file = join(PATHS.reports, "sonar-gate.json");
    const report = readJson(file, null);
    if (!report) {
      warn("gate", "no sonar-gate.json yet, treating the gate as unknown (not green)");
      return { status: "UNKNOWN", reason: "reports/sonar-gate.json is missing" };
    }
    const status = report.projectStatus?.status ?? report.status ?? "UNKNOWN";
    info("gate", `SonarQube quality gate: ${status}`, { status });
    return { status, measuredAt: report.measuredAt ?? null, conditions: report.projectStatus?.conditions ?? [] };
  }
});

export const assembleFacts = tool({
  name: "assemble_facts",
  description: "Put one issue's triage, patch, test and gate results together as a single JSON string for the verdict writer.",
  inputSchema: { issueId: "string", title: "string", triage: "string", fix: "object", tests: "object", gate: "object" },
  execute: ({ issueId, title, triage, fix, tests, gate }) => {
    const facts = { issueId, title, triage: parseTriage(triage), fix, tests, gate };
    return { issueId, factsJson: JSON.stringify(facts) };
  }
});

export const recordOutcome = tool({
  name: "record_outcome",
  description: "Write the outcome of one issue into the crew's state so the night survives a restart.",
  inputSchema: {
    issueId: "string",
    title: "string",
    triage: "object",
    fix: "object",
    tests: "object",
    gate: "object",
    verdict: "string"
  },
  execute: ({ issueId, title, triage, fix, tests, gate, verdict }) => {
    const outcome = {
      issueId,
      title,
      at: nowIso(),
      triage: parseTriage(triage),
      fix: fix
        ? { attempted: fix.attempted, interrupted: fix.interrupted ?? false, exitCode: fix.exitCode, changedFiles: fix.changedFiles ?? [], seconds: fix.seconds ?? 0 }
        : null,
      tests: tests ? { passed: tests.passed, failed: tests.failed ?? [] } : null,
      gate: gate?.status ?? "UNKNOWN",
      verdict,
      status: fix?.attempted && tests?.passed && gate?.status === "OK"
        ? "ready-for-review"
        : fix?.attempted
          ? "patch-rejected"
          : fix?.interrupted
            ? "patch-interrupted"
            : "triaged"
    };
    updateState((s) => ({
      ...s,
      processed: [...new Set([...s.processed, issueId])],
      outcomes: { ...s.outcomes, [issueId]: outcome },
      currentIssueId: null
    }));
    info("record", `#${issueId} ${outcome.status}`, { issueId, status: outcome.status });
    return outcome;
  }
});

export const crewTools = [pickIssue, applyLabels, tirionFix, runTests, sonarGate, assembleFacts, recordOutcome];

export function listRunArtifacts() {
  if (!existsSync(PATHS.runs)) return [];
  return readdirSync(PATHS.runs).sort();
}
