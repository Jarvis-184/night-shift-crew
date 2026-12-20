// The night shift: one issue at a time, paced so the work lasts the whole night,
// with a checkpoint after every step so a kill costs at most one step.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "@future-agi/omega-core";
import { PATHS, config } from "./config.mjs";
import { info, warn, error, openRunLog } from "./log.mjs";
import { clearCheckpoint, loadCheckpoint, loadState, saveCheckpoint } from "./store.mjs";
import { createReportModel } from "./models.mjs";
import { createRunner, issueWorkflow } from "./workflow.mjs";

const readIssues = () => JSON.parse(readFileSync(PATHS.issues, "utf8"));

export function hasWork() {
  const state = loadState();
  const done = new Set(state.processed);
  return readIssues().some((issue) => !done.has(issue.id));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The checkpoint saver: Omega hands each checkpoint to this before the next step
// starts, so the file on disk always describes the last step that finished.
const saver = (event) => {
  if (event.kind !== "workflow.checkpointed") return;
  saveCheckpoint({ at: new Date().toISOString(), workflowRunId: event.workflowRunId, checkpoint: event.checkpoint });
};

export async function runOneIssue() {
  const workflow = issueWorkflow();
  const runner = createRunner({ onEvent: saver });
  const saved = loadCheckpoint();
  // A checkpoint belongs to the issue it picked. If that issue is already in the
  // state, the checkpoint is a leftover from a finished run: drop it and start the
  // next issue instead of recording the same one twice.
  const savedIssue = saved?.checkpoint?.state?.nodes?.pick?.content?.issue?.id;
  if (saved && savedIssue !== undefined && loadState().processed.includes(savedIssue)) {
    info("resume", `checkpoint is for #${savedIssue}, which is already done; starting the next issue`, { issueId: savedIssue });
    clearCheckpoint();
    const fresh = await runner.run(workflow, { input: {} });
    clearCheckpoint();
    return fresh;
  }
  if (saved?.checkpoint) {
    info("resume", `found a checkpoint from superstep ${saved.checkpoint.superstep ?? 0}, resuming instead of starting over`, {
      next: saved.checkpoint.nextNodeIds
    });
    const result = await runner.resume(workflow, { input: saved.checkpoint.state?.input ?? {} }, { checkpoint: saved.checkpoint });
    clearCheckpoint();
    return result;
  }
  const result = await runner.run(workflow, { input: {} });
  clearCheckpoint();
  return result;
}

async function writeMorningReport(hours) {
  const state = loadState();
  const outcomes = Object.values(state.outcomes ?? {});
  const ready = outcomes.filter((o) => o.status === "ready-for-review");
  const rejected = outcomes.filter((o) => o.status === "patch-rejected");
  const interrupted = outcomes.filter((o) => o.status === "patch-interrupted");
  const triaged = outcomes.filter((o) => o.status === "triaged");
  const lines = outcomes.map((o) => `- ${o.verdict}`);

  const facts = {
    hours,
    handled: outcomes.length,
    needsYou: ready.length,
    blocked: rejected.length + triaged.length,
    lines
  };

  let opening;
  try {
    const writer = createReportModel();
    opening = await runAgent(
      { id: "report-writer", name: "Report writer", model: writer.id, instructions: "Write the morning report opening." },
      `Write the morning report opening.\nREPORT_JSON: ${JSON.stringify(facts)}`,
      { model: writer, providers: [writer] }
    );
  } catch (cause) {
    warn("report", `the report writer could not run (${cause.message}); writing the report from the facts`);
  }

  const openingText = typeof opening?.text === "string" ? opening.text : typeof opening === "string" ? opening : "";
  const body = [
    `# Morning report - ${new Date().toISOString().slice(0, 10)}`,
    "",
    openingText || `Good morning. The crew worked ${hours} hours and handled ${outcomes.length} issues.`,
    "",
    `- Handled: ${outcomes.length}`,
    `- Ready for review: ${ready.length}`,
    `- Patches the tests or the gate rejected: ${rejected.length}`,
    `- Tirion attempts cut short by a restart: ${interrupted.length}`,
    `- Triaged, left for a human: ${triaged.length}`,
    "",
    "## What happened, issue by issue",
    "",
    ...outcomes.map((o) => `- ${o.verdict}`),
    "",
    "## What needs you",
    "",
    ...(ready.length
      ? ready.map((o) => `- #${o.issueId} ${o.title} - patch is green, open it and review.`)
      : ["- Nothing is waiting on you."]),
    ""
  ].join("\n");

  mkdirSync(PATHS.runs, { recursive: true });
  const file = join(PATHS.runs, `morning-report-${new Date().toISOString().slice(0, 10)}.md`);
  writeFileSync(file, body);
  info("report", `morning report written to ${file}`);
  return file;
}

export async function runShift({ hours = config.shiftHours, tickSeconds = config.tickSeconds } = {}) {
  openRunLog();
  const endAt = Date.now() + hours * 3600_000;
  info("shift", `shift started: ${hours}h, one issue every ${Math.round(tickSeconds / 60)} min`, { hours, tickSeconds });
  let handled = 0;

  while (Date.now() < endAt) {
    const startedAt = Date.now();
    if (hasWork()) {
      try {
        await runOneIssue();
        handled += 1;
      } catch (cause) {
        error("shift", `issue failed: ${cause.message}`);
      }
    } else {
      info("shift", "queue is empty, idling until the shift ends");
    }
    const budget = Math.max(30_000, tickSeconds * 1000 - (Date.now() - startedAt));
    const until = Math.min(budget, endAt - Date.now());
    if (until > 0) {
      info("shift", `sleeping ${Math.round(until / 1000)}s until the next issue`);
      await sleep(until);
    }
  }

  info("shift", `shift finished after handling ${handled} issues`);
  return writeMorningReport(hours);
}

export function printStatus() {
  const state = loadState();
  const outcomes = Object.values(state.outcomes ?? {});
  const issues = readIssues();
  console.log(`issues: ${issues.length}  handled: ${outcomes.length}  left: ${issues.length - outcomes.length}`);
  for (const o of outcomes) console.log(`  #${o.issueId} ${o.status.padEnd(17)} ${o.verdict ?? ""}`);
  const checkpoint = loadCheckpoint();
  if (checkpoint) console.log(`checkpoint: superstep ${checkpoint.checkpoint?.superstep}, next ${(checkpoint.checkpoint?.nextNodeIds ?? []).join(",")}`);
  return { outcomes, checkpoint };
}

export { writeMorningReport };
