// The crew: two agents and the tools they are allowed to touch.
//
// Triage desk  - reads one issue, labels it, decides whether it is a small
//                contained bug that a coding agent can fix.
// Verdict desk - reads the patch, the test result and the gate, and writes the
//                one line that ends up in the morning report.
//
// Both are offered no tools of their own: they reason, the tools act. That keeps
// every side effect inside the tool layer where it is logged and checked.
import { createTriageModel, createVerdictModel } from "./models.mjs";

export const triageSpec = (model) => ({
  id: "triage-desk",
  name: "Triage desk",
  instructions: [
    "You triage GitHub issues for a small Node library called tiny-slug.",
    "You are given one issue as JSON after the marker ISSUE_JSON:.",
    "Reply with JSON only, with these keys:",
    '  type: one of "bug", "docs", "feature", "question", "security"',
    '  priority: "P1", "P2" or "P3"',
    "  duplicateOf: the id of the issue this duplicates, or null",
    "  fixable: true only when the issue is a small, contained bug in one file",
    "  labels: an array of short labels",
    "  note: one short sentence for the maintainer"
  ].join("\n"),
  model: model.id,
  tools: []
});

export const verdictSpec = (model) => ({
  id: "verdict-desk",
  name: "Verdict desk",
  instructions: [
    "You write the handover line for one issue after the night's work on it.",
    "You are given FACTS_JSON: the triage, the patch Tirion wrote, the test run and the SonarQube gate.",
    "Write exactly one line, starting with the issue number, saying what happened and what the maintainer should do next.",
    "Never claim a change is safe when the tests failed or the gate is not OK."
  ].join("\n"),
  model: model.id,
  tools: []
});

export const crewAgents = (triage, verdict) => [triageSpec(triage), verdictSpec(verdict)];

export const crewModels = () => ({ triage: createTriageModel(), verdict: createVerdictModel() });
