# Progress

This file is public. Never write real names, balances or personal details here.
The full spec (`PROMPT.md`) and `design-reference/` stay on the owner's computer only.

## Done
**Stage 1:** design tokens, five tabs, first-run setup, four accounts, app lock, backup and restore,
offline use, "New version ready", light and dark, calendar-file test, automatic publishing.

## Next
1. Learn from the phone test: which calendar way works (Settings → Calendar test), the look of the status bar.
2. **Stage 2:** single and bulk add, categories, tags, remembered tags, repeats, edit/delete/undo/search,
   money in, transfers, balance correction.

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

## Rules for changes
- Never edit a published database version: add a new `.version(n)` with an upgrade in `src/db.ts`,
  raise `SCHEMA_VERSION`, and make `parseBackup` accept older backups.
- The content policy in `vite.config.ts` blocks all outside requests. Keep it.
- Raise the version in `package.json` with every release.
