import { ACCOUNT_IDS, type AccountId } from '../domain/accounts'
import { CURRENCIES, type Currency } from '../domain/money'
import type { SetupNumbers } from '../db'
import { Card, MoneyField, readAmount } from '../ui'

export interface NumberTexts {
  start: Record<AccountId, string>
  budget: Record<Currency, string>
  spent: Record<Currency, string>
}
export const emptyTexts: NumberTexts = {
  start: { 'eur-spending': '', 'eur-saving': '', 'usd-spending': '', 'usd-saving': '' },
  budget: { EUR: '', USD: '' },
  spent: { EUR: '', USD: '' },
}
const plain = (c: number) => `${c < 0 ? '-' : ''}${Math.trunc(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`
const mapValues = <K extends string, A, B>(o: Record<K, A>, f: (a: A) => B) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v as A)])) as Record<K, B>

export const toTexts = (n: SetupNumbers): NumberTexts => ({
  start: mapValues(n.start, plain), budget: mapValues(n.budget, plain), spent: mapValues(n.spent, plain),
})
export function toNumbers(t: NumberTexts): SetupNumbers | null {
  const start = mapValues(t.start, (s) => readAmount(s, true))
  const budget = mapValues(t.budget, (s) => readAmount(s))
  const spent = mapValues(t.spent, (s) => readAmount(s))
  const all = [start, budget, spent].flatMap((r) => Object.values(r))
  return all.includes(null) ? null : ({ start, budget, spent } as SetupNumbers)
}

const ACCOUNT_LABEL: Record<AccountId, string> = {
  'eur-spending': '€ Spending', 'eur-saving': '€ Saving', 'usd-spending': '$ Spending', 'usd-saving': '$ Saving',
}
type Props = { value: NumberTexts; onChange: (t: NumberTexts) => void }

export const BalanceFields = ({ value, onChange }: Props) => (
  <Card>
    {ACCOUNT_IDS.map((id) => (
      <MoneyField key={id} label={ACCOUNT_LABEL[id]} currency={id.startsWith('eur') ? 'EUR' : 'USD'} allowNegative
        value={value.start[id]} onChange={(v) => onChange({ ...value, start: { ...value.start, [id]: v } })} />
    ))}
  </Card>
)
export const BudgetFields = ({ value, onChange }: Props) => (
  <>
    {CURRENCIES.map((c) => (
      <Card key={c}>
        <b>{c === 'EUR' ? 'Euros' : 'Dollars'}</b>
        <MoneyField label="Monthly budget" currency={c} value={value.budget[c]}
          onChange={(v) => onChange({ ...value, budget: { ...value.budget, [c]: v } })} />
        <MoneyField label="Already spent in your first month" currency={c} value={value.spent[c]}
          onChange={(v) => onChange({ ...value, spent: { ...value.spent, [c]: v } })} />
      </Card>
    ))}
  </>
)
