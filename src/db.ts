import Dexie, { type EntityTable, type Table } from 'dexie'
import { makeAccounts, type Account, type AccountId, type Entry } from './domain/accounts'
import type { Currency } from './domain/money'
import { localDay } from './domain/dates'
import type { Bill } from './domain/people'
import type { ExamWeek } from './domain/patterns'
import type { Challenge, Goal, OwnIdea, Wish } from './domain/saving'
import type { BigCost, Discount, Gift, Lasting, Reminder, Sale, Useful } from './domain/student'
import type { Trip } from './domain/trips'
import { DEFAULT_CATEGORIES, type Category } from './domain/categories'
import { REPEAT_DEFAULTS, type Recurring, type Shortcut } from './domain/repeats'

/** The monthly budget from `month` (YYYY-MM) onwards, until a later row replaces it. */
export interface Budget {
  id: string
  currency: Currency
  month: string
  cents: number
}
export interface Settings {
  id: 'main'
  setupDate: string
  /** What was already spent in the setup month before Pocket was installed. */
  spentBeforeSetup: Record<Currency, number>
  /** Millionths of a euro for one dollar; null hides the "everything together" line. */
  usdRateMicros: number | null
  /** Last month (YYYY-MM) whose leftover was moved or skipped. */
  closedMonth: Record<Currency, string | null>
}
export const SETTINGS_DEFAULTS = { closedMonth: { EUR: null, USD: null } } satisfies Partial<Settings>
/** Optional monthly limit for one category in one currency. */
export interface Limit {
  id: string
  currency: Currency
  category: string
  cents: number
}
/** A day I confirmed I spent nothing. A purchase on that day always wins over this. */
export interface QuietDay { id: string }
/** One Sunday check-in; the id is the Monday its week starts. */
export interface CheckIn {
  id: string
  goal: string
  doneAt: number
}
export interface PasscodeRecord {
  salt: string
  hash: string
  iterations: number
}
/** Facts about this phone only. Never part of a backup. */
export type DeviceRow =
  | { key: 'passcode'; value: PasscodeRecord }
  | { key: 'attempts'; value: { count: number; waitUntil: number } }
  | { key: 'lastBackupAt'; value: number }

export const SCHEMA_VERSION = 7

export class PocketDb extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  entries!: EntityTable<Entry, 'id'>
  budgets!: EntityTable<Budget, 'id'>
  categories!: EntityTable<Category, 'id'>
  shortcuts!: EntityTable<Shortcut, 'id'>
  recurring!: EntityTable<Recurring, 'id'>
  limits!: EntityTable<Limit, 'id'>
  quietDays!: EntityTable<QuietDay, 'id'>
  checkIns!: EntityTable<CheckIn, 'id'>
  bills!: EntityTable<Bill, 'id'>
  examWeeks!: EntityTable<ExamWeek, 'id'>
  goals!: EntityTable<Goal, 'id'>
  wishes!: EntityTable<Wish, 'id'>
  challenges!: EntityTable<Challenge, 'id'>
  ideas!: EntityTable<OwnIdea, 'id'>
  trips!: EntityTable<Trip, 'id'>
  bigCosts!: EntityTable<BigCost, 'id'>
  lasting!: EntityTable<Lasting, 'id'>
  gifts!: EntityTable<Gift, 'id'>
  useful!: EntityTable<Useful, 'id'>
  sales!: EntityTable<Sale, 'id'>
  reminders!: EntityTable<Reminder, 'id'>
  discounts!: EntityTable<Discount, 'id'>
  settings!: EntityTable<Settings, 'id'>
  device!: Table<DeviceRow, string>

  constructor(name = 'pocket') {
    super(name)
    // Never edit a published version. Add .version(2).stores(...).upgrade(...) below it instead.
    this.version(1).stores({
      accounts: 'id',
      entries: 'id, date, type',
      budgets: 'id, [currency+month]',
      settings: 'id',
      device: 'key',
    })
    // Stage 2: only adds tables. Everything already saved stays as it is.
    this.version(2)
      .stores({ categories: 'id', shortcuts: 'id', recurring: 'id' })
      .upgrade((tx) => tx.table('categories').bulkPut(DEFAULT_CATEGORIES))
    // Stage 3: new tables, and starting values for the new fields.
    this.version(3)
      .stores({ limits: 'id', quietDays: 'id', checkIns: 'id' })
      .upgrade(async (tx) => {
        await tx.table('recurring').toCollection().modify((r) => { Object.assign(r, { ...REPEAT_DEFAULTS, ...r }) })
        await tx.table('settings').toCollection().modify((s) => { Object.assign(s, { ...SETTINGS_DEFAULTS, ...s }) })
      })
    // Stage 4: bills. New fields on entries are optional, so nothing saved needs to change.
    this.version(4).stores({ bills: 'id' })
    // Stage 5: exam weeks.
    this.version(5).stores({ examWeeks: 'id' })
    // Stage 6: goals, wish list, challenges and own ideas.
    this.version(6).stores({ goals: 'id', wishes: 'id', challenges: 'id', ideas: 'id' })
    // Stage 7: trips and student life. New fields on entries and repeats are optional.
    this.version(7).stores({ trips: 'id', bigCosts: 'id', lasting: 'id', gifts: 'id', useful: 'id', sales: 'id', reminders: 'id', discounts: 'id' })
  }
}

export const db = new PocketDb()

export interface SetupNumbers {
  start: Record<AccountId, number>
  budget: Record<Currency, number>
  spent: Record<Currency, number>
}

export const budgetRow = (currency: Currency, month: string, cents: number): Budget => ({
  id: `${currency}:${month}`,
  currency,
  month,
  cents,
})

export function budgetFor(budgets: Budget[], currency: Currency, month: string): number {
  const rows = budgets.filter((b) => b.currency === currency && b.month <= month)
  return rows.sort((a, b) => b.month.localeCompare(a.month))[0]?.cents ?? 0
}

/** First run: everything is written together, or not at all. */
export async function completeSetup(d: PocketDb, n: SetupNumbers, passcode: PasscodeRecord, today = localDay()) {
  await d.transaction('rw', [d.accounts, d.budgets, d.settings, d.device, d.categories], async () => {
    await d.categories.bulkPut(DEFAULT_CATEGORIES)
    await d.accounts.bulkPut(makeAccounts(n.start))
    await d.budgets.bulkPut([
      budgetRow('EUR', today.slice(0, 7), n.budget.EUR),
      budgetRow('USD', today.slice(0, 7), n.budget.USD),
    ])
    await d.settings.put({ id: 'main', setupDate: today, spentBeforeSetup: n.spent, usdRateMicros: null, ...SETTINGS_DEFAULTS })
    await d.device.put({ key: 'passcode', value: passcode })
  })
}

/** Fixes the numbers typed at setup. A changed budget applies from this month on. */
export async function updateNumbers(d: PocketDb, n: SetupNumbers, today = localDay()) {
  await d.transaction('rw', [d.accounts, d.budgets, d.settings], async () => {
    await d.accounts.bulkPut(makeAccounts(n.start))
    const all = await d.budgets.toArray()
    const month = today.slice(0, 7)
    for (const c of ['EUR', 'USD'] as const)
      if (budgetFor(all, c, month) !== n.budget[c]) await d.budgets.put(budgetRow(c, month, n.budget[c]))
    await d.settings.update('main', { spentBeforeSetup: n.spent })
  })
}

/** Saves this month's budget and the category limits of one currency. A limit of 0 removes it. */
export async function saveBudget(d: PocketDb, c: Currency, cents: number, limits: Record<string, number>, today = localDay()) {
  await d.transaction('rw', [d.budgets, d.limits], async () => {
    const month = today.slice(0, 7)
    if (budgetFor(await d.budgets.toArray(), c, month) !== cents) await d.budgets.put(budgetRow(c, month, cents))
    for (const [category, value] of Object.entries(limits)) {
      const id = `${c}:${category}`
      if (value > 0) await d.limits.put({ id, currency: c, category, cents: value })
      else await d.limits.delete(id)
    }
  })
}
