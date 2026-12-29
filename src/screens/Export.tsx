import { useState, type ReactNode } from 'react'
import type { BackupData } from '../backup'
import { budgetFor } from '../db'
import { formatDay, monthName } from '../domain/dates'
import { entriesCsv, monthReport, moved, type MonthReport } from '../domain/exports'
import { CURRENCIES, formatMoney, type Currency } from '../domain/money'
import { ownCost } from '../domain/purchase'
import type { Entry } from '../domain/accounts'
import { useData, useFiles, useToday } from '../hooks'
import { storyDrawing, type StoryDoc } from '../picture'
import { shareFile } from '../platform'
import { toast } from '../toast'
import { Button, Card, LinkRow, Row, Screen, Segments } from '../ui'
import { MonthNav } from './Patterns'

const share = async (file: File) => {
  try { if ((await shareFile(file)) === 'downloaded') toast('Saved as a file.') } catch { toast('Sharing didn’t work. Please try again.') }
}
const shortDay = (d: string) => formatDay(d, '').replace(/^\S+,? /, '').replace(/ \d{4}$/, '')

function entryLine(e: Entry, c: Currency): [string, string] {
  const money = (n: number) => formatMoney(n, c), change = moved(e, c)
  const cost = ownCost(e)
  const extra = e.type === 'transfer' && change === null ? 'between your accounts' : e.beforeStart ? 'before setup' : e.type === 'debt' ? `${e.person} paid` : e.type === 'write-off' ? 'your own cost'
    : e.type === 'purchase' && cost !== e.amountCents ? `your cost ${money(cost)}` : ''
  return [`${shortDay(e.date)} · ${e.note || 'No name'}${extra ? ` (${extra})` : ''}`, change === null || change === 0 ? money(e.amountCents ?? Math.abs(e.postings[0]?.cents ?? 0)) : `${change > 0 ? '+' : ''}${money(change)}`]
}
function reportDoc(data: BackupData, reports: [Currency, MonthReport][], month: string, today: string): StoryDoc {
  const name = (id: string | null) => data.categories.find((x) => x.id === id)?.name ?? 'No category'
  const soFar = month === today.slice(0, 7)
  return {
    title: `${monthName(month)} ${month.slice(0, 4)}`, meta: `Pocket month report${soFar ? ` · up to ${shortDay(today)}` : ''}`,
    parts: reports.flatMap(([c, r]) => {
      const money = (n: number) => formatMoney(n, c), word = c === 'EUR' ? 'Euros' : 'Dollars', left = r.budget - r.counted
      const some = (rows: [string, number][]): [string, string][] => rows.filter(([, n]) => n > 0).map(([a, n]) => [a, money(n)])
      return [
        { title: word, rows: [['Money in', money(r.in)], ['Money out, your own cost', money(r.out)], [r.kept >= 0 ? 'Kept' : 'More out than in', money(Math.abs(r.kept))]] as [string, string][] },
        { title: `${word}: budget`, rows: r.budget > 0 ? [['Monthly budget', money(r.budget)], ['Counted in it', money(r.counted)], [left >= 0 ? 'Left' : 'Over', money(Math.abs(left))]] as [string, string][] : [] },
        { title: `${word}: where it went`, rows: [...some(r.categories.map((x) => [name(x.category), x.cents])), ...some([['Spent before Pocket was set up', r.typed]])] },
        { title: `${word}: what kind`, rows: some([['Needs', r.needs], ['Wants', r.wants], ['Treats', r.treats], ['Not marked', r.unmarked]]) },
        { title: `${word}: trips`, rows: some(r.trips.map((t) => [t.name, t.cents])) },
        { title: `${word}: ${soFar ? 'balances today' : `balances at the end of ${monthName(month)}`}`, rows: [['Spending', money(r.spending)], ['Saving', money(r.saving)]] as [string, string][] },
        { title: `${word}: every entry`, small: true, rows: r.entries.map((e) => entryLine(e, c)) },
      ].filter((p) => p.rows.length > 0)
    }),
  }
}
const draw = (key: string) => ({ ...storyDrawing(JSON.parse(key)), pagesOnly: true })

export function ExportScreen() {
  const data = useData()
  const today = useToday()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [comma, setComma] = useState<'comma' | 'point'>(() => ((1.5).toLocaleString().includes(',') ? 'comma' : 'point'))
  const setup = data?.settings[0]
  if (!data || !setup) return <Screen section="home" back="settings" title="Export">{null}</Screen>
  const csv = () => share(new File([entriesCsv(data, setup.setupDate, comma === 'comma')], `pocket-entries-${today}.csv`, { type: 'text/csv' }))
  return (
    <Screen section="home" back="settings" title="Export">
      <Report key={month} data={data} month={month} today={today} setup={setup} nav={<MonthNav month={month} setMonth={setMonth} first={setup.setupDate.slice(0, 7)} last={today.slice(0, 7)} />} />
      <Card>
        <b>Spreadsheet of everything</b>
        <p>{data.entries.length === 0 ? 'Add your first purchase, and you can save it here.' : `${data.entries.length === 1 ? 'Your one entry' : `All ${data.entries.length} entries`} with every tag, as a CSV file for Numbers, Excel or Google Sheets.`}</p>
        <Segments label="How your spreadsheet writes money" value={comma} onChange={setComma} options={[['comma', '12,50'], ['point', '12.50']]} />
        <small>If the numbers look wrong in your spreadsheet, try the other one.</small>
        <Button disabled={data.entries.length === 0} onClick={() => void csv()}>Save spreadsheet</Button>
      </Card>
      <p className="note">These files are for reading and are not encrypted. They can’t be restored into Pocket, so keep making backups too.</p>
      <LinkRow to="backup" label="Backup and restore" />
    </Screen>
  )
}
function Report({ data, month, today, setup, nav }: { data: BackupData; month: string; today: string; setup: BackupData['settings'][number]; nav: ReactNode }) {
  const reports = CURRENCIES.map((c): [Currency, MonthReport] => [c, monthReport(data, c, month, today, budgetFor(data.budgets, c, month), setup)]).filter(([, r]) => r.entries.length > 0 || r.typed > 0)
  const { ready, failed } = useFiles(JSON.stringify(reportDoc(data, reports, month, today)), `pocket-${month}`, draw)
  return (
    <>
      {nav}
      <Card tone="accent">
        <b>{monthName(month)} report</b>
        {reports.length === 0 && <p>Nothing logged in {monthName(month)} yet.</p>}
        {reports.map(([c, r]) => <div key={c}><Row label="Money in" value={formatMoney(r.in, c)} /><Row label="Money out" value={formatMoney(r.out, c)} /></div>)}
        {reports.length > 0 && <small>A PDF with your budget, categories, balances and every entry.</small>}
        {failed && <small role="alert">The file could not be made.</small>}
        {reports.length > 0 && <Button disabled={!ready} onClick={() => void share(ready!.pdf)}>Save PDF report</Button>}
      </Card>
    </>
  )
}
