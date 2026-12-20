#!/bin/sh
# The supervisor that runs one whole night.
#
# It starts the crew, and if the process dies (the pull-the-plug test, or a
# machine that sleeps) it starts it again. The crew resumes from its last
# checkpoint, so no issue is done twice and no patch is lost.
#
#   sh scripts/night-shift.sh [hours]
set -u
HOURS="${1:-6.5}"
END=$(( $(date +%s) + $(printf '%.0f' "$(echo "$HOURS * 3600" | bc 2>/dev/null || echo 23400)") ))
STARTED_AT=$(date -Iseconds)
LOG="runs/supervisor.log"
mkdir -p runs
echo "$(date -Iseconds)  supervisor started for ${HOURS}h" >> "$LOG"

while [ "$(date +%s)" -lt "$END" ]; do
  echo "$(date -Iseconds)  starting the crew" >> "$LOG"
  NIGHT_SHIFT_HOURS="$HOURS" node src/index.mjs --shift >> "$LOG" 2>&1
  CODE=$?
  echo "$(date -Iseconds)  crew exited with $CODE; restarting in 5s (resumes from the last checkpoint)" >> "$LOG"
  sleep 5
done

echo "$(date -Iseconds)  supervisor finished (started ${STARTED_AT})" >> "$LOG"
