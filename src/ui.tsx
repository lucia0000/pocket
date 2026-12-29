import { useEffect, useId, useState, type ReactNode } from 'react'
import { CURRENCIES, formatMoney, parseMoney, type Currency } from './domain/money'

export type Section = 'home' | 'add' | 'patterns' | 'save' | 'people' | 'sorbet'
const ROUTES = [
  'home', 'add', 'patterns', 'save', 'people', 'accounts', 'settings', 'backup', 'numbers', 'passcode',
  'entries', 'entry', 'money-in', 'split', 'transfer', 'correct', 'repeats', 'shortcut', 'recurring', 'categories', 'budget', 'subs', 'calendar', 'checkin',
  'bill', 'friend', 'iou', 'when', 'where', 'feel', 'why', 'forecast', 'story', 'behind', 'whatif', 'goals', 'wishes', 'challenges', 'lessons',
  'trips', 'trip', 'trip-add', 'student', 'last', 'costs', 'gifts', 'flat', 'uses', 'sell', 'returns', 'discounts', 'export',
] as const
export type Route = (typeof ROUTES)[number]
export interface Place { name: Route; param: string }
const readPlace = (): Place => {
  const [name = '', ...rest] = location.hash.replace(/^#\//, '').split('/')
  return (ROUTES as readonly string[]).includes(name) ? { name: name as Route, param: decodeURIComponent(rest.join('/')) } : { name: 'home', param: '' }
}
export const go = (r: Route, param = '') => { location.hash = `/${r}${param ? `/${encodeURIComponent(param)}` : ''}` }
/** Back to where I came from, or to `fallback` when the app opened on this screen. */
export const goBack = (fallback: Route) => { if (history.length > 1) history.back(); else go(fallback) }
export function useRoute(): Place {
  const [place, set] = useState(readPlace)
  useEffect(() => {
    const on = () => { set(readPlace()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return place
}

export function Screen(p: { section: Section; title: ReactNode; hero?: boolean; back?: Route; nav?: boolean; children: ReactNode }) {
  return (
    <main className={`screen${p.nav === false ? '' : ' with-nav'}`} data-section={p.section}>
      {p.back && <a className="back" href={`#/${p.back}`}><span aria-hidden="true">‹</span> Back</a>}
      <h1 tabIndex={-1} className={p.hero ? 't-hero' : 't-title'}>{p.title}</h1>
      {p.children}
    </main>
  )
}

type Tone = 'card' | 'accent' | 'soft' | 'success' | 'danger'
export const Card = (p: { tone?: Tone; children: ReactNode; className?: string }) => (
  <section className={`card ${p.tone && p.tone !== 'card' ? `pastel ${p.tone}` : ''} ${p.className ?? ''}`}>{p.children}</section>
)
export const Button = (p: { children: ReactNode; onClick?: () => void; disabled?: boolean; quiet?: boolean; submit?: boolean }) => (
  <button type={p.submit ? 'submit' : 'button'} className={p.quiet ? 'button quiet' : 'button'} disabled={p.disabled} onClick={p.onClick}>
    {p.children}
  </button>
)
export const Row = (p: { label: ReactNode; value?: ReactNode }) => (
  <div className="row"><span>{p.label}</span><span className="money">{p.value}</span></div>
)
export const LinkRow = (p: { to: Route; param?: string; label: string; detail?: string; value?: string }) => (
  <a className="card link-row" href={`#/${p.to}${p.param ? `/${encodeURIComponent(p.param)}` : ''}`}>
    <span>{p.label}{p.detail && <small>{p.detail}</small>}</span>{p.value ? <b className="money">{p.value}</b> : <span aria-hidden="true">›</span>}
  </a>
)

export function Segments<T extends string>(p: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={p.label}>
      {p.options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === p.value} onClick={() => p.onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

export function useCurrency(): [Currency, (c: Currency) => void] {
  const [c, set] = useState<Currency>(() => (localStorage.getItem('pocket-currency') === 'USD' ? 'USD' : 'EUR'))
  return [c, (v) => { localStorage.setItem('pocket-currency', v); set(v) }]
}
export const CurrencyToggle = (p: { value: Currency; onChange: (c: Currency) => void }) => (
  <Segments label="Currency" value={p.value} onChange={p.onChange}
    options={CURRENCIES.map((c) => [c, c === 'EUR' ? '€ Euro' : '$ Dollar'])} />
)

/** Empty means zero. Returns null while the text can't be read as an amount. */
export const readAmount = (text: string, allowNegative = false): number | null => {
  const v = text.trim() === '' ? 0 : parseMoney(text)
  return v !== null && v < 0 && !allowNegative ? null : v
}
export function MoneyField(p: { label: string; currency: Currency; value: string; onChange: (v: string) => void; allowNegative?: boolean; placeholder?: string }) {
  const id = useId()
  const cents = readAmount(p.value, p.allowNegative)
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      <input id={id} inputMode="decimal" autoComplete="off" placeholder={p.placeholder ?? '0.00'} value={p.value}
        aria-invalid={cents === null} aria-describedby={`${id}-hint`} onChange={(e) => p.onChange(e.target.value)} />
      <small id={`${id}-hint`}>{cents === null ? 'Type an amount like 12.50 or 12,50' : formatMoney(cents, p.currency)}</small>
    </div>
  )
}

export function Keypad(p: { title: string; message?: string; busy?: boolean; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState('')
  const add = (d: string) => setCode((c) => (c.length < 6 ? c + d : c))
  const submit = () => {
    if (code.length < 4 || p.busy) return
    p.onSubmit(code)
    setCode('')
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (/^\d$/.test(e.key)) add(e.key)
      else if (e.key === 'Backspace') setCode((c) => c.slice(0, -1))
      else if (e.key === 'Enter') { e.preventDefault(); submit() }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })
  return (
    <div className="keypad">
      <h2>{p.title}</h2>
      <div className="dots" role="img" aria-label={`${code.length} digits typed`}>
        {Array.from({ length: 6 }, (_, i) => <i key={i} className={i < code.length ? 'on' : i < 4 ? '' : 'optional'} />)}
      </div>
      <p role="status">{p.message ?? '4 to 6 digits, then OK'}</p>
      <div className="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" onClick={() => add(d)}>{d}</button>)}
        <button type="button" className="word" onClick={() => setCode((c) => c.slice(0, -1))}>Delete</button>
        <button type="button" onClick={() => add('0')}>0</button>
        <button type="button" className="word" disabled={code.length < 4 || p.busy} onClick={submit}>OK</button>
      </div>
    </div>
  )
}

/** Asks for a new passcode twice. */
export function NewPasscode(p: { onDone: (code: string) => void }) {
  const [first, setFirst] = useState<string | null>(null)
  const [message, setMessage] = useState<string>()
  return first === null ? (
    <Keypad key="a" title="Choose a passcode" message={message} onSubmit={(c) => { setFirst(c); setMessage(undefined) }} />
  ) : (
    <Keypad key="b" title="Type it once more" onSubmit={(c) => {
      if (c === first) p.onDone(c)
      else { setFirst(null); setMessage('Those two were different. Try again.') }
    }} />
  )
}

export function TextField(p: { label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'date' | 'search'; max?: string; min?: string; placeholder?: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      <input id={id} type={p.type ?? 'text'} autoComplete="off" value={p.value} max={p.max} min={p.min} placeholder={p.placeholder}
        onChange={(e) => p.onChange(e.target.value)} />
    </div>
  )
}
export function SelectField(p: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{p.label}</label>
      <select id={id} value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        {p.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </div>
  )
}
export const Chip = (p: { children: ReactNode; on?: boolean; tone?: string; onClick: () => void }) => (
  <button type="button" className="chip" aria-pressed={p.on} data-tone={p.on ? p.tone : undefined} onClick={p.onClick}><span>{p.children}</span></button>
)
/** Shows a tag without being a button. */
export const Tag = (p: { children: ReactNode; tone?: string }) => <span className="tag" data-tone={p.tone}>{p.children}</span>

/** Pick one; tapping the chosen one again clears it. */
export function Choice<T extends string>(p: { label: string; options: [T, string, string?][]; value: T | null; onChange: (v: T | null) => void }) {
  return (
    <div role="group" aria-label={p.label}>
      <small>{p.label}</small>
      <div className="chips">
        {p.options.map(([v, text, tone]) => (
          <Chip key={v} on={v === p.value} tone={tone} onClick={() => p.onChange(v === p.value ? null : v)}>{text}</Chip>
        ))}
      </div>
    </div>
  )
}
