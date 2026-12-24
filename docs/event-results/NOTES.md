# Reading these results

All measurements used generated accounts and local HTTP. The Node client and server shared a process in each run. Some runs overlapped in separate processes on the same Linux host. Timings include client overhead and scheduling variation. Compare counts and outcomes first. No real addresses or credentials appear in the fixtures.

- target.json covers 50 admins, 500 judges and 2,000 participants with immediate mock responses.
- peak.json and peak-repeat.json cover two complete bursts of 6,000 accounts with immediate mock responses. The initial baseline before the admin overview optimization and team lookup index is in before-calendar-optimization.json.
- login-peak.json and login-peak-repeat.json cover two bursts of 6,000 users with the actual pacing code and simulated 80 ms mail responses. The second run uses the updated calendar code. Each user polls for acknowledgement and enters the received code automatically. The HTTP request count therefore varies by run.
- above-paced.json covers the full 3,060-account workflow with paced mock mail. The completion time includes dispatching all codes and notifications.
- expectedRejections counts deliberate checks. Two forbidden role actions, a stale duplicate booking and, in the largest run, the next code request after the configured 6,000 limit should be rejected. The application completed these checks as intended.
- streams.json records a separate 30-second run using node tests/sustain.js 1000 30 5. All 1,000 judge streams remained connected. The test recorded 6,000 timed requests with no failures.
- test-suite.txt records regression and new checks. Expected failure-path messages appear in the log. The totals at the end give the outcome.
- source-check.json compares files from the uploaded archive with this copy. The new standalone report is outside the ZIP.

## Earlier attempts

An early test script combined concurrent invitation counts incorrectly. The counter was corrected to accumulate each result after awaiting it. Two paced runs with the original client connection pool stopped after connection resets (176 calendar overview reads in one run and 20 identity reads in another). The client now expires its free sockets at 30 seconds, before the server's 65-second keep-alive limit. No automatic retries were added to hide failed calls. The fresh rerun is reported separately. The tests cannot isolate what would happen on a specific production proxy.

## Interpretation

The 6,000 bound is the configured rate for a single peer per minute. It is neither a database row limit nor proof that a remote hosting plan can serve this traffic. The counter test verifies the application quota without contacting a provider. Confirm throughput, cost and daily limits separately. Allow for reminder sends, additional judges per team, new codes and scheduling changes.
