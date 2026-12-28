# Progress

This file is public. Never write real names, balances or personal details here.
The full spec (`PROMPT.md`) and `design-reference/` stay on the owner's computer only.

## Done
**Stage 1:** design tokens, five tabs, first-run setup, four accounts, app lock, backup and restore,
offline use, "New version ready", light and dark, calendar-file test, automatic publishing.
Owner's phone test passed: Home Screen install, lock, offline, look, and backup then restore.

**Stage 2:** single and bulk add with review, categories, tags, remembered tags and first guesses, one-tap shortcuts,
monthly repeats ("Did this go through?"), edit, delete, undo, search and filters, money in, payday split,
transfers (two amounts between currencies), balance correction, spending bars on Home. Database version 2.

## Next
1. Learn from the phone test of stage 2.
2. **Stage 3:** budget, safe to spend today, category limits, month end, subscriptions, recurring bills, calendar, Sunday check-in.

## Decisions
- Balances are never stored: starting balance plus the `postings` of every entry (`src/domain/accounts.ts`).
- Setup asks what was already spent in the first month. The monthly budget includes rent and subscriptions.
- Purchases from Saving count in the budget, with a switch to leave one out.
- Paybacks go to Saving; offer a transfer back when Spending runs low.
- Written-off money becomes own cost on the day it is written off.
- Shop refunds go back to the account that paid, lower that purchase's cost, and are not income.
- A day with nothing logged is not a no-spend day until confirmed.
- Over budget: show the monthly overspend, not only zero.
- "Treat" is an extra mark besides need/want. Time of day uses morning, afternoon, evening, night.
- An unpaid bill remainder moves to the next bill as one line; the old bill shows "carried over".
- "Set aside for bills" is a label on Spending, not an account.
- Entries dated before setup: ask whether the starting balance already included them.
- Backups leave out the passcode. Device-only facts live in the `device` table.
- `1.250` and `1,250` mean one thousand two hundred and fifty; every field shows how it was read.
- Screens without an assigned colour mix use Sunset.
- Tap areas are at least 44px.

- Calendar files: open the `.ics` directly (`openFile`). Confirmed on the phone; the share sheet is not used for reminders.
- Remembered tags are read from the latest purchase with the same note, so there is no separate list to go stale.
- An entry dated before setup is assumed to be inside the starting balance; it shows this and can be switched.
- Such entries are also inside the "already spent" setup figure when there is one, so they are not counted twice.
- A shop refund is stored on its purchase (`refundCents`), not as a separate entry.
- A confirmed repeat is dated on its due day; `confirmedOn` holds the day it was confirmed (needed for safe to spend).
- "Mom" in a typed line means she pays, except after "for", "to", "with" or "and".

## Rules for changes
- Never edit a published database version: add a new `.version(n)` with an upgrade in `src/db.ts`,
  raise `SCHEMA_VERSION`, and make `parseBackup` accept older backups.
- The content policy in `vite.config.ts` blocks all outside requests. Keep it.
- Raise the version in `package.json` with every release.
