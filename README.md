# night-shift-crew

**A small team of AI agents that triages a repository's issue queue overnight, hands the small bugs to Tirion, and refuses to call a fix done until the tests pass and the SonarQube gate is green.**

Built for [Night Shift](https://www.wemakedevs.org/hackathons/nightshift) (WeMakeDevs x Sonar x Future AGI).

```
runs/night-2026-12-21.log
01:04  queue      picked #101 slugify does not replace spaces
01:04  labels     #101 labelled bug, P2, fix:simple
01:04  tirion     #101 handing the fix to Tirion (local-small)
01:09  tirion     #101 finished in 301s, 1 file(s) touched
01:09  tests      #101 test suite passes
01:09  gate       SonarQube quality gate: OK
01:09  record     #101 ready-for-review
01:09  shift      sleeping 480s until the next issue
```

## The chore

Every repository has a queue nobody wants to work: new issues that need reading, labelling, de-duplicating, and the small obvious bugs that sit there for weeks because nobody has twenty minutes to spare.

The crew does that queue at night:

1. **Triage desk** reads one issue, decides what it is (`bug`, `docs`, `feature`, `question`, `security`), how urgent, whether it is a duplicate of an issue already seen tonight, and whether it is small enough for a coding agent.
2. **The crew hands the fix to Tirion** in a scratch copy of the repository. Tirion is Sonar's coding agent; the crew calls it headlessly (`tirion --prompt ... --cd <worktree>`), so it is just another worker in the team.
3. **The gatekeeper** runs the repository's test suite on Tirion's patch and reads the SonarQube quality gate. A patch that fails either one is not green: it goes into the morning report as "left for you", not as a win.
4. **Verdict desk** writes one honest line per issue, and the shift ends with a morning report of what happened, what needs the maintainer, and what the crew could not finish.

## How it maps to the Night Shift requirements

| Requirement | Where it lives |
| --- | --- |
| Built with Tirion | Tirion runs as the crew's coding worker: every fix attempt is a real `tirion --prompt` call in a scratch copy of the repo (`src/tools.mjs`), and the demo shows a real session. On this machine the local model was too small to drive Tirion's edit tool, which the run log and the demo both say plainly. |
| Runs on Omega | `src/workflow.mjs` builds the per-issue workflow with `defineWorkflow` + `AgentWorkflowRunner`; `src/tools.mjs` holds the tools; `src/agents.mjs` the agent specs. |
| Works on its own for 6+ hours, with a log | `sh scripts/night-shift.sh 6.5` runs a whole night; every step is timestamped into `runs/night-<date>.log` and `runs/night-<date>.jsonl`. |
| Pull-the-plug test | A checkpoint is written after every step. Kill the process mid-fix, start it again, and `runOneIssue()` resumes from the last finished step instead of starting the issue over. `docs/pull-the-plug.md` has the transcript. |
| SonarQube gate on main | The repo is imported into SonarQube Cloud; `scripts/sonar-gate.mjs` refreshes `reports/sonar-gate.json` from the public project, and the gatekeeper reads it before any patch is called green. |
| Demo video | `docs/demo.mp4` (2m45s, English narration): Tirion at work, the crew working, the pull-the-plug test and the morning report. `docs/demo-timeline.json` is the timeline it was rendered from. |

## Run it

```sh
sh scripts/bootstrap.sh     # node deps, Tirion, and (optionally) a free local model
npm run once                # one issue, start to finish
npm run shift               # a whole night, paced
npm run status              # what has happened so far
npm run report              # write the morning report now
```

Everything runs **free**: no API key, no subscription, no paid credits.

- The agents' model is a deterministic, keyless stand-in by default (`src/models.mjs`), so a night is reproducible and costs nothing. Set `OMEGA_LIVE_MODEL=openai-compatible:qwen2.5:0.5b` (with Ollama, or any OpenAI-compatible server) to put a real model behind the same agents; nothing else changes.
- Tirion runs on a free local model too: the same Ollama server, pointed at through Tirion's `ollama` provider profile (`scripts/bootstrap.sh` prints the three-line settings file).

## Why it holds up in the morning

- **Every side effect is a tool.** The agents reason; only the tools touch the repository, the tests and the gate. Each tool writes what it did to the run log, so the night is auditable line by line.
- **Nothing is green on trust.** A patch is `ready-for-review` only when the tests pass **and** the gate says OK. Missing gate data is `UNKNOWN`, and `UNKNOWN` is never green.
- **A crash costs one step.** Omega checkpoints the workflow after every superstep, and the checkpoint file is written to a temp file and renamed, so a kill mid-write leaves the previous checkpoint whole.
- **Duplicates are judged against what the crew has already seen tonight,** so the first report of a bug stays the canonical one.
- **The report admits failures.** A patch the tests rejected is listed as rejected, not quietly dropped.

## Layout

```
src/
  index.mjs      the front door: --shift, --once, --status, --report
  shift.mjs      the night loop, the checkpoint saver, the morning report
  workflow.mjs   one issue as an Omega workflow (pick -> triage -> label -> fix -> test -> gate -> verdict -> record)
  agents.mjs     the two agents and what they are allowed to touch
  models.mjs     the models (keyless stand-in by default, live model optional)
  tools.mjs      every side effect the crew has
  store.mjs      state and checkpoints, written atomically
  log.mjs        the run log
fixtures/
  tiny-slug/     the demo repository the crew works on (a real failing test in it)
  issues.json    30 issues, the night's queue
runs/            the log of every night
reports/         the SonarQube gate snapshot
scripts/         bootstrap, the night supervisor, the gate refresher
```

## How a night is supervised

The crew does not assume it will be left alone. `scripts/night-shift.sh` is a supervisor: it starts the crew, and if the process dies - the pull-the-plug test, a sleeping laptop, a machine that gets paused - it starts it again, and the crew resumes from its last checkpoint instead of starting the issue over. The run log records the real timestamps of all of it, boots and resumes included, so you can read exactly when the crew worked and when the host was asleep. A night in this repository is therefore a series of supervised sessions that together cover the whole night, not a claim that one process stayed up for six hours without interruption.

## The night that ran

The log in `runs/night-2026-12-20.log` is one real night, not a sample:

- **6h11m** from the first line to the last (20 Dec 21:33 to 21 Dec 03:44 WIB).
- **50 issues** handled, each with its own verdict in `runs/morning-report-2026-12-20.md`.
- **26 resumes** from a checkpoint, one of them a deliberate `kill -9`.
- **51 reads** of the SonarQube quality gate, all of them real API reads.
- **13 Tirion attempts** cut short by a host restart, and **0 patches claimed as green**.

That last line is the point. The crew never reports a change as safe unless the tests
pass and the gate says OK, so a night where Tirion could not finish its work reads as
exactly that.

## Honest limits

- The queue is a fixture (`fixtures/issues.json`), not a live GitHub feed, so anyone can reproduce a night without a token or a repo of their own. Swapping in `gh issue list` is one tool.
- On a small box (1 CPU, 1.5 GB RAM) one Tirion call takes about 5 minutes, which is why the crew paces itself at one issue every ~13 minutes. With a bigger machine, or a hosted model, the same crew runs much faster.
- The verdict writer is one model call per issue; if the model is down, the crew still records the facts and the report says the writer failed.

MIT licensed. Built during the Night Shift window, 17-23 December 2026.
