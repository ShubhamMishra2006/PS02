# Portal verification · 24 December 2026

The loopback tests use a disposable database, generated accounts and simulated mail and Calendar providers. None uses the private event roster or triggers real emails or meetings. Earlier releases have their own results directories.

| File | What to check |
| --- | --- |
| suite.txt | All 60 Node.js tests passed. Deliberate email failures test recovery. |
| browser.log | Admin layout, navigation, automatic form counts, drafts, team permissions and sign-out in Chromium |
| regression.log | Existing slot approvals, responses, absent team, scheduling and mobile layout |
| upgrade.log | Upgrade and restart from the slot updates release using synthetic records |
| stagger.json | Complete run in two login groups, with the event preset of 6,000 login requests per peer per minute |
| burst.json and repeat.json | Two complete single-wave runs. The test process used 10,000 requests per peer per minute. Each run verified 2,100 meetings. |
| login.json | Simulated sign-in codes paced at 40 sends per second and up to 1,500 HTTP requests in progress |
| refresh.json | Four rounds of 9,100 form checks plus 420 admin reads per round. Each participant checked once per 14-second round. |
| first-refresh.log and second-refresh.log | Two initial attempts hit a connection reset during sign-in. The second recorded 9,018 codes before stopping. |
| archive-check.json | Source comparison against TechFiesta-PS02-Slot-Updates.zip |

The application already starts with a listen backlog of 4,096. The test server originally used Node’s default. Only the test helper was changed to match the application for the successful refresh and repeat runs. The cause of the earlier resets was not isolated. No errors were removed from the measured runs. Independent tests overlapped on the same Linux host. Timing is local to this setup.

The booking runs check three sets of 9,100 badge reads, 2,800 approvals, 2,800 initial duplicate denials and 2,800 denials of reused approvals. Results are per run. Peak HTTP represents requests in progress, which is distinct from concurrent video users. The larger single-wave profiles use a temporary 10,000 request limit. The application's event profile still uses 6,000. See [the guide](../SLOT-UPDATES.md) for reproduction commands and the email budget.
