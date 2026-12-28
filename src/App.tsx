import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { db } from './db'
import { hashPasscode } from './passcode'
import { Button, Card, NewPasscode, Screen, useRoute, type Route, type Section } from './ui'
import { Setup } from './screens/Setup'
import { Lock } from './screens/Lock'
import { Accounts, Home, Soon } from './screens/Main'
import { BackupScreen, CalendarTest, Numbers, Passcode, Settings } from './screens/Settings'

const LOCK_AFTER_MS = 60_000
const TABS: [Route, string, Section][] = [
  ['home', 'Home', 'home'], ['add', 'Add', 'add'], ['patterns', 'Patterns', 'patterns'], ['save', 'Save', 'save'], ['people', 'People', 'people'],
]

function CurrentScreen({ route, onLock }: { route: Route; onLock: () => void }) {
  switch (route) {
    case 'home': return <Home />
    case 'accounts': return <Accounts />
    case 'settings': return <Settings onLock={onLock} />
    case 'numbers': return <Numbers />
    case 'backup': return <BackupScreen />
    case 'passcode': return <Passcode />
    case 'calendar-test': return <CalendarTest />
    case 'add': return <Soon section="add" title={<>Add several<br />at once</>} text="Adding purchases is the next thing being built."
      points={['Several purchases, one per line', 'Money coming in and transfers', 'One-tap repeats']} />
    case 'patterns': return <Soon section="patterns" title={<>What I’ve<br />noticed</>} text="Patterns need purchases to learn from."
      points={['When and where you spend', 'What was worth it', 'Where the month is heading']} />
    case 'save': return <Soon section="save" title={<>Saving<br />ideas</>} text="This part comes after patterns."
      points={['What if you…', 'Goals and a wish list', 'Challenges and short lessons']} />
    case 'people': return <Soon section="people" title={<>Mom and<br />friends</>} text="This part comes after budgets."
      points={['Mom’s list and her bill', 'Who owes you, and whom you owe', 'Paying back in parts']} />
  }
}

function UpdateBanner() {
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const { needRefresh: [ready, setReady], updateServiceWorker } = useRegisterSW({ onRegisteredSW: (_url, r) => { registration.current = r } })
  useEffect(() => {
    const check = () => { if (!document.hidden && navigator.onLine) registration.current?.update().catch(() => {}) }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  if (!ready) return null
  return (
    <div className="update" role="status" data-section="home">
      <Card tone="success"><b>New version ready</b><p>Your data stays as it is.</p>
        <div className="pair"><Button onClick={() => void updateServiceWorker(true)}>Update</Button><Button quiet onClick={() => setReady(false)}>Later</Button></div>
      </Card>
    </div>
  )
}

export function App() {
  const route = useRoute()
  const [unlocked, setUnlocked] = useState(false)
  /** After the first unlock the screens stay in memory behind the lock, so half-typed text is not lost. */
  const [opened, setOpened] = useState(false)
  const state = useLiveQuery(async () => ({
    ready: (await db.settings.count()) > 0,
    passcode: (await db.device.get('passcode')) !== undefined,
  }))
  const unlock = useCallback(() => { setUnlocked(true); setOpened(true) }, [])
  const lock = useCallback(() => setUnlocked(false), [])

  useEffect(() => {
    let hiddenAt: number | null = null
    const root = document.documentElement
    const change = () => {
      if (document.hidden) {
        hiddenAt ??= Date.now()
        root.dataset.covered = 'true'
        return
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= LOCK_AFTER_MS) setUnlocked(false)
      hiddenAt = null
      // Two frames, so the lock is drawn before the cover goes away.
      requestAnimationFrame(() => requestAnimationFrame(() => { if (!document.hidden) delete root.dataset.covered }))
    }
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])

  if (!state) return null
  if (!state.ready) return <><Setup onReady={unlock} /><UpdateBanner /></>
  if (!state.passcode)
    return (
      <Screen section="home" nav={false} title="Lock it">
        <NewPasscode onDone={async (c) => { await db.device.put({ key: 'passcode', value: await hashPasscode(c) }); unlock() }} />
        <p className="note">Backups don’t include a passcode, so choose a new one.</p>
      </Screen>
    )
  const section = TABS.find(([r]) => r === route)?.[2] ?? (route === 'calendar-test' ? 'sorbet' : 'home')
  return (
    <>
      {!unlocked && <Lock onUnlock={unlock} />}
      {(unlocked || opened) && (
        <div hidden={!unlocked}>
          <CurrentScreen key={route} route={route} onLock={lock} />
          <nav className="tabs" data-section={section} aria-label="Main">
            {TABS.map(([r, label]) => {
              const current = r === route || (r === 'home' && !TABS.some(([t]) => t === route))
              return <a key={r} href={`#/${r}`} className={r === 'add' ? 'add' : ''} aria-current={current ? 'page' : undefined}>{label}</a>
            })}
          </nav>
        </div>
      )}
      <UpdateBanner />
    </>
  )
}
