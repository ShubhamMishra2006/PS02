# PS02 deployment and operations

## Boundaries

The release runs as a single Node 24 process with SQLite in WAL mode. HTTP, the scheduling worker, the message queue and live streams share this process. Keep it running so reminders and pending sync jobs progress. Use a persistent host and a local disk. Do not put SQLite on shared network storage or run multiple app instances against the file. Keep the demo and three-inbox trial on loopback.

## Prepare a separate production installation

1. Use a clean extract and separate Google project, credentials and data directory. Set up the event's HTTPS origin and reverse proxy. Restrict the upstream port to the proxy. Preserve the Host and Origin headers and use TLS. Allow streaming for `/api/judge/events`, disable buffering there and set idle timeouts above 75 seconds. Rate-limit at the proxy by actual client IP. The application sees its peer and disregards forwarded IPs.
2. Configure production from **.env.example** in a private **.env** or through host secrets. Use `npm run setup` for a new secret in a clean folder. Never upload this file. Do not reuse test access. Required values follow.

| Variable | Value |
| --- | --- |
| APP_ORIGIN | Exact HTTPS origin without a path or trailing slash |
| ADMIN_EMAIL | Authorized admin inbox, distinct from all roster accounts |
| APP_SECRET | Random deployment-specific value. Keep a separate protected backup. |
| MAIL_PROVIDER | `resend` for production |
| MAIL_FROM, RESEND_API_KEY | Sender address from a verified domain and dedicated key. A sending-only key may not read delivery status. |
| MAIL_DAILY_LIMIT, MAIL_REQUESTS_PER_SECOND | Approved quota and rate. The sample 100/day and 3/s are for a small trial. |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | Production Web client settings. Register APP_ORIGIN followed by `/api/schedule/callback` in the OAuth client. |
| GOOGLE_CALENDAR_ID | `primary` or ID of an organizer-owned event calendar with Meet access |
| PORT, HOST | Default 3002 on 127.0.0.1 on a native host. Compose overrides the internal port. |
| DB_PATH, SEED_PATH, FILE_ROOT | Writable persistent database and private read-only roster and attachments |

3. Enable [Calendar](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) and configure the [Google Web client](https://console.cloud.google.com/auth/clients). Production uses calendar.events.owned only. Have the eligible event organizer authorize it. Complete any required project publishing and consent verification before the event. For production mail follow [Resend’s domain guide](https://resend.com/docs/dashboard/domains/introduction). Confirm actual quota and delivery with the sender before announcing a login time.
4. Copy the approved roster to **private/records.json**. Follow the structure in **seed/records.json** and [API.md](API.md). Preserve external identifiers, one unique real email per person, one Team lead per team, active judges, verified registrations/payments and valid domain assignments. Place referenced files directly in **private/files/** using safe unique filenames. No symlinks. Supply pre-rendered slides separately when desired. Do not use sample addresses. This is a one-time import into an empty DB. The package contains no continuous production data feed.
5. Run `npm run preflight`, then `npm run provision` and `npm run production`. Provision runs migrations and imports the roster only when empty. Startup reapplies outstanding migrations. Preflight is offline and checks configuration. Check `/api/health` and ensure `/api/me` reports both demo and local false. Sign in to the HTTPS portal as admin using the email code. Open Live checks, connect the intended Google organizer, test a private Meet and verify removal. Check receipt separately in your provider. Use only authorized test participants for staging.

## Docker option

Use a clean production folder with no test secrets. The image runs as an unprivileged user. The compose file mounts **private/** read-only and stores the database in a named volume. Ensure UID 1000 can read the roster and files. A sample sequence from the project root follows.

```sh
npm run preflight
docker compose config --quiet
docker compose build
docker compose run --rm portal node server.js --production --seed
docker compose up -d --wait
docker compose ps
```

Expose only the HTTPS frontend through a reverse proxy to 127.0.0.1:3002. The container listens on port 3000 internally. Do not delete the volume while updating. A manually triggered workflow under **.github/workflows** checks Windows plus Docker in a separate CI environment. No CI or Docker result is assumed.

## Capacity and recovery

- Local load tests use emulated upstream services. A thousand simulated logins cannot establish delivery speed at Google or Resend. For 1,000 codes in five minutes the theoretical minimum is 3.34 accepted sends per second before network delay, retries, other messages or time to enter the code. At 3/s, the last codes could already be expired. Stagger sign-ins, reserve provider capacity above this minimum and load-test your host. Budget for member counts, reminders and changes as well as codes. Quotas count application sends per UTC day. Monitor actual provider metrics separately.
- Test an equivalent staging host with the actual reverse proxy and realistic concurrent traffic. Monitor p95/p99, CPU, memory, open sockets, WAL size, job age, rejected codes, Calendar latency, calendar capacity and delivery rates. Configure at least several thousand file descriptors. A process pause longer than the client's timeout can still interrupt streams. The browser reconnects automatically and rechecks authorization.
- **Calendar** shows Pending, Synced, Failed or Discrepancy independent of mail. Review time, participants and external edits before a retry. A move holds the old time until Google confirms the change. Cancellation hides the URL immediately and keeps the slot reserved until sync succeeds. Provider deletion is treated as complete if the event is already absent. Scheduled events are rechecked periodically, and admins can request a check.
- Use **Mail & activity** to retry failed delivery after checking the sender, quota and recipient history. Gmail requests interrupted after acceptance can have an uncertain result. Check Sent before retrying. Application notices and Google's own calendar updates are separate messages.
- Back up the DB via a consistent SQLite backup or stop the service and back up the entire data directory, private files and separately secured APP_SECRET. Test restoration on isolated infrastructure with mail disabled. Never log codes, cookies, OAuth callback URLs, Meet links, private notes or keys. Redact query strings in access logs. Revoke obsolete access and apply the event's data retention policy.
- Stop and investigate any live test mismatch. Review access permissions and external event state before resuming traffic. Never use the demonstration as a production fallback.
