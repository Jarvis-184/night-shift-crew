# The pull-the-plug test

The crew saves a checkpoint after every step of the workflow. This is the transcript of
killing it in the middle of a job and starting it again.

```sh
$ node src/index.mjs --once          # start an issue
01:04  queue      picked #101 slugify does not replace spaces
01:04  labels     #101 labelled bug, P2, fix:simple
01:04  tirion     #101 handing the fix to Tirion (local-small)

$ kill -9 <pid>                      # the plug comes out here, mid-fix

$ node src/index.mjs --once          # start it again
01:09  resume     found a checkpoint from superstep 3, resuming instead of starting over
01:09  tirion     #101 handing the fix to Tirion (local-small)
...
```

The resumed run starts at the step after the last finished one, with the triage result it
already had. Nothing is triaged twice, and the checkpoint file on disk is written to a temp
file and renamed, so a kill during a write leaves the previous checkpoint whole.
