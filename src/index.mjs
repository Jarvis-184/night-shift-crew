#!/usr/bin/env node
// The crew's front door.
//
//   node src/index.mjs --shift     run a whole night (the default)
//   node src/index.mjs --once      one issue, then stop (used by the tests)
//   node src/index.mjs --status    what has happened so far
//   node src/index.mjs --report    write the morning report now
import { runShift, runOneIssue, printStatus, writeMorningReport } from "./shift.mjs";
import { openRunLog, info } from "./log.mjs";
import { config } from "./config.mjs";

const arg = (name) => process.argv.includes(name);

openRunLog();
info("boot", `night-shift-crew starting (node ${process.version})`);

if (arg("--status")) {
  printStatus();
} else if (arg("--report")) {
  await writeMorningReport(config.shiftHours);
} else if (arg("--once")) {
  await runOneIssue();
  printStatus();
} else {
  const report = await runShift();
  console.log(`morning report: ${report}`);
}
