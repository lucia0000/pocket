import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { db } from './db'
import { hashPasscode } from './passcode'
import { Button, Card, NewPasscode, Screen, useRoute, type Place, type Route, type Section } from './ui'
import { Setup } from './screens/Setup'
import { Lock } from './screens/Lock'
import { ToastBar } from './toast'
import { Add } from './screens/Add'
import { Entries, EntryScreen } from './screens/Entries'
import { Correct, MoneyInScreen, Split, TransferScreen } from './screens/Money'
import { EditRepeat, Repeats } from './screens/Repeats'
import { BudgetScreen } from './screens/Budget'
import { CalendarScreen, CheckInScreen } from './screens/Calendar'
import { Subscriptions } from './screens/Subs'
import { BillScreen, FriendScreen, NewIouScreen, People } from './screens/People'
import { Behind, FeelScreen, ForecastScreen, Patterns, StoryScreen, WhenScreen, WhereScreen, WhyScreen } from './screens/Patterns'
import { Categories } from './screens/Categories'
import { ChallengesScreen, GoalsScreen, LessonsScreen, Save, WhatIfScreen, WishesScreen } from './screens/Save'
import { CostsScreen, DiscountsScreen, FlatScreen, GiftsScreen, LastScreen, ReturnsScreen, SellScreen, Student, UsesScreen } from './screens/Student'
import { TripAdd, TripScreen, TripsScreen } from './screens/Trips'
import { ExportScreen } from './screens/Export'
import { Accounts, Home } from './screens/Main'
import { BackupScreen, Numbers, Passcode, Settings } from './screens/Settings'

const LOCK_AFTER_MS = 60_000
const TABS: [Route, string, Section][] = [
  ['home', 'Home', 'home'], ['add', 'Add', 'add'], ['patterns', 'Patterns', 'patterns'], ['save', 'Save', 'save'], ['people', 'People', 'people'],
]

const UNDER_PEOPLE: Route[] = ['people', 'bill', 'friend', 'iou']
const UNDER_PATTERNS: Route[] = ['patterns', 'when', 'where', 'feel', 'why', 'forecast', 'story', 'behind']
const UNDER_SAVE: Route[] = ['save', 'whatif', 'goals', 'wishes', 'challenges', 'lessons']
const UNDER_ADD: Route[] = ['add', 'entry', 'money-in', 'split', 'transfer', 'repeats', 'shortcut', 'recurring', 'categories']

function CurrentScreen({ place, onLock }: { place: Place; onLock: () => void }) {
  switch (place.name) {
    case 'home': return <Home />
    case 'accounts': return <Accounts />
    case 'settings': return <Settings onLock={onLock} />
    case 'export': return <ExportScreen />
    case 'numbers': return <Numbers />
    case 'backup': return <BackupScreen />
    case 'passcode': return <Passcode />
    case 'add': return <Add param={place.param} />
    case 'entries': return <Entries />
    case 'entry': return <EntryScreen id={place.param} />
    case 'money-in': return <MoneyInScreen />
    case 'split': return <Split id={place.param} />
    case 'transfer': return <TransferScreen fromSaving={place.param === 'from-saving'} />
    case 'correct': return <Correct account={place.param} />
    case 'repeats': return <Repeats />
    case 'shortcut': return <EditRepeat monthly={false} id={place.param} />
    case 'recurring': return <EditRepeat monthly id={place.param} />
    case 'budget': return <BudgetScreen />
    case 'subs': return <Subscriptions />
    case 'calendar': return <CalendarScreen />
    case 'checkin': return <CheckInScreen />
    case 'categories': return <Categories />
    case 'patterns': return <Patterns />
    case 'when': return <WhenScreen />
    case 'where': return <WhereScreen />
    case 'feel': return <FeelScreen />
    case 'why': return <WhyScreen />
    case 'forecast': return <ForecastScreen />
    case 'story': return <StoryScreen />
    case 'behind': return <Behind />
    case 'save': return <Save />
    case 'whatif': return <WhatIfScreen />
    case 'goals': return <GoalsScreen />
    case 'wishes': return <WishesScreen />
    case 'challenges': return <ChallengesScreen />
    case 'lessons': return <LessonsScreen />
    case 'trips': return <TripsScreen />
    case 'trip': return <TripScreen key={place.param} id={place.param} />
    case 'trip-add': return <TripAdd id={place.param} />
    case 'student': return <Student />
    case 'last': return <LastScreen />
    case 'costs': return <CostsScreen />
    case 'gifts': return <GiftsScreen />
    case 'flat': return <FlatScreen />
    case 'uses': return <UsesScreen />
    case 'sell': return <SellScreen />
    case 'returns': return <ReturnsScreen />
    case 'discounts': return <DiscountsScreen />
    case 'people': return <People param={place.param} />
    case 'bill': return <BillScreen id={place.param} />
    case 'friend': return <FriendScreen id={place.param} />
    case 'iou': return <NewIouScreen param={place.param} />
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
  const place = useRoute()
  const route = place.name
  const [unlocked, setUnlocked] = useState(false)
  /** After the first unlock the screens stay in memory behind the lock, so half-typed text is not lost. */
  const [opened, setOpened] = useState(false)
  const state = useLiveQuery(async () => ({
    ready: (await db.settings.count()) > 0,
    passcode: (await db.device.get('passcode')) !== undefined,
  }))
  /** Tells VoiceOver which screen just opened. The first one is left to the lock. */
  const shown = useRef(location.hash)
  useEffect(() => {
    if (shown.current === location.hash) return
    shown.current = location.hash
    document.querySelector<HTMLElement>('main:not([hidden] *) h1')?.focus({ preventScroll: true })
  }, [place])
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
  const tab = UNDER_ADD.includes(route) ? 'add' : UNDER_PEOPLE.includes(route) ? 'people' : UNDER_PATTERNS.includes(route) ? 'patterns' : UNDER_SAVE.includes(route) ? 'save' : (TABS.find(([r]) => r === route)?.[0] ?? 'home')
  const section = ['subs', 'trips', 'trip', 'trip-add'].includes(route) ? 'sorbet' : TABS.find(([r]) => r === tab)![2]
  return (
    <>
      {!unlocked && <Lock onUnlock={unlock} />}
      {(unlocked || opened) && (
        <div hidden={!unlocked}>
          <CurrentScreen key={`${route}/${place.param}`} place={place} onLock={lock} />
          <ToastBar />
          <nav className="tabs" data-section={section} aria-label="Main">
            {TABS.map(([r, label]) => {
              const current = r === tab
              return <a key={r} href={`#/${r}`} className={r === 'add' ? 'add' : ''} aria-current={current ? 'page' : undefined}>{label}</a>
            })}
          </nav>
        </div>
      )}
      <UpdateBanner />
    </>
  )
}
