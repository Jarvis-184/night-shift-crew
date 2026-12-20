// The models the crew's agents run on.
//
// Default is "scripted": a deterministic, keyless stand-in with the same
// interface as a real model. It makes the whole night reproducible and free -
// two runs of the same queue produce the same triage. Set OMEGA_LIVE_MODEL to
// put a real model (local Ollama, or any OpenAI-compatible server) behind the
// same agents; nothing else in the crew changes.
import { liveOrScripted } from "@future-agi/omega-core/testing";

const asText = (request) => {
  const message = request.messages.findLast((m) => m.role === "user");
  return typeof message?.content === "string" ? message.content : JSON.stringify(message?.content ?? "");
};

const readIssue = (text) => {
  const match = /ISSUE_JSON:\s*(\{[\s\S]*\})\s*$/m.exec(text.trim());
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
};

const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3));

const similarity = (a, b) => {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared += 1;
  return shared / Math.min(A.size, B.size);
};

// The triage rules a maintainer would apply by hand. They are written down here
// so the offline model's decisions can be checked, and so a live model's answers
// can be compared against them.
export function triageRules(issue) {
  const text = `${issue.title} ${issue.body}`.toLowerCase();
  // A report of wrong behaviour is a bug even when it is phrased politely:
  // "returns X but should return Y", "spaces become dashes", "stays in the URL".
  const bugSignal =
    /\b(crash|throws?|exception|broken|wrong|incorrect|regression|fails?|does not|doesn't|should|expected|end(s)? up|stays?|leaves?|becomes?|missing|breaks?|instead)\b/.test(
      text
    );

  let type = "question";
  if (/\b(security|vulnerab|injection|leak|xss|prototype pollution)\b/.test(text)) type = "security";
  else if (bugSignal) type = "bug";
  else if (/\b(readme|docs?|documentation|typos?|example)\b/.test(text)) type = "docs";
  else if (/\b(add|support|feature|would be nice|please add|option)\b/.test(text)) type = "feature";

  let priority = "P3";
  if (type === "security" || /\b(data loss|corrupt|silently)\b/.test(text)) priority = "P1";
  else if (type === "bug") priority = "P2";

  let duplicateOf = null;
  for (const known of issue.knownIssues ?? []) {
    if (known.id === issue.id) continue;
    if (similarity(issue.title, known.title) >= 0.75) {
      duplicateOf = known.id;
      break;
    }
  }

  const fixable =
    type === "bug" &&
    !duplicateOf &&
    /\b(slugify|lowercase|uppercase|trim|replace|space|punctuation|unicode|accent|dash|hyphen)\b/.test(text);

  return { type, priority, duplicateOf, fixable };
}

const triageTurn = (request) => {
  const issue = readIssue(asText(request));
  if (!issue) return { content: JSON.stringify({ type: "question", priority: "P3", duplicateOf: null, fixable: false, note: "unreadable issue" }) };
  const verdict = triageRules(issue);
  const labels = [verdict.type, verdict.priority];
  if (verdict.duplicateOf) labels.push(`duplicate:${verdict.duplicateOf}`);
  if (verdict.fixable) labels.push("fix:simple");
  return {
    content: JSON.stringify({
      ...verdict,
      labels,
      note: verdict.duplicateOf
        ? `looks like a duplicate of #${verdict.duplicateOf}`
        : verdict.fixable
          ? "small, contained bug - hand it to Tirion"
          : "needs a human"
    })
  };
};

const verdictTurn = (request) => {
  const text = asText(request);
  const facts = /FACTS_JSON:\s*(\{[\s\S]*\})\s*$/m.exec(text.trim());
  let data = {};
  try {
    data = facts ? JSON.parse(facts[1]) : {};
  } catch {
    data = {};
  }
  const { issueId, title, triage, fix, gate } = data;
  const fixed = Boolean(fix?.attempted) && Boolean(gate?.passed);
  const line = fix?.interrupted
    ? `#${issueId} "${title}" - Tirion's attempt was cut short by a restart; left for you.`
    : fixed
    ? `#${issueId} "${title}" - Tirion's patch passes the tests and the gate; ready for review.`
    : fix?.attempted
      ? `#${issueId} "${title}" - Tirion tried a patch but the ${gate?.passed ? "gate" : "tests"} did not pass; left for you.`
      : `#${issueId} "${title}" - ${triage?.duplicateOf ? `duplicate of #${triage.duplicateOf}` : "triaged as " + triage?.type + "/" + triage?.priority}; no code change.`;
  return { content: line };
};

export function createTriageModel() {
  return liveOrScripted({
    scripted: { id: "scripted-triage", turns: [triageTurn] },
    maxCalls: 500
  });
}

export function createVerdictModel() {
  return liveOrScripted({
    scripted: { id: "scripted-verdict", turns: [verdictTurn] },
    maxCalls: 500
  });
}

export function createReportModel() {
  return liveOrScripted({
    scripted: {
      id: "scripted-report",
      turns: [
        (request) => {
          const text = asText(request);
          const match = /REPORT_JSON:\s*(\{[\s\S]*\})\s*$/m.exec(text.trim());
          const data = match ? JSON.parse(match[1]) : {};
          const lines = [
            `Good morning. The crew worked ${data.hours} hours and handled ${data.handled} issues.`,
            "",
            ...(data.lines ?? []),
            "",
            `Needs you: ${data.needsYou ?? 0} issue(s) with a patch to approve, ${data.blocked ?? 0} left for a human.`
          ];
          return { content: lines.join("\n") };
        }
      ]
    },
    maxCalls: 50
  });
}
