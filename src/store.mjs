// The crew's memory of the night: which issues are done, what happened to each,
// and the last workflow checkpoint. Written atomically (write, then rename), so a
// kill in the middle of a write leaves the previous state whole.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { PATHS, nowIso } from "./config.mjs";

const stateFile = join(PATHS.state, "state.json");
const checkpointFile = join(PATHS.state, "checkpoint.json");

const EMPTY = { startedAt: null, processed: [], outcomes: {}, currentIssueId: null };

export function loadState() {
  if (!existsSync(stateFile)) return { ...EMPTY };
  try {
    return { ...EMPTY, ...JSON.parse(readFileSync(stateFile, "utf8")) };
  } catch {
    return { ...EMPTY };
  }
}

export function saveState(state) {
  mkdirSync(PATHS.state, { recursive: true });
  const tmp = `${stateFile}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, stateFile);
  return state;
}

export function updateState(fn) {
  const next = fn(loadState());
  return saveState(next);
}

// --- workflow checkpoints (the pull-the-plug test) -------------------------

export function saveCheckpoint(payload) {
  mkdirSync(PATHS.state, { recursive: true });
  const tmp = `${checkpointFile}.tmp`;
  writeFileSync(tmp, JSON.stringify(payload));
  renameSync(tmp, checkpointFile);
  appendFileSync(
    join(PATHS.state, "checkpoints.jsonl"),
    `${JSON.stringify({ at: nowIso(), phase: payload.checkpoint?.phase, superstep: payload.checkpoint?.superstep, next: payload.checkpoint?.nextNodeIds })}\n`
  );
}

export function loadCheckpoint() {
  if (!existsSync(checkpointFile)) return null;
  try {
    return JSON.parse(readFileSync(checkpointFile, "utf8"));
  } catch {
    return null;
  }
}

export function clearCheckpoint() {
  if (existsSync(checkpointFile)) renameSync(checkpointFile, `${checkpointFile}.done-${Date.now()}`);
}
