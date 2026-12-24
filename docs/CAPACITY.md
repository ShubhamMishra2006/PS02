# TechFiesta PS02 | Large event setup

The existing demo and Gmail trial stay small. Use production mode for the event. All admins have the same permissions and separate email codes, cookies and audit identities. The event still has **one shared Google organizer**. Only the designated person should connect that calendar.

## Set up a new production copy

1. Extract this archive separately and use Node.js 24. Work from the folder containing package.json. Run `node tools/setup.js event` **once** in a fresh folder. It writes a private .env with a new secret and the event settings below. It refuses to overwrite an existing .env. Do not run the demo or trial as the event server.
2. Put the primary admin address in `ADMIN_EMAIL`. Put all other approved admin emails on one line in `ADMIN_EMAILS`, separated by commas. For 50 admins, enter one primary and 49 additional addresses. Do not repeat the primary. Whitespace and case are normalized. Every address must be unique across admins, judges and team members. The example below shows the format only. Replace the placeholders.

```dotenv
ADMIN_EMAIL=primary@your-domain.org
ADMIN_EMAILS=ops1@your-domain.org,ops2@your-domain.org,ops3@your-domain.org
```

3. Complete APP_ORIGIN, MAIL_FROM, RESEND_API_KEY and the Google settings as described in [DEPLOYMENT.md](DEPLOYMENT.md). Confirm the sending domain and the actual provider quota. The event profile is a test configuration. A value in .env cannot grant a higher provider limit.
4. Put the **judge and participant roster** in private/records.json following the format of seed/records.json. See [API.md](API.md) for the fields. Use one Team lead per team and a unique email for each person. Keep admin addresses out of the roster. The application sends availability invitations to active judges and team leads, then booking confirmations to every assigned judge and team member. It does not send a broadcast just because records are imported.
5. Back up any existing database. For a new empty event run `npm run preflight`, check the admin count, then `npm run provision` and `npm run production`. Use npm.cmd on Windows PowerShell if needed. Authorization and real delivery still need a small controlled test with your provider, production proxy and organizer before the event.

## Updating an existing event

Keep the original private .env, APP_SECRET, roster, attachments and database. Stop the service, take a consistent backup, and update the application files separately. Edit the existing .env manually. Restart to apply administrator changes. Provision skips populated databases. It will not merge additional teams into an existing roster. The app remains one Node.js process with persistent local SQLite storage.

## Tested production settings

| Key | Event setting | How to choose it |
| --- | ---: | --- |
| MAIL_PROVIDER | resend | Keep Gmail for the separate local trial. |
| MAIL_DAILY_LIMIT | 25000 | Local send budget per UTC day. Include sign-in codes, invitations, confirmations, reminders, changes and resends. |
| MAIL_REQUESTS_PER_SECOND | 40 | Use only a rate your provider approves. Retries and receipt checks share it. |
| MAIL_WORKERS | 8 | Maximum parallel outbox jobs, 1 to 32. All workers still share one rate limit with sign-in codes. |
| AUTH_REQUESTS_PER_MINUTE | 6000 | Request and verification each have their own per-peer counter. Keep client rate limits at your reverse proxy. |

The small trial defaults remain in .env.example. If the new production keys are absent, the original single-admin configuration still works. Existing values in .env take precedence over defaults. Keep each setting only once.

The tested 50-admin, 500-judge, 2,000-participant layout uses 500 teams of four with one judge per team. One login each, availability invitations and confirmations cost **6,050 application sends**. One full reminder adds 2,500. At the 6,000-account profile, allow 14,260 sends before reminders or retries. Calendar provider updates are separate.

Codes expire five minutes after the server receives each request. For 2,550 logins at 3 sends/second, even ideal dispatch takes 850 seconds. Stagger sign-in groups if your rate is low. As a starting point, allow at least two minutes for inbox delay and typing and use no more than 180 times your available sends/second per five-minute group. Leave extra space for other messages and retries. Check provider logs and the Mail & activity page during the event.

## Repeat the offline checks

Run one command at a time on a suitable machine. These tests use temporary SQLite files, generated addresses, loopback HTTP and simulated upstreams. No private configuration is loaded. The largest burst requires more than 12,000 available file descriptors when both ends run on the same host.

```sh
npm test
node tests/event-load.js target fast 2550
node tests/event-load.js above paced 1000
node tests/event-login.js peak
node tests/event-load.js peak fast 6000
```

The final number bounds client HTTP sockets. Reduce it on smaller machines. Fast mode checks application logic with immediate provider responses. Paced mode exercises the real mail limiter and simulated 80 ms acknowledgements. The dedicated peak login run also polls for pending codes. A full run checks duplicate invites, role boundaries, stale booking rejection, schedule visibility, logout and database integrity. The peak burst also expects an HTTP 429 for the next request in the same minute. A slower machine may cross that minute before the check.

See [event-results](event-results/) for the recorded JSON summaries. These tests measure a specific workload. They do not guarantee external delivery, host throughput or the maximum number of persistent accounts.
