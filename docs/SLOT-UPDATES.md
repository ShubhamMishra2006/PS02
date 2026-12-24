# Slot approvals · 24 December 2026

## Latest changes

See the [alert walkthrough](../README.md#check-the-new-form-alerts) for the two-row admin header, form counts and footer changes. Migration 011 adds only a recipient lookup index to the mail queue. Previously queued forms qualify without resending. The results of the latest runs are in [portal-results](portal-results/). Older measurements are preserved for comparison.

## Try the new flow in Windows

1. Extract the ZIP and open the directory containing package.json. With Node.js 24 installed, run `npm.cmd test` and then `npm.cmd start`. Visit http://127.0.0.1:3002/. Use separate browser profiles for different roles. Demo codes are local.
2. Use the sample admin account. Open **Responses → + Preference form**. Create a new form with a future deadline and a few time slots. Some sample users already submitted the built-in form and will therefore start locked.
3. Sign in as the demo judge or team leader. Open **Slot booking** or **Preferred slot**. Choose the new form, click the times, review the preview and submit. A team’s priority follows click order. Remove and reselect a time to move it to the end. A judge may confirm no availability. Only the team leader may submit or request edits for the team.
4. In **Responses**, click the Received total to filter, then click **Received** in an individual row for times, notes and the timestamp. Refresh the page if another person just submitted.
5. Choose **Update slot booking → Send request** from a locked response. The admin badge checks for new requests about every eight seconds while visible. Open **Slot update requests** beside Live checks, choose Judges or Teams and select **Review**. Live checks appears in live modes only.
6. Approve once or reject. A pending form checks for a decision automatically. You can also click Check status. Approval unlocks one successful revision before the existing deadline. A rejected request leaves the saved choices unchanged. Each additional revision needs a new approval. Confirmed meetings must still be rescheduled by an admin.
7. In **Schedule**, click Clear choices to act on a single team. Select **Team absent** under Proposed time, review and confirm. This records an absence for that form and keeps the team out of suggestions. Restore team puts it back. No meeting, time reservation or invitation is created for the absent team. The original judge action for attendance at a real scheduled meeting remains separate.

## Real inbox test

Follow [GOOGLE.md](GOOGLE.md) in a separate trial copy with three addresses you control. For a new trial, run setup, configure .env and private/google.json, then run check, connect and live as documented. The optional guided trial sends real messages. Use only authorized test accounts. Run a private Meet test and check actual inbox receipt, rescheduling and cancellation. A mock delivery cannot confirm these.

Keep the same addresses, Google client, calendar and APP_SECRET to reuse the local trial database. Switching these selects another trial database. The production roster, quota and proxy setup are in [CAPACITY.md](CAPACITY.md). For an upgrade, back up the database and private configuration, keep the secret and existing database path, then restart with the updated files. Migrations 010 and 011 apply on startup if missing. Do not replace your data with demo records. Existing submissions are locked automatically.

## Reproduce the additional offline tests

Run one at a time in the project folder with Node.js 24. Use a smaller client limit on a laptop with limited open sockets. The first four commands use immediate mail and Calendar responses. The last command runs the sign-in path with the mail limiter and synthetic 80 ms acknowledgements.

```sh
node tests/portal-load.js 1000 --stagger
node tests/portal-load.js 1000
node tests/portal-load.js 3010
node tests/form-refresh.js
node tests/event-login.js portals
```

These tests generate 210 admins, 700 judges and 2,100 teams of four. Each team has one judge. Each judge has three teams. The staggered run uses the event preset of 6,000 requests per peer per minute with two login groups. The single-wave runs use 10,000 in their isolated fixtures only. The preset still uses 6,000. The refresh test sends two forms, then checks for 1, 2, 1 and 0 across all 9,100 judge and team accounts. See [portal-results](portal-results/) for new measurements. Expected 409 responses check that 2,800 repeated submissions and 2,800 reused approvals are blocked.

One test round used 22,610 simulated application emails. A full meeting reminder adds 10,500, for 33,110 total before any additional codes or changes. The event preset of 25,000 per UTC day would be insufficient for all of those on the same day. Check actual approved quotas, spread the workload across days and stagger login groups. Only raise limits with provider approval. The recording of a simulated event does not establish simultaneous live Meet capacity.
