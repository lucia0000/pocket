import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, updateNumbers, budgetFor, type SetupNumbers } from '../db'
import { backupFileName, makeBackup, readAll } from '../backup'
import { checkPasscode, hashPasscode } from '../passcode'
import { makeIcs } from '../calendar'
import { localDay, formatDateTime } from '../domain/dates'
import type { AccountId } from '../domain/accounts'
import { openFile, shareFile } from '../platform'
import { setTheme, themeChoice, type ThemeChoice } from '../theme'
import { Button, Card, go, Keypad, LinkRow, NewPasscode, Row, Screen, Segments } from '../ui'
import { BalanceFields, BudgetFields, toNumbers, toTexts, type NumberTexts } from './numbers'
import { EraseCard } from './Lock'
import { Restore } from './Restore'
import { useLastBackup } from '../hooks'

export function Settings({ onLock }: { onLock: () => void }) {
  const [theme, setChoice] = useState<ThemeChoice>(themeChoice)
  const [erase, setErase] = useState(false)
  const persisted = useLiveQuery(async () => (await navigator.storage?.persisted?.()) ?? false)
  return (
    <Screen section="home" back="home" title="Settings">
      <Card>
        <b>Look</b>
        <Segments label="Look" value={theme} onChange={(t) => { setTheme(t); setChoice(t) }}
          options={[['phone', 'Like phone'], ['light', 'Light'], ['dark', 'Dark']]} />
      </Card>
      <LinkRow to="numbers" label="Starting balances and budget" />
      <LinkRow to="categories" label="Categories" detail="Add, rename or hide" />
      <LinkRow to="backup" label="Backup and restore" />
      <LinkRow to="calendar-test" label="Calendar test" detail="Check reminders work on your phone" />
      <Card>
        <b>App lock</b>
        <p>The passcode keeps friends out. It does not encrypt your data, so someone with your unlocked phone and technical tools could still read it.</p>
        <p>Pocket locks when you open it and after 1 minute in the background. It also covers your numbers in the app switcher, though iOS does not promise this every time.</p>
        <Button quiet onClick={() => go('passcode')}>Change passcode</Button>
        <Button quiet onClick={onLock}>Lock now</Button>
      </Card>
      <Card>
        <b>About</b>
        <Row label="Version" value={__APP_VERSION__} />
        <Row label="Protected storage" value={persisted ? 'On' : 'Not granted'} />
        <p>{persisted ? 'Your phone has agreed not to clear Pocket’s data by itself.' : 'Your phone may clear data if space runs very low. Weekly backups matter.'}</p>
      </Card>
      {erase ? <EraseCard onCancel={() => setErase(false)} /> : <Button quiet onClick={() => setErase(true)}>Erase everything</Button>}
    </Screen>
  )
}

export function Numbers() {
  const data = useLiveQuery(() => readAll(db))
  const [edited, setEdited] = useState<NumberTexts | null>(null)
  const [message, setMessage] = useState('')
  const s = data?.settings[0]
  if (!data || !s) return <Screen section="home" back="home" title={<>Starting<br />numbers</>}>{null}</Screen>
  const month = localDay().slice(0, 7)
  const current: SetupNumbers = {
    start: Object.fromEntries(data.accounts.map((a) => [a.id, a.startCents])) as Record<AccountId, number>,
    budget: { EUR: budgetFor(data.budgets, 'EUR', month), USD: budgetFor(data.budgets, 'USD', month) },
    spent: s.spentBeforeSetup,
  }
  const texts = edited ?? toTexts(current)
  const numbers = toNumbers(texts)
  const change = (t: NumberTexts) => { setEdited(t); setMessage('') }
  const save = async () => {
    if (!numbers) return
    try {
      await updateNumbers(db, numbers)
      setEdited(null)
      setMessage('Saved.')
    } catch {
      setMessage('That could not be saved. Please try again.')
    }
  }
  return (
    <Screen section="home" back="home" title={<>Starting<br />numbers</>}>
      <p className="note">Change these only if you typed something wrong at setup. A new budget counts from this month.</p>
      <BalanceFields value={texts} onChange={change} />
      <BudgetFields value={texts} onChange={change} />
      <div className="end">
        <p role="status" className="note">{message}</p>
        <Button disabled={!numbers || !edited} onClick={() => void save()}>Save changes</Button>
      </div>
    </Screen>
  )
}

export function BackupScreen() {
  // Kept ready in advance: iPhone only opens the share sheet straight after a tap.
  const data = useLiveQuery(() => readAll(db))
  const last = useLastBackup()
  const [message, setMessage] = useState('')
  const backup = async () => {
    if (!data) return
    const file = new File([JSON.stringify(makeBackup(data), null, 1)], backupFileName(), { type: 'application/json' })
    try {
      const r = await shareFile(file)
      if (r === 'cancelled') return setMessage('No backup was saved.')
      await db.device.put({ key: 'lastBackupAt', value: Date.now() })
      setMessage(r === 'shared' ? 'Sent. Check in the Files app that it really arrived.' : 'Downloaded. Check your Downloads folder.')
    } catch {
      setMessage('The backup could not be shared. Please try again.')
    }
  }
  return (
    <Screen section="home" back="home" title="Kept safe">
      <Card tone="success"><b>Saved automatically</b><p>Each change is kept on this phone as you make it.</p></Card>
      <Card tone="soft">
        <Row label="Last backup" value={last ? formatDateTime(last) : 'Not yet'} />
        <p>Pocket reminds you every week when you open it.</p>
      </Card>
      <Card>
        <b>Where to save it</b>
        <p>Tap “Back up now”, choose “Save to Files”, then iCloud Drive.</p>
        <p>The file is not encrypted: anyone who opens it can read your numbers. Your passcode is not inside.</p>
      </Card>
      <Card><b>Restore</b><p>You’ll see what’s inside before anything changes.</p><Restore replaces /></Card>
      <div className="end">
        <p role="status" className="note">{message}</p>
        <Button disabled={!data} onClick={() => void backup()}>Back up now</Button>
      </div>
    </Screen>
  )
}

export function Passcode() {
  const [step, setStep] = useState<'old' | 'new' | 'done'>('old')
  const [message, setMessage] = useState<string>('Type the one you use now')
  const [busy, setBusy] = useState(false)
  const checkOld = async (code: string) => {
    setBusy(true)
    const r = await db.device.get('passcode')
    if (r?.key === 'passcode' && (await checkPasscode(code, r.value))) setStep('new')
    else setMessage('That’s not it. Try again.')
    setBusy(false)
  }
  const save = async (code: string) => {
    await db.device.put({ key: 'passcode', value: await hashPasscode(code) })
    setStep('done')
  }
  return (
    <Screen section="home" back="settings" title="Passcode">
      {step === 'old' && <Keypad title="Current passcode" busy={busy} message={message} onSubmit={(c) => void checkOld(c)} />}
      {step === 'new' && <NewPasscode onDone={(c) => void save(c)} />}
      {step === 'done' && <><Card tone="success"><b>Passcode changed</b></Card><Button onClick={() => go('settings')}>Done</Button></>}
    </Screen>
  )
}

export function CalendarTest() {
  const [message, setMessage] = useState('')
  const file = () => {
    const start = new Date()
    start.setDate(start.getDate() + 1)
    start.setHours(10, 0, 0, 0)
    const ics = makeIcs({ uid: crypto.randomUUID(), title: 'Pocket test', description: 'You can delete this.', start, minutes: 15, reminderMinutesBefore: 60 })
    return new File([ics], 'pocket-test.ics', { type: 'text/calendar' })
  }
  const share = async () => {
    try {
      const r = await shareFile(file())
      setMessage(r === 'cancelled' ? 'Closed without sharing.' : 'Done. Look at tomorrow, 10:00, in your Calendar app.')
    } catch {
      setMessage('Way 1 did not open here. Try way 2.')
    }
  }
  return (
    <Screen section="sorbet" back="settings" title={<>Calendar<br />test</>}>
      <Card><p>Both buttons make a test event for tomorrow at 10:00, with a reminder one hour before. Tell me which one gets it into your Calendar.</p></Card>
      <Button onClick={() => void share()}>Way 1: share sheet</Button>
      <Button onClick={() => { openFile(file()); setMessage('If nothing opened, way 2 does not work here.') }}>Way 2: open the file</Button>
      <p role="status" className="note">{message}</p>
    </Screen>
  )
}
