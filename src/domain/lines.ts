import { accountId, currencyOf, type Entry } from './accounts'
import { guessCategory, plainNote, type Category } from './categories'
import { addDays, isDay, weekday } from './dates'
import { parseMoney, type Currency } from './money'
import { emptyDraft, plainAmount, type Draft } from './purchase'

export interface Line {
  /** Stays the same while other lines change, so corrections stick to their line. */
  key: string
  text: string
  draft: Draft
  source: 'remembered' | 'guess' | 'none'
  readable: boolean
}
export type Memory = Map<string, Entry>

/** The latest purchase for each note. */
export function buildMemory(entries: Entry[]): Memory {
  const out: Memory = new Map()
  for (const e of entries) {
    if (e.type !== 'purchase' || !e.note) continue
    const k = plainNote(e.note)
    if ((out.get(k)?.createdAt ?? -1) <= e.createdAt) out.set(k, e)
  }
  return out
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const monthOf = (w?: string) => {
  const m = w?.toLowerCase().replace(/[.,]$/, '') ?? ''
  return m === 'sept' ? 8 : Math.max(MONTHS.indexOf(m), FULL.indexOf(m))
}
const dayNumber = (w?: string) => {
  const m = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(w ?? '')
  return m ? Number(m[1]) : 0
}
const CURRENCY_WORDS: Record<string, Currency> = {
  '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR', $: 'USD', usd: 'USD', dollar: 'USD', dollars: 'USD',
}

function makeDay(day: number, month: number, today: string, year?: number): string | null {
  const build = (y: number) => `${y}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const thisYear = Number(today.slice(0, 4))
  const full = build(year ?? thisYear)
  // Without a year, a date still to come means last year.
  const chosen = year === undefined && full > today ? build(thisYear - 1) : full
  return isDay(chosen) ? chosen : null
}

/** Takes the date words out of `words` and returns the day. */
function takeDate(words: string[], today: string): string | null {
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!.toLowerCase()
    const cut = (n: number, day: string) => { words.splice(i, n); return day }
    if (w === 'today') return cut(1, today)
    if (w === 'yesterday') return cut(1, addDays(today, -1))
    const isLast = i === words.length - 1
    // Short names only count at the end, so "sun cream" stays a purchase.
    const wd = DAYS.findIndex((d) => d === w || (isLast && i > 0 && d.slice(0, 3) === w))
    if (wd >= 0) {
      const day = addDays(today, -((weekday(today) - wd + 7) % 7))
      if (i > 0 && /^(last|on)$/i.test(words[i - 1]!)) { words.splice(i - 1, 2); return day }
      return cut(1, day)
    }
    if (isDay(w)) return cut(1, w)
    const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(w)
    if (slash) {
      const y = slash[3] ? Number(slash[3].length === 2 ? `20${slash[3]}` : slash[3]) : undefined
      const day = makeDay(Number(slash[1]), Number(slash[2]) - 1, today, y)
      if (day) return cut(1, day)
    }
    const next = words[i + 1]
    const pair: [number, number] | null =
      dayNumber(w) && monthOf(next) >= 0 ? [dayNumber(w), monthOf(next)]
        : monthOf(w) >= 0 && dayNumber(next) ? [dayNumber(next), monthOf(w)] : null
    if (pair) {
      const day = makeDay(pair[0], pair[1], today)
      if (day) return cut(2, day)
    }
  }
  return null
}

function readAmountWord(w: string): { cents: number; currency?: Currency; strong: boolean } | null {
  const symbol = /[€$]/.exec(w)?.[0]
  if (!/^[€$]?[\d.,]+[€$]?$/.test(w)) return null
  const cents = parseMoney(w.replace(/[.,]$/, ''))
  if (cents === null || cents <= 0) return null
  return { cents, ...(symbol ? { currency: CURRENCY_WORDS[symbol]! } : {}), strong: !!symbol || /\d[.,]\d/.test(w) }
}

export function readLine(text: string, today: string, currency: Currency, categories: Category[], memory: Memory): Omit<Line, 'key'> {
  const words = text.trim().split(/\s+/)
  const date = takeDate(words, today) ?? today

  // "mom" means she pays, unless it is "for mom". A number right after it is her part.
  let mom: string | null = null
  const m = words.findIndex((w, i) => /^(mom|mum|mama|mamá)$/i.test(w) && !/^(for|to|with|and)$/i.test(words[i - 1] ?? ''))
  if (m >= 0) {
    const part = readAmountWord(words[m + 1] ?? '')
    const elsewhere = words.some((w, i) => i !== m + 1 && readAmountWord(w))
    mom = part && elsewhere ? plainAmount(part.cents) : 'all'
    words.splice(m, part && elsewhere ? 2 : 1)
  }

  const amounts = words.map(readAmountWord)
  // "2 coffees 3.20": an amount with cents or a symbol wins over a plain number.
  let at = amounts.findIndex((a) => a?.strong)
  if (at < 0) at = amounts.findIndex((a) => a)
  const found = at >= 0 ? amounts[at]! : null
  let cur = found?.currency
  if (at >= 0) {
    words.splice(at, 1)
    for (const i of [at, at - 1]) {
      const c = CURRENCY_WORDS[words[i]?.toLowerCase() ?? '']
      if (c && !cur) { cur = c; words.splice(i, 1); break }
    }
  }
  const joined = words.join(' ').replace(/^[-–:,.\s]+|[-–:,\s]+$/g, '')
  const note = joined.charAt(0).toUpperCase() + joined.slice(1)
  const c = cur ?? currency
  const draft: Draft = { ...emptyDraft(c, today), date, note, amount: found ? plainAmount(found.cents) : '' }
  if (mom && found) draft.payback = { who: 'mom', name: 'Mom', amount: mom === 'all' ? draft.amount : mom }

  const old = note ? memory.get(plainNote(note)) : undefined
  let source: Line['source'] = 'none'
  if (old) {
    source = 'remembered'
    draft.category = categories.some((x) => x.id === old.category) ? (old.category ?? null) : null
    draft.need = old.need ?? null
    draft.treat = old.treat ?? false
    if (old.account && currencyOf(old.account) === c) draft.account = old.account
  } else {
    const g = guessCategory(note, categories)
    if (g) { source = 'guess'; draft.category = g.category; draft.need = g.need }
    draft.account = accountId(c, 'spending')
  }
  return { text, draft, source, readable: found !== null }
}

export function readLines(text: string, today: string, currency: Currency, categories: Category[], memory: Memory): Line[] {
  const seen = new Map<string, number>()
  return text.split('\n').filter((l) => l.trim()).map((l) => {
    const t = l.trim()
    const n = seen.get(t) ?? 0
    seen.set(t, n + 1)
    return { key: `${currency}|${t}|${n}`, ...readLine(t, today, currency, categories, memory) }
  })
}
