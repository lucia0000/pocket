import Dexie, { type EntityTable, type Table } from 'dexie'
import { makeAccounts, type Account, type AccountId, type Entry } from './domain/accounts'
import type { Currency } from './domain/money'
import { localDay } from './domain/dates'
import { DEFAULT_CATEGORIES, type Category } from './domain/categories'
import type { Recurring, Shortcut } from './domain/repeats'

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

export const SCHEMA_VERSION = 2

export class PocketDb extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  entries!: EntityTable<Entry, 'id'>
  budgets!: EntityTable<Budget, 'id'>
  categories!: EntityTable<Category, 'id'>
  shortcuts!: EntityTable<Shortcut, 'id'>
  recurring!: EntityTable<Recurring, 'id'>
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
    await d.settings.put({ id: 'main', setupDate: today, spentBeforeSetup: n.spent, usdRateMicros: null })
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
