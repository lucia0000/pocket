import type { AccountId, Entry } from './accounts'
import { addMonths } from './dates'
import { plainNote } from './categories'

export type When = 'all' | 'month' | 'last-month' | 'custom'
export interface Filters { text: string; when: When; from: string; to: string; category: string; account: string; tag: string }
export const NO_FILTERS: Filters = { text: '', when: 'all', from: '', to: '', category: '', account: '', tag: '' }

export const TAGS: [string, string, (e: Entry) => boolean][] = [
  ['need', 'Need', (e) => e.need === 'need'], ['want', 'Want', (e) => e.need === 'want'], ['treat', 'Treat', (e) => !!e.treat],
  ['planned', 'Planned', (e) => e.how === 'planned'], ['impulse', 'Impulse', (e) => e.how === 'impulse'], ['social', 'Social', (e) => !!e.social],
  ['worth', 'Worth it', (e) => e.worth === 'worth'], ['meh', 'Meh', (e) => e.worth === 'meh'], ['regret', 'Regret', (e) => e.worth === 'regret'],
  ['mom', 'Mom owes', (e) => e.payback?.who === 'mom'], ['friend', 'A friend owes', (e) => e.payback?.who === 'friend'],
  ['subscription', 'Subscription', (e) => !!e.subscription], ['refund', 'Refund due', (e) => !!e.refundDue],
  ['trip', 'Trip', (e) => !!e.tripId],
  ['left-out', 'Left out of budget', (e) => !!e.leaveOut],
  ['money-in', 'Money in', (e) => e.type === 'money-in'], ['transfer', 'Transfer', (e) => e.type === 'transfer'],
  ['payback', 'Paid back to me', (e) => e.type === 'payback'], ['repayment', 'I paid back', (e) => e.type === 'repayment'],
  ['loan', 'Lent', (e) => e.type === 'loan'], ['debt', 'A friend paid', (e) => e.type === 'debt'],
  ['write-off', 'Written off', (e) => e.type === 'write-off'],
  ['adjustment', 'Balance correction', (e) => e.type === 'adjustment'],
]

export function searchEntries(entries: Entry[], f: Filters, today: string): Entry[] {
  const words = plainNote(f.text).split(' ').filter(Boolean)
  const tag = TAGS.find(([id]) => id === f.tag)?.[2]
  const month = f.when === 'month' ? today.slice(0, 7) : f.when === 'last-month' ? addMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7) : ''
  return entries
    .filter((e) => {
      const name = plainNote(`${e.note} ${e.payback?.name ?? ''} ${e.person ?? ''}`)
      return words.every((w) => name.includes(w)) && e.date.startsWith(month) &&
        (f.when !== 'custom' || ((!f.from || e.date >= f.from) && (!f.to || e.date <= f.to))) &&
        (!f.category || (['purchase', 'debt', 'write-off'].includes(e.type) && (f.category === 'none' ? !e.category : e.category === f.category))) &&
        (!f.account || e.account === f.account || e.postings.some((p) => p.account === (f.account as AccountId))) &&
        (!tag || tag(e))
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
}
