# API and upstream integration

Use the same origin as the web app. Send JSON objects on POST with Content-Type application/json and X-Portal set to 1. Keep the session cookie from verification. The app checks the Origin header when supplied. Errors return a JSON error field. The main status codes are 400 for rejected inputs, 401 for expired or missing credentials, 403 for insufficient permissions, 404 for unavailable resources, 409 for conflicts and 429 for throttling.

| Method | Route | Action |
| --- | --- | --- |
| GET | /api/health, /api/me | Check database, identity and enabled modules |
| POST | /api/auth/request | Send role and registered email. The reply contains a challenge ID, wait and expiry |
| POST | /api/auth/status | When request returns pending, poll with the challenge id until delivery is acknowledged or fails |
| POST | /api/auth/verify | Send id and a six-digit code string. The response sets an HttpOnly cookie |
| POST | /api/logout | Send an empty object to revoke the session |
| GET | /api/judge/teams, /api/judge/teams/1 | Current assignments or a scoped team profile |
| GET | /api/judge/files/1, /api/judge/events | Protected attachment or live refresh signal |
| GET | /api/schedule/overview?window=1 | Current windows, own responses, scoped bookings and role-specific data |
| POST | /api/schedule/window | Name, round, first and last date, daily start and end, minutes, buffer, deadline and reminder |
| POST | /api/schedule/respond | Send window, notes and an ordered slots array with id and preferred boolean |
| POST | /api/schedule/invite | Send window and action invite or remind |
| GET | /api/schedule/plan?window=1&edit=0 | Per-team valid choices, suggestions, blockers and review stamps. Supply meeting ID for edit |
| POST | /api/schedule/book | Send window, edit, confirm true, rows of team, slot, stamp and manual boolean |
| POST | /api/schedule/change | Send meeting id, revision and action cancel, check, restore, retry, Completed or Team absent |
| GET | /api/schedule/log | Recent audit and email jobs. Supply before for earlier jobs |
| POST | /api/schedule/retry | Retry a failed mail job with its id |
| POST / GET | /api/schedule/connect and /api/schedule/callback | Start admin OAuth and return to the same session |
| POST | /api/checks/delivery | Admin only. Gmail acceptance or latest Resend event for the session’s admin code |
| GET | /api/schedule/status | Admin Calendar connection status |
| POST | /api/schedule/probe | Admin private event check with confirm set to true. No guests. |

## Local authorization

In the Gmail trial, run the connect CLI before the first portal login. It starts a temporary loopback server with a one-use organizer link and a ten-minute state bound to that authorization. It handles the same callback path as the signed-in portal, then shuts down. Only the admin can start the in-app flow. Real invite links use the window identifier and require the recipient's own sign-in. The server derives identity from the session.

## Event-system handoff

Use the included fixture as the shape of a one-time import, with complete judges, problems, teams and assignments arrays. Prepare a private SEED_PATH outside the web root with approved test records. Run npm run provision explicitly against a new empty database. Demo-only seed assignments are trusted and bypass the normal email workflow. Check eligibility and unique judge/team pairs before importing. For ongoing updates implement synchronization keyed on external_judge_id and external_team_id. Preserve internal IDs and remove obsolete access through the application’s assignment rules. Profiles join teams to problems. Only verification flags belong in the portal.

Each team must have one member with role Team lead. Each registered member email must be unique. Use separate judge, member and admin email addresses. Match the exact domains or use DOMAIN_RULES in .env for directional additional compatibility, for example {"Healthcare":["FinTech"]}. Prepare pre-rendered PNG slides in filename order and label files as ppt, preview or file. The portal does not convert uploads. Use regular files with safe unique names and no symlinks. For 10 or more slides, use zero-padded file numbers. Project URLs must be HTTPS.

A session expires in eight hours. OTP codes expire in five minutes, permit five attempts and become invalid after resend. A pending resend waits five seconds in the demo or 30 seconds in live mode. The production cookie is Secure. The local trial has a separate loopback cookie. The app does not return live codes. Restrict any deployment to HTTPS and keep backup copies, environment files and the database private.

Runnable examples of request bodies, conflict responses and permissions are in tests/ and tools/demo.js. Registration, payments, file uploads, judge editing, shortlisting and result publishing remain upstream.
