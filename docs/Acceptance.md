> Historical baseline for the original release. For the current submission rules, tests and evidence see [Slot updates](SLOT-UPDATES.md).

# PS02 · Verification record · 22 December 2026

**Local result** — 46 automated tests passed on Linux with Node 24.24.0. The demo walkthrough and launcher smoke check passed. The three login role tabs and the absence of the login pause button were checked in the browser. The session, form and scheduling flows were exercised by automated tests. Google authorization, Calendar responses, Gmail and Resend were simulated. A real event is a required acceptance check on pages 1, 4 and 7. It is still pending on the organizer’s laptop.

## Traceability to Requirements.pdf

| Page | Requirement and implementation | Evidence and remaining check |
| --- | --- | --- |
| 1 | Private invitations, role calendars, proposals and real Google connector. No manual Meet URL input. | tools/demo.js, tests/trial.test.js and sync.test.js. Run the guided live test with organizer permission. |
| 2 | Create future IST windows with a deadline. Default 15-minute slot, optional buffer and lead time. Personalized links require a session. Active judges and leaders receive invitations. Only missing replies get follow-up reminders. | schedule.test.js checks invalid dates, access, ranking, privacy, preferred times and edits. Verify links on the same laptop in the live test. |
| 2 | Judge context and preferred times, editable ordered team choices, notes, timestamps and confirmation. | frontend/schedule.js and backend/schedule.js. Judge can record no available times. A leader must rank at least one. Other members have read-only team calendars. |
| 3 | Resolve panel assignments, intersect all replies, account for rank, preferred slots and daily load. Display conflict reasons. Require manual confirmation when information is missing. | schedule.test.js covers panel, missing reply, no intersection, alternative slots, buffer across windows, stale proposals, simultaneous admins and batch rollback. The scheduler uses a greedy heuristic and does not guarantee a global optimum. |
| 3 | List, day, week, next call, date, time, round, status, judges, team, search, filters, review and editing. | frontend/schedule.js. Try all views, search, status and round filters in the Windows browser. Up to 100 teams per confirmation. |
| 4 | OAuth, owned calendar scope, unique event and request IDs, conferenceDataVersion=1, conference polling and duplicate Meet protection. Same event on reschedule. Cancel, check guests, detect edits and recheck scheduled calls. | calendar.test.js, sync.test.js and trial.test.js cover simulated successes, duplicate insert, lost conference, failure, reconnect, update and cleanup. Confirm Google on the chosen organizer account. |
| 4 | Judge-only team details, personal agenda, own-team restrictions and join URLs. Completed and Team absent restricted to the assigned judge. | schedule.test.js, release.test.js and standalone.test.js. Real status changes require the start time. The demo permits an immediate walkthrough. |
| 5 | SQL migrations, external IDs, assignment uniqueness, meetings, judge panel, responses, ranked choices, audit, email jobs and previous-slot holds. | migrations/*.sql and release.test.js. Times are UTC epoch milliseconds with Asia/Kolkata display. Authentication replaces separate form-link tokens. |
| 6 | Invite, remind, confirm, reschedule, cancel. Address every member and assigned judge for meeting notices. Persist jobs separately from the meeting. Limit volume, suppress duplicate sends, retry failed items. | schedule.test.js, sync.test.js, live.test.js and trial.test.js. Confirm actual delivery in inboxes. A successful API submission cannot prove receipt. |
| 6 | Separate admin, judge and team permissions. Session-bound OAuth state, encrypted refresh token, guarded files and opt-in trial addresses. | signin.test.js, events.test.js, trial.test.js, theme.test.js and standalone.test.js. No free/busy lookup of personal calendars. That feature is optional. |
| 7 | Working seeded demo, source code, migrations, instructions, configuration template, tests and private rehearsal. | README.md, docs/GOOGLE.md, Runbook.pdf, .env.example, tests/, seed/ and tools/. Real acceptance requires the steps below. |

## Load evidence

Each program launched its own disposable HTTP server and SQLite database. No requests were directed to the public event website or real inboxes. The same Linux environment ran both client and server. The timings include local resource contention. All network calls to Google and email providers were excluded.

| Scenario | Measured result | File |
| --- | --- | --- |
| 1,000 judges, 19 simultaneous waves | 19,000 requests, 0 failures, 1,000 open streams at finish. 99.49 seconds across the waves. Login HTML p95 3.77 s. Slowest wave p95 17.09 s for the calendar script. | load-results.json |
| 500 judges and 500 leaders | 5,000 role requests, 0 failures. Five batches of 100 created 500 distinct bookings. Checked each participant saw exactly one correct meeting and private notes. 2,000 simulated notifications. Admin operations are separate. | panel-results.json |
| Earlier sustained run during other work | 500 live update streams disconnected. HTTP requests still returned successfully. This run failed its stream check. | stream-issue-before-fix.json |
| Rerun after the timing fix | 29,081 measured actions over 184.14 s including drain. 0 failed requests, 0 stream drops, 1,000 streams open and 1,000 successful logouts. Median 0.765 s, p95 8.683 s, maximum 31.05 s. | sustained-results.json |
| Independent repeat of the same sustained run | 35,912 measured actions, 0 failures, 0 dropped streams and 1,000 still connected. Median 50 ms, p95 782 ms and maximum 1,995 ms. Performance varied between runs. | sustained-repeat.json |

The earlier worker sent a heartbeat after a fixed number of timer callbacks. Delayed callbacks could leave groups idle for longer than the client timeout. The new worker checks elapsed time, catches up missed groups, drops revoked sessions and avoids writing to a blocked stream. The client timeout stayed at 75 seconds. A regression test simulates a 41-second pause. This mitigation cannot cover every host stall. These figures show significant tail latency. Treat capacity and response-time goals as open until verified on the intended server with its proxy and provider quotas.

## Live acceptance checklist

- [ ] Run setup, check and connect as described in GOOGLE.md on the Windows laptop. Confirm the callback and account. Keep all keys outside version control.
- [ ] Run the approved three-inbox trial. Check real codes, two personalized forms, both confirmations, two rounds of reminders, changes and cancellations. Open the Google event during the prompt and compare the generated link with the invitees’ messages.
- [ ] Confirm the same event moved, the calendar cancellation propagated and no temporary call remains. Inspect ps02-result.json for passed workflow, confirmed receipt and completed cancellation. Inspect any failed job before a retry.
- [ ] Run the interactive live portal. Review the admin calendar filters and all three participant views. Confirm in separate browser profiles that participants cannot see unrelated bookings. Test the Windows batch files and the deployment route you intend to use.
- [ ] Before public use, validate quotas, email delivery, backup/restore, monitoring, scheduling throughput and response times with equivalent staging resources. The Gmail test configuration is intentionally limited to three accounts.

**Reproduction** — Follow README.md. The full test log includes intentional mail quota, simulated send failure and invalid OAuth cases. Use the test summary and assertion status to distinguish those scenarios from failures. See test-results.txt, smoke.txt and demo.txt.
