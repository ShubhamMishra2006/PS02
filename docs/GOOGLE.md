# Connect PS02 to Google on a Windows laptop

Use a **dedicated test Gmail account** with a working primary Calendar and permission to create Meet calls. In Calendar, try opening a new event and check that “Add Google Meet video conferencing” is available. You can discard that draft. A managed college account may need Workspace administrator approval.

Collect three different inboxes you control. The organizer signs in to Google and sends the trial messages. The judge and team leader only receive emails and enter their PS02 codes. They need no Google Cloud permissions. Use separate test accounts to avoid confusion from message grouping. No app password, SMTP setup, billing information or custom sending domain is used by the Gmail trial.

## 1 · Create the Google project

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) with the organizer. In the project picker choose **New project**, name it **TechFiesta PS02 Test**, create it and select it.
2. Open the [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) and click **Enable**. Open the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and enable it in the same project. Calendar creates the conference. The portal does not use a separate Google Meet API.
3. Open [Google Auth Platform → Branding](https://console.cloud.google.com/auth/branding). Choose **Get started** if shown. Set the app name, support email, audience and contact address. For personal Gmail select **External**. Finish setup.
4. Under [Audience](https://console.cloud.google.com/auth/audience) keep the app in **Testing**. In **Test users** add the organizer’s exact Gmail address and save. A managed organization may restrict external apps.
5. Under [Data Access](https://console.cloud.google.com/auth/scopes) choose **Add or remove scopes**. Select or manually add the following URLs. Update and save.

| Requested scope | Why |
| --- | --- |
| `https://www.googleapis.com/auth/calendar.events.owned` | Manage events on calendars owned by the organizer. Use a dedicated account because this permission extends beyond test events. |
| `https://www.googleapis.com/auth/gmail.send` | Send codes and notifications. The app does not request mailbox reading. |
| `https://www.googleapis.com/auth/userinfo.email` | Check that the verified Google email matches ADMIN_EMAIL. |

## 2 · Create the Web client

1. In [Clients](https://console.cloud.google.com/auth/clients) choose **Create client**. Select **Web application** even though you are using a laptop. Use a recognizable label such as **PS02 local**.
2. In **Authorized redirect URIs** click **Add URI** and enter this exact value. Keep the IP, port, path and lack of a trailing slash. The browser JavaScript origins field can stay empty.

```text
http://127.0.0.1:3002/api/schedule/callback
```

3. Create the client. Download the JSON when shown and save it in the extracted project as **private/google.json**. Turn on file name extensions in Windows Explorer so it does not become **google.json.json**. Never put it in **frontend** or upload it to a repository. If you add a redirect later, download the updated client file. If the secret is no longer available, create a fresh test client.
4. Stop any running PS02 server with **Ctrl+C**. In the VS Code terminal run `npm.cmd run setup`. It creates a private **.env** with a generated APP_SECRET and preserves an existing one. Edit the values after the first three equals signs with real addresses. The descriptions below are placeholders.

```dotenv
ADMIN_EMAIL=<organizer Gmail used in Google Cloud>
JUDGE_EMAIL=<second test inbox>
TEAM_EMAIL=<third test inbox>
```

Leave `MAIL_PROVIDER=gmail`, `PORT=3002`, `GOOGLE_CALENDAR_ID=primary` and the generated secret unchanged. Leave GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET blank when using private/google.json. Check there are no conflicting Windows environment variables. Save **.env**.

## 3 · Authorize locally

- Run `npm.cmd run check`. It reads the configuration offline. A pass here says nothing about access to the Google account.
- Run `npm.cmd run connect`. Open the **one-use link printed by VS Code** on this laptop within 10 minutes. Keep the terminal running. Select the organizer account. Verify the client and requested permissions are your test project. Grant all three permissions only if you recognize the app. If Google or your institution blocks access, check the test user and policy.
- Wait for **PS02 organizer connected** in the browser and for the terminal prompt to return. The credential is encrypted in the local test database. Keep APP_SECRET private and unchanged. External apps in Testing may need authorization again after seven days. Run connect again with the server stopped.

## 4 · Run the real acceptance exercise

Run `npm.cmd run trial`. No portal process should be using port 3002. Read the consent text. Typing **RUN PS02** authorizes actual messages and actual test events. Keep the process running until cleanup finishes.

1. Enter the admin code in your local terminal. Never send it in chat or include terminal history in screenshots. A guest-free event is created, moved, checked and removed.
2. The organizer sends two personalized forms. The tool requests the judge and team codes sequentially. Enter each code from the matching test inbox within five minutes. The tool submits two time choices per role through the same API as the website.
3. Look in the organizer calendar two days ahead, between 10 and 11 am IST. Confirm the booking has two guest addresses and a Meet link. Compare the link in the judge and leader emails. Look at the invitations and reminder in both inboxes. Google may ask an invitee to accept before adding the event to their calendar.
4. Press Enter in VS Code to move the call and cancel it. The tool checks the event ID, new time and original Meet link, reads Google again, then cancels the event and removes the local join link. Check updates, the second reminder and cancellations. Answer **YES** only if both recipients received the expected messages. Otherwise press Enter to record a pending result.
5. A successful new run normally submits **15 application emails** including three codes, two forms, two confirmations, four accelerated reminders, two changes and two cancellations. Additional Google Calendar invitations and updates can also arrive. The reminder lead is intentionally 4,320 minutes to trigger both reminders during this short test.
6. Inspect **ps02-result.json** in the project root. A complete run records `workflow = passed`, `recipientConfirmation = operator confirmed` and `cancelled = true`. Only the sanitized file is needed for review. A cancelled test leaves a history entry with no active join button.

## 5 · Open the working website

Run `npm.cmd run live`, then visit [the test portal](http://127.0.0.1:3002/). The test roster is one organizer, one judge and one team leader. Use separate browser profiles if viewing several roles at once. Sign in with the real inbox codes. Open **Admin → Calendar → Live checks** for a private Meet test and code receipt status. The links in test emails refer to this laptop. Open them here while the server is running. A different device needs its own reachable HTTPS deployment.

To rehearse manually, create another future window, invite the two recipients, save both forms, review a common slot and confirm. Check the booking and link on all three calendars. Reschedule and cancel when finished. A new meeting in the same round requires the old one to be cancelled first. Keep this local trial under the provider's limits.

## Recovery

| Symptom | Next check |
| --- | --- |
| Address in use | Stop **start**, **live**, **connect** or **trial** in the other terminal. Only one uses the port at a time. |
| redirect_uri_mismatch | Check the Web client’s redirect URI, project and updated JSON. Google settings can take time to propagate. |
| Access denied or wrong account | Check Audience → Test users and the exact organizer address. Reconnect using the main address instead of an alias. |
| Missing or expired access | Enable both APIs, verify scopes and reconnect. A sent code may be grouped in Inbox, All Mail or Sent. Check spam and the local quota before requesting a new one. |
| Pending or Failed | Keep the server on. Inspect Calendar and Mail & activity. Review Google and Sent before retrying failed items. A provider may have accepted a request even when the response was lost. |
| Discrepancy | Compare the external event and guests with the reviewed booking. Retry after correcting the source or deliberately restore the portal details. If Google permanently removed an event, cancel the local record, confirm cleanup, then rebook. |
| Trial stopped unexpectedly | Run live with the same settings. Check the organizer calendar for any remaining private test or invited event. Cancel the relevant test booking, resolve failed jobs and inspect the test calendar before repeating. |

To retire the test, cancel outstanding appointments first and remove the app’s access in [Google Account connections](https://myaccount.google.com/connections). Keep the test database and credentials private. Changing addresses, client ID, calendar, provider or APP_SECRET selects a separate trial database.

## Official references

[Google OAuth for web applications](https://developers.google.com/identity/protocols/oauth2/web-server) · [Refresh token expiry](https://developers.google.com/identity/protocols/oauth2#expiration) · [Create Calendar events with Meet](https://developers.google.com/workspace/calendar/api/guides/create-events) · [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth) · [Gmail send](https://developers.google.com/workspace/gmail/api/guides/sending) · [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
