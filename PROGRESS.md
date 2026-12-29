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

Owner's phone test passed.

**Stage 3 (0.3.0):** "Mom owes" next to need/want, safe to spend today, budget and category limits, month end,
subscriptions with free trials, repeats every few weeks, months or years, calendar reminders, calendar, Sunday check-in.
Database version 3. Owner's phone test passed: update kept the balances, calendar reminders work.

**Stage 4 (0.4.0):** Mom's list and bill (image, PDF, text), partial paybacks, leftovers carried over, write-offs,
friends, loans, debts, reminders, and who owes what on Home. Database version 4. Owner's phone test passed: the bill
shares as an image and as a PDF.

**Stage 5 (0.5.0):** pattern screens (overview, when, where, worth it, triggers, forecast, monthly story as image or PDF),
exam weeks, one-tap tags on recent purchases. Database version 5. Owner's phone test passed.

**Stage 6 (0.6.0):** what if, goals, 48-hour wish list, five challenges, ten lessons. Database version 6. Owner's phone
test passed.

**Stage 7 (0.7.0):** trips with their own budget and equal splits, make it last, big costs, gifts and birthdays, flat share,
beauty budget, cost per use, selling, returns and warranties, student discounts. Database version 7. Owner's phone test
passed.

**Stage 8 (1.0.0):** month report as PDF, CSV of every entry, text size setting, VoiceOver focus on each new screen's title,
contrast and label fixes, clearer empty states, and `src/rules.test.ts`, which checks every money rule with hundreds of random
actions and undos. No database change. Owner's phone test passed.

## Next
All planned stages are done. Nothing is open.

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
- Subscriptions are repeats with `subscription: true`; a year is 12 months. A trial's first charge is on the day it ends.
- "Still using it?" is not asked during a free trial.
- A big day costs at least twice a usual spending day (middle one of the last 90 days), after 5 spending days.
- Week and calendar totals leave out bills. Weeks start on Monday; the Sunday check-in can still be done on Monday.
- Month end keeps back money for last month's unconfirmed bills. While it waits for an answer, the "Spending is lower
  than your budget" warning is hidden, because it suggests the opposite move.
- The calendar test screen is gone; real reminders replaced it.
- A bill stores no amounts. Its lines are the purchases with its `billId`, plus what is left on bills whose `carriedTo`
  points at it, so changing a purchase changes its bill.
- Payments and write-offs are entries with `settles` (a bill or an entry id). They can't be more than what is open.
- A purchase, loan or debt with payments can't be deleted until those payments are.
- The PDF pages are pictures (`src/pdf.ts`), which avoids a PDF library. Text in the PDF can't be selected.
- Bill files are made before the tap, because iPhones only open the share sheet straight after one.
- People are matched by name, ignoring capitals and extra spaces.
- Patterns use own cost over the last 90 days (or since setup), one currency at a time, without bills. "Where it goes" and
  the monthly story include bills.
- Every pattern needs at least 10 matching purchases, and enough days; otherwise it says what is missing (`Locked`).
- A month that is still going is compared with the same days of the month before. The setup month is never compared.
- Leaks and "try this week" never point at purchases marked as a need.
- The forecast uses the everyday pace of the last 28 days, plus bills still to come.
- `src/picture.ts` draws both the bill and the story.
- A goal's saved money is only a label (`savedCents`). Labels can never be raised above what Saving holds; if money leaves
  Saving later, the goals screen says how much is too much.
- What if never suggests halving a need. A purchase that fits two ideas counts once in the total, with the bigger saving.
- A no-spend day counts only after the owner confirms it (`quietDays`), because an empty day may just be unlogged.
- Challenge transfers carry `challengeId`; the jar and round-up totals are worked out from them, never stored.
- Which "what if" ideas are switched on is kept on the phone only, not in backups.
- Trip entries carry `tripId` and always `leaveOut`. They stay out of the budget, category limits, everyday patterns and
  round-ups, but count in "Where it goes" and the monthly story.
- An expense split with several friends is saved as one entry per friend, because a purchase holds one payback.
- Big costs, gifts and sales store no status: paid, set aside, bought and sold are read from entries that carry their id.
- Money set aside for a big cost really moves to Saving, and goals can't use it.
- Make it last also subtracts what is left in trip budgets, and counts only repeats on the Spending account.
- The beauty budget is the ordinary limit of the Beauty category. Flat bills are repeats with `flat` on.
- An installed web app can't follow the iPhone's own text size, so Settings has one. It is kept on the phone only. Every text size
  in the CSS is multiplied by `--text`.
- The CSV starts with the starting balances, so each "Change in" column adds up to that account's balance. It can be written with
  12,50 (semicolons) or 12.50 (commas). It can't be restored; only backups can.

## Rules for changes
- Never edit a published database version: add a new `.version(n)` with an upgrade in `src/db.ts`,
  raise `SCHEMA_VERSION`, and make `parseBackup` accept older backups.
- The content policy in `vite.config.ts` blocks all outside requests. Keep it.
- Raise the version in `package.json` with every release.
