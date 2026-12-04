# Incident: one Disconnect killed every Google connection (2026-12-04)

## What happened
At 02:44 he pressed Disconnect on the Gmail + Calendar block, then ticked every product and pressed SAVE once.
Gmail + Calendar came back NOT CONNECTED (needed a second press) and, worse, five other connections died silently:

| Connection | State before | State after |
| --- | --- | --- |
| Gmail + Calendar | connected | reconnected by hand at 00:46 |
| YouTube | read | reconnected at 00:45 while raising it to write |
| Sheets, Docs, Tasks, Analytics | connected since Dec 3 | dead, still shown CONNECTED |
| Google Drive | connected | dead, still shown connected |

## Root cause (Google's own rule, not a JARVIS bug in isolation)
Revoking one token cancels every token the Cloud project holds for that account:

> Key Point: Revocation removes all OAuth 2.0 scopes previously granted to a project, invalidating any issued
> access or refresh tokens for all clients registered under that project.
> https://developers.google.com/identity/protocols/oauth2/native-app

So `POST https://oauth2.googleapis.com/revoke` on the Gmail/Calendar refresh token invalidated the refresh tokens of
all five product connections and of Drive. Each dead connection still carried `ct` in Mongo, so `gwProductsStatus`
reported CONNECTED. The first real API call returned `invalid_grant`; the code then deleted the record, which is why
the rows flipped to NOT CONNECTED one by one during the verification run.

The second half of the bug: SAVE only requested consent for rows whose stored state said "off" or whose level changed.
The dead-but-marked-connected rows were therefore never re-consented, so the user saw a single press that appeared to
work while four products stayed broken.

## The fix (commits d02ba93 and 231f6f3)
1. One checklist, one SAVE, one consent: Drive, Gmail + Calendar, Sheets, Docs, Tasks, Analytics and YouTube in one
   list, each with its level. Gmail + Calendar is one row (the four approved scopes cover both; there is no approved
   calendar-only read scope, so splitting it would need a NEW Google scope).
2. A disconnect never calls Google's revoke endpoint while ANY other Google connection still lives (products,
   Gmail + Calendar, or Drive). It deletes the local copy only. Revocation happens only when the last one goes.
3. `gw_probe` (CHECK EVERY ROW NOW, and automatic after every connect) refreshes each row against Google's token
   endpoint, reports the exact error, and switches off a row Google no longer accepts. No row can sit there marked
   CONNECTED while dead.
4. A grant that returns less than asked is recorded and shown as STEP 2 OF 2 with the rows still missing and one
   button to request exactly those.
5. A READ ONLY Gmail + Calendar connection refuses to send or trash instead of failing at Google.

## Rules this adds to the product
- A stored connection is never proof of a live one: the screen must be able to probe it.
- Disconnecting one product is never allowed to silently change another product's state.
- When Google grants less than requested, that is shown as an explicit step, never as a silent gap.

## Verified
- Live verification 2026-12-04 02:49 UTC+2, before the fix: YouTube PASS (channel "DCMS Pro - The Diving Centers
  Management System", id UCTeGc5TBhf9nEGrhGn8-PyQ, write level, nothing published); Sheets/Docs/Tasks/Analytics FAIL
  with `invalid_grant`; Gmail + Calendar live (real calendar read returned 0 events); Drive dead on first use.
- After the fix: 642 tests green twice, deployed 231f6f3, screen checked live (Drive row, warning, 7-row checklist,
  CHECK EVERY ROW NOW returning gmailcal live / youtube live / four not connected).
- Still pending his single press: re-consent Sheets, Docs, Tasks, Analytics, Drive in one consent, then the full
  re-verification and one PRIVATE upload test.
