// One issue, one workflow. Omega runs the steps in order, saves a checkpoint
// after every step, and can resume the whole thing from that checkpoint after a
// crash. That is what makes the pull-the-plug test work: kill the process in the
// middle of the fix, start it again, and the night carries on from where it was.
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep
} from "@future-agi/omega-core";
import { crewAgents, crewModels, triageSpec, verdictSpec } from "./agents.mjs";
import { crewTools } from "./tools.mjs";

export function createRunner({ onEvent } = {}) {
  const models = crewModels();
  const tools = new ToolRegistry();
  for (const definition of crewTools) tools.register(definition);
  const providers = new ProviderRegistry().register(models.triage).register(models.verdict);
  const runtime = new OmegaRuntime({ tools, providers });
  const agents = [triageSpec(models.triage), verdictSpec(models.verdict)];
  return new AgentWorkflowRunner({ runtime, agents, ...(onEvent ? { onEvent } : {}) });
}

export function issueWorkflow() {
  return defineWorkflow({
    id: "issue-shift",
    name: "One issue through the night shift",
    steps: [
      inputStep(),
      toolStep("pick", "pick_issue"),
      agentStep("triage", { id: "triage-desk", name: "Triage desk", model: "scripted-triage", tools: [] }, {
        input: "Triage this issue. Reply with JSON only.\nISSUE_JSON: {{nodes.pick.content.issueJson}}"
      }),
      toolStep("label", "apply_labels", {
        arguments: { issueId: "{{nodes.pick.content.issue.id}}", triage: "{{nodes.triage.content}}" }
      }),
      toolStep("fix", "tirion_fix", {
        arguments: {
          issueId: "{{nodes.pick.content.issue.id}}",
          title: "{{nodes.pick.content.issue.title}}",
          body: "{{nodes.pick.content.issue.body}}",
          triage: "{{nodes.triage.content}}"
        },
        failOnError: false
      }),
      toolStep("tests", "run_tests", {
        arguments: { issueId: "{{nodes.pick.content.issue.id}}" },
        failOnError: false
      }),
      toolStep("gate", "sonar_gate", { failOnError: false }),
      toolStep("facts", "assemble_facts", {
        arguments: {
          issueId: "{{nodes.pick.content.issue.id}}",
          title: "{{nodes.pick.content.issue.title}}",
          triage: "{{nodes.triage.content}}",
          fix: "{{nodes.fix.content}}",
          tests: "{{nodes.tests.content}}",
          gate: "{{nodes.gate.content}}"
        },
        failOnError: false
      }),
      agentStep("verdict", { id: "verdict-desk", name: "Verdict desk", model: "scripted-verdict", tools: [] }, {
        input: "Write the handover line.\nFACTS_JSON: {{nodes.facts.content.factsJson}}"
      }),
      toolStep("record", "record_outcome", {
        arguments: {
          issueId: "{{nodes.pick.content.issue.id}}",
          title: "{{nodes.pick.content.issue.title}}",
          triage: "{{nodes.triage.content}}",
          fix: "{{nodes.fix.content}}",
          tests: "{{nodes.tests.content}}",
          gate: "{{nodes.gate.content}}",
          verdict: "{{nodes.verdict.content}}"
        }
      }),
      outputStep("done", { inputFrom: "nodes.record.content" })
    ]
  }).workflow;
}

export { crewAgents };
