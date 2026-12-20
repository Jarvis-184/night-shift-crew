# Feedback on Tirion and Omega

Sent with the Night Shift entry through the WeMakeDevs submission form, which
passes it straight to the Sonar and Future AGI teams.

## Tirion

What worked: it installed cleanly from the signed installer on Linux with --no-app,
and headless mode (tirion --prompt) is exactly what an agent team needs: it takes a
prompt, works in a directory and exits, so an orchestrator can call it like any other
command. Pointing it at a local Ollama server was one settings table, no code.
Sessions are inspectable afterwards, which made debugging honest.

What broke or cost time: with a small local model (qwen2.5-coder:0.5b) it consistently
finished with "no tool calls" and a written explanation instead of calling its edit
tool, so the change never landed; a 1.5B model did not fit in this machine's RAM. Each
call also sends about 9-11k tokens of system prompt, and its own warning asks for
num_ctx 32768, which on CPU-only inference is two to four minutes before the first
token. When a provider profile was missing, the first error did not name the exact
settings table to add, though the follow-up hint did.

What is missing: a small-model mode that trims the system prompt and the tool list, and
a hard failure after N turns with no tool calls, so the caller can react instead of
receiving a confident paragraph.

## Omega

What worked: the workflow API is the strongest part. defineWorkflow plus
AgentWorkflowRunner with an onEvent checkpoint saver gave real crash safety in a few
lines: kill -9 in the middle of a step, restart, and it resumed at the next unfinished
step with the earlier outputs intact. ToolRegistry and ProviderRegistry made the tools
explicit, and cookbook recipes 39, 41 and 52 were accurate enough to build from.

What broke: runAgent needs the model's provider registered explicitly; passing { model }
alone fails with "No provider is registered for model", and that message does not say
that providers: [model] is the fix. The OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT warning on
every run is noisy when the tool is idempotent by design.

What is missing: a first-class "resume from the last checkpoint on startup" helper, and
a documented way to keep a long-running shift alive across process restarts without
writing your own supervisor.
