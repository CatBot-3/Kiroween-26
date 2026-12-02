---
inclusion: manual
---
# Updating the work log and the Kiro write-up

Use with `#update-worklog` at the end of a session, or when preparing the Devpost write-up.

1. Append one row to `docs/WORKLOG.md` with: next row number, date, agent or tool (for Kiro say IDE or CLI and which agent), spec and task IDs, what changed, test and CER result, notes. Facts only.
2. If a hook fired, copy the count from `.kiro/hook-runs.log`; do not estimate.
3. When asked to update the README "How we used Kiro" table, build it only from `docs/WORKLOG.md`, the files in `.kiro/`, and `.kiro/hook-runs.log`. Every claim must point to a file or a log row. Name every other AI tool used and what it did.
4. Never round up, never describe planned work as done.
