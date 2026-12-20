// Every step the crew takes is written twice: a human log the morning report
// quotes, and a JSONL log the report is built from. Both are timestamped, so the
// run log in runs/ is the evidence that the agents worked on their own.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { PATHS, nowIso } from "./config.mjs";

let humanPath = null;
let jsonPath = null;

const stamp = (iso) => iso.replace("T", " ").replace("Z", "Z");

export function openRunLog(runId = new Date().toISOString().slice(0, 10)) {
  mkdirSync(PATHS.runs, { recursive: true });
  humanPath = join(PATHS.runs, `night-${runId}.log`);
  jsonPath = join(PATHS.runs, `night-${runId}.jsonl`);
  return { humanPath, jsonPath };
}

export function log(level, scope, message, data) {
  const at = nowIso();
  const line = `${stamp(at)}  ${level.padEnd(5)} ${scope.padEnd(10)} ${message}`;
  if (humanPath) appendFileSync(humanPath, `${line}\n`);
  if (jsonPath) appendFileSync(jsonPath, `${JSON.stringify({ at, level, scope, message, ...(data ? { data } : {}) })}\n`);
  process.stdout.write(`${line}\n`);
}

export const info = (scope, message, data) => log("INFO", scope, message, data);
export const warn = (scope, message, data) => log("WARN", scope, message, data);
export const error = (scope, message, data) => log("ERROR", scope, message, data);
export const step = (scope, message, data) => log("STEP", scope, message, data);
