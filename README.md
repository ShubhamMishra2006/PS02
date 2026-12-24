# TechFiesta ’27 · PS02 · Meeting scheduling

Standalone Node.js 24 project for Admin, Judge and Team. Start with [the slot update guide](docs/SLOT-UPDATES.md). The earlier runbook illustrates the original screens. The original seven-page specification is in **docs/Requirements.pdf**. This release keeps the approved animation, role pages and domain artwork. The portal footers have no motion toggle. Your operating system’s reduced-motion setting still works.

For multiple admins and large email volumes, start with [the event setup and capacity tests](docs/CAPACITY.md). Use `node tools/setup.js event` in a fresh production copy.

## Move or cancel several bookings

In **Admin → Calendar**, select upcoming bookings or **Select all** in the current view. Choose **Reschedule** or **Cancel bookings**, review the preview and confirm. To see the controls in a fresh demo, confirm at least one suggested booking under **Schedule** first.

Read [Bulk calendar actions](docs/BULK.md) for upgrade steps, conflict checks, Calendar retries and load results. The [latest test records](docs/bulk-results/) use synthetic users and simulated providers.

## Check the new form alerts

The admin tabs sit below the logo, account and sign-out controls. In the demo, **Live checks** stays hidden as before. In the Google trial or event, it appears beside **Slot update requests**.

1. As admin, open **Responses → + Preference form** and create a new form. Click **Send forms → Queue emails**. Creating a form on its own does not raise an alert.
2. Use separate browser profiles for the judge and team accounts. A number appears on **Slot booking** or **Preferred slot** and on the matching calendar button. Open pages refresh the number about every 12 to 16 seconds. Click the number to open the form due first.
3. Select slots, preview and submit. A team member can see the count but only the leader can submit for the team. The count falls for everyone on that team after the leader submits. A reminder for the same form adds no extra count. Closed forms and submitted forms do not count. Admin approval for a revision is still handled separately.

The badge means the invitation or reminder was queued for the portal. Check **Mail & activity** separately for delivery status. The earlier form alert test records are under [docs/portal-results](docs/portal-results/). The slot-results folder holds the earlier release measurements.

## First launch in Windows VS Code

1. Extract the ZIP. Open the folder **TechFiesta-PS02** containing **package.json** in VS Code. Choose **Terminal → New Terminal**.
2. Install [Node.js 24 LTS](https://nodejs.org/en/download) with npm if needed. Reopen VS Code after installation. This project uses Node's built-in HTTP, test and SQLite modules. There are no npm packages to install.
3. Run these commands in PowerShell, one line at a time.

```powershell
node --version
npm.cmd test
npm.cmd run demo
npm.cmd start
```

Open [the demo](http://127.0.0.1:3002/) while the terminal stays running. **start** serves the interactive demo. **demo** rehearses the HTTP workflow on a temporary database and then exits. On macOS or Linux use `npm` in place of `npm.cmd`. Use **Ctrl+C** before switching modes. If PowerShell reports that a script is blocked, use `npm.cmd` as written.

## Demo walkthrough

Pick a role. Click **Use demo email**, **Send verification code**, **Use code**, then **Verify and sign in**. Sign out between roles or use separate browser profiles. **Sign-in help** has four sample domain judges. The demo makes no outbound provider calls. Its sign-in codes appear on the page, and it never issues a real meeting URL.

| Role | What to try |
| --- | --- |
| Admin | Open Responses. Check missing responses, queue invitations and reminders. Review the suggested schedule, select a valid alternative and confirm the chosen rows. Inspect Calendar and Mail & activity. |
| Judge | Open Slot booking, select available times, preview and submit. Request approval to revise. Open the meeting, team and supporting files. Mark completed or absent in the demo. |
| Team | Open Preferred slot as the leader. Select times in priority order, preview and submit with an optional note. A team member can read their own calendar and cannot submit the form. |

A fresh demo has 10 judges including one inactive judge, 15 teams, 24 invitation recipients and 12 future slots. Team 02 uses a panel. Team 03 needs manual confirmation. Team 07 illustrates conflicting choices. Some teams lack assignments. Demo edits persist. To refresh expired sample dates, stop the demo and move only `var/demo-v2.sqlite` and any matching `-wal` and `-shm` files to a backup folder. Restart the demo.

## Real Google Calendar, Meet and Gmail on this laptop

Read [the Google setup](docs/GOOGLE.md) before running the trial. You need three different inboxes that you control. Use a dedicated organizer Gmail account with Calendar and Meet. One Google Web client supports the calendar and Gmail sender. The other two inboxes receive judge and team messages.

1. Stop the demo. Run `npm.cmd run setup` once. Open the new **.env** file. Fill only **ADMIN_EMAIL**, **JUDGE_EMAIL**, **TEAM_EMAIL**. Keep **APP_SECRET** unchanged. Put your downloaded Web client JSON in **private/google.json**.
2. Register the exact redirect URI `http://127.0.0.1:3002/api/schedule/callback`. Use the same laptop throughout.
3. Run these commands separately. Let each command exit before continuing.

```powershell
npm.cmd run check
npm.cmd run connect
npm.cmd run trial
npm.cmd run live
```

**check** validates the local settings offline. **connect** prints a one-use private link. Open it in the browser and authorize the organizer. **trial** starts its own temporary server. Only type **RUN PS02** if you approve real emails, invitations, meeting changes and cancellations to the three test accounts. The script asks for each code locally. Follow the prompts and inspect the inboxes and Calendar before confirming receipt. **live** starts the interactive test portal at [127.0.0.1:3002](http://127.0.0.1:3002/). It persists the local test data separately from the demo. Local portal links work on this laptop while the server is running.

Check **ps02-result.json** for workflow, recipient confirmation and cancellation. Review its contents before sharing. Keep **.env**, the Google client, one-time URLs, codes, keys, databases, personal data and meeting links private. Never upload your configured working folder. The download is a clean package.

## Tests and deployment

| PowerShell command | Purpose |
| --- | --- |
| `npm.cmd test` | Automated offline tests, including simulated Google APIs and provider failures |
| `npm.cmd run smoke` | Start the demo on a temporary port and check its responses. Uses the Windows batch launcher on Windows |
| `npm.cmd run panels` | Exercise 500 independent judge and team pairs, 500 bookings and 1,000 private reads |
| `npm.cmd run load -- 1000` | Send 19 synchronized HTTP waves to a disposable server with 1,000 virtual judges |
| `npm.cmd run sustain -- 1000 180 5` | Keep 1,000 judge sessions and event streams open for three minutes with one action per five seconds per user |

Run large tests separately on a machine with enough open sockets and memory. These programs use disposable loopback data without contacting email or Calendar providers. On a small laptop try `npm.cmd run load -- 50` first. Real delivery throughput depends on quota, network and hosting.

- [Coverage and measured results](docs/Acceptance.md) distinguish tested behavior from real provider checks still required.
- [Deployment and roster](docs/DEPLOYMENT.md) describe production configuration, backups, initial import, scale limits and recovery.
- [API](docs/API.md) includes the HTTP routes. [Editable diagrams](docs/DIAGRAMS.md) document login, entities and booking decisions. Rendered guide pages are under **docs/diagrams**.
- **frontend/** contains the login, workspace and role-specific screens. **server.js** and **backend/** serve these pages and the API. **migrations/** holds SQL. **seed/** holds fictional records. **tests/** and **tools/** include the exercises. **.env.example** is a template.
- The Windows batch launchers cover setup, checking, demo and live portal startup. Use the terminal for Google connection and the guided test.

A working local demo alone does not establish live acceptance. The real Google test, mailbox inspection, Windows and target-host checks remain necessary.
