#!/usr/bin/env node
// Refresh reports/sonar-gate.json from SonarQube Cloud.
//
// The gate is the crew's second opinion: a patch that passes the tests is still
// not green until the quality gate of the public project says OK. When the gate
// cannot be read, the file says UNKNOWN, and UNKNOWN is never green.
//
//   SONAR_PROJECT_KEY=<key> node scripts/sonar-gate.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PATHS, config } from "../src/config.mjs";

const key = config.sonarProjectKey || process.env.SONAR_PROJECT_KEY;
const out = join(PATHS.reports, "sonar-gate.json");
mkdirSync(PATHS.reports, { recursive: true });

if (!key) {
  writeFileSync(out, `${JSON.stringify({ status: "UNKNOWN", measuredAt: new Date().toISOString(), reason: "no SONAR_PROJECT_KEY set" }, null, 2)}\n`);
  console.log("no SONAR_PROJECT_KEY, wrote UNKNOWN");
  process.exit(0);
}

const url = `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${encodeURIComponent(key)}`;
const headers = {};
if (process.env.SONAR_TOKEN) headers.Authorization = `Basic ${Buffer.from(`${process.env.SONAR_TOKEN}:`).toString("base64")}`;

try {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json();
  writeFileSync(out, `${JSON.stringify({ ...body, measuredAt: new Date().toISOString(), projectKey: key }, null, 2)}\n`);
  const status = String(body.projectStatus?.status ?? "UNKNOWN").replace(/[^A-Za-z]/g, "").slice(0, 16);
  console.log(`gate: ${status}`);
} catch (cause) {
  writeFileSync(out, `${JSON.stringify({ status: "UNKNOWN", measuredAt: new Date().toISOString(), reason: cause.message }, null, 2)}\n`);
  const reason = String(cause.message).replace(/[\r\n]+/g, " ").slice(0, 200);
  console.log(`could not read the gate: ${reason}`);
}
