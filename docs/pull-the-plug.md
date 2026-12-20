# The pull-the-plug test

The crew saves a checkpoint after every step of the workflow, so a process that
dies mid-job costs at most one step. This is the real transcript from the night of
20-21 December 2026, not a re-enactment.

```
21:33:26  boot       night-shift-crew starting
21:33:26  shift      shift started: 6.5h
21:33:26  queue      picked #101 slugify does not replace spaces
21:33:27  labels     #101 labelled bug, P2, fix:simple
21:33:28  tirion     #101 handing the fix to Tirion (local-small)

21:34:07  <kill -9>  the process is killed in the middle of the fix

21:34:07  supervisor crew exited with 137; restarting in 5s (resumes from the last checkpoint)
21:34:12  supervisor starting the crew
21:34:25  boot       night-shift-crew starting
21:34:25  resume     found a checkpoint from superstep 3, resuming instead of starting over
21:34:25  tirion     #101 handing the fix to Tirion (local-small)
```

The resumed run starts at the step after the last finished one, with the triage it
already had. Nothing is triaged twice. The checkpoint file is written to a temp file
and renamed, so a kill during a write leaves the previous checkpoint whole.

The same thing happened 26 times during the night, because the machine hosting the
crew pauses between agent sessions. Every one of those restarts is in
`runs/night-2026-12-20.log` with its real timestamp.
