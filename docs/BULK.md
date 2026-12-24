# Bulk rescheduling and cancellation

## Start or upgrade

Extract to a separate folder. Use Node.js 24 and run `npm.cmd start` for the demo. A fresh demo has suggested times. Confirm bookings in **Schedule** to make them appear in the calendar.

For an existing installation, stop the old server, back up its full database folder and keep the original private configuration, organizer credentials and APP_SECRET. Use the same database path and configuration with the new code. On first startup migration 012 adds fields for private dates and cancellation reasons, plus a table to order Google updates. Check existing bookings before making changes. Never publish a configured copy. The included ZIP has no live credentials or database.

## Use the admin calendar

1. Open **Calendar** and filter by round, status or search. In List, Day or Week, tick individual meetings or choose **Select all**. Only future Scheduled bookings already synced or simulated in that view are eligible. Switching views, filters or dates or refreshing clears selection.
2. Choose **Reschedule**. Move all the selected bookings earlier or later by whole minutes or hours. **New date** puts them on a single IST date at their original local clock times. Each keeps its duration. For a multi-day schedule, use a shift of 24 hours to move each meeting forward by one day.
3. Alternatively choose **Cancel bookings** and enter one public reason for the group, up to 500 characters on one line. Everyone on the affected bookings will see this text. Leave private information out.
4. Choose **Preview changes**. Check teams, judges, old and new times, cancellation reason and email count. The count includes one application notification per attendee per booking. Google guest updates are separate. Edit the proposal or go back to leave bookings unchanged.
5. Confirm only after checking the full list. If a time was never offered or a response is missing, confirm it directly with the affected teams and judges first, then tick the confirmation box. A private time added by a move stays off public preference forms.
6. Check **Calendar → Details** and **Mail & activity**. Judges and teams can refresh or reopen their calendars to see the new time or cancellation reason. A cancelled meeting stays in history without a Join Meet link. The prior individual actions remain available.

## What the portal checks

A meeting that has started, changed or lost its synced status requires a new selection. The server checks team and judge overlaps, buffers, earlier times still reserved during Calendar sync, collisions inside the selection, changed judge assignments and submitted availability. Unselected offered slots in an existing response are blocked. If even one meeting conflicts, the whole selection stays unchanged. The app checks its own bookings and responses. It does not read external calendars for other commitments.

Preview does not write. Confirmation rechecks the selection, administrator session, revisions and conflicts in one SQLite transaction. If two admins confirm the same bookings, the second must refresh. An initial booking batch remains limited to 100. Bulk changes were tested with 2,100 existing bookings together.

## Calendar and mail

The local change commits as a group. Google and email delivery run in the background and can finish independently. Keep the server running. A move updates the original event without requesting a new conference. Join links stay hidden until synchronization succeeds. A missing, changed or failed original conference needs review. A move into a time being freed by another booking waits until that earlier Google update succeeds. Old times remain reserved until Google confirms the change.

If a sync fails, inspect the event and open **Calendar → Sync issues → Details**. Correct the cause and retry the failed booking. A successful retry releases dependent moves. Check **Mail & activity** separately for failed messages. Verify ambiguous deliveries before retrying.

## Test evidence

See [bulk-results](bulk-results/) for the measured runs, automated checks, browser checks, upgrade and file comparison. Use a disposable copy with no real configuration. The following tests use local HTTP, generated data and simulated providers. Run each command separately.

```text
npm.cmd test
node tests/portal-load.js 3010 --bulk
node tests/portal-load.js 1000 --stagger --bulk
```

Each run includes 210 admins, 700 judges and 2,100 teams with four accounts each. A full cycle counts 9,310 codes, 2,800 invitations, 10,500 confirmations, 10,500 move notices and 10,500 cancellations. The test fixture permits 50,000 sends. The event preset stays at 25,000 per UTC day. Plan for 43,610 application sends if that whole sequence happens on one day, plus any reminders and retries. Spread work across days or confirm sufficient provider capacity and adjust the app budget accordingly. The single-wave test raises the peer limit to 10,000. The staggered test uses 6,000 and separates two login groups by 61 seconds.

See [GOOGLE.md](GOOGLE.md) for the three-inbox laptop trial and [CAPACITY.md](CAPACITY.md) for event setup. The laptop trial has one team. You can verify both actions there by selecting that booking, moving it, checking the same Google event and Meet link, then cancelling it. Use the demo for multiple selections. Real mail delivery, Google quotas and hosting capacity require separate verification.
