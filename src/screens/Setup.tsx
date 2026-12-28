import { useState } from 'react'
import { completeSetup, db } from '../db'
import { hashPasscode } from '../passcode'
import { isInstalled, isIos } from '../platform'
import { Button, Card, NewPasscode, Screen } from '../ui'
import { BalanceFields, BudgetFields, emptyTexts, toNumbers } from './numbers'
import { Restore } from './Restore'

type Step = 'install' | 'welcome' | 'balances' | 'budget' | 'passcode'

export function Setup({ onReady }: { onReady: () => void }) {
  const [step, setStep] = useState<Step>(isIos() && !isInstalled() ? 'install' : 'welcome')
  const [texts, setTexts] = useState(emptyTexts)
  const [error, setError] = useState('')
  const numbers = toNumbers(texts)
  const next = (s: Step) => { setStep(s); window.scrollTo(0, 0) }

  const finish = async (code: string) => {
    if (!numbers) return
    try {
      await completeSetup(db, numbers, await hashPasscode(code))
      void navigator.storage?.persist?.()
      onReady()
    } catch {
      setError('Pocket could not save on this phone. Check that there is free space, then try again.')
    }
  }

  if (step === 'install')
    return (
      <Screen section="home" nav={false} hero title={<>First, add it<br />to your phone</>}>
        <Card>
          <b>Do this before typing real numbers</b>
          <ol>
            <li>Tap the Share button in Safari. It may be inside the ••• menu.</li>
            <li>Choose “Add to Home Screen”.</li>
            <li>Open Pocket from its new icon.</li>
          </ol>
        </Card>
        <Card tone="soft"><p>Safari and the Home Screen app keep separate data. Anything typed here would not appear there.</p></Card>
        <div className="end"><Button quiet onClick={() => next('welcome')}>Just look around here</Button></div>
      </Screen>
    )
  if (step === 'welcome')
    return (
      <Screen section="home" nav={false} hero title={<>Hi, this is<br />Pocket</>}>
        <Card><p>Your money diary. It works offline and keeps everything on this phone.</p></Card>
        <Card tone="soft"><p>Setup takes about two minutes: four balances, a monthly budget and a passcode.</p></Card>
        <Card><b>Coming back?</b><Restore replaces={false} onRestored={onReady} /></Card>
        <div className="end"><Button onClick={() => next('balances')}>Start fresh</Button></div>
      </Screen>
    )
  if (step === 'balances')
    return (
      <Screen section="home" nav={false} title={<>What’s in your<br />accounts today?</>}>
        <BalanceFields value={texts} onChange={setTexts} />
        <p className="note">Leave one empty if it’s zero. You can fix these later.</p>
        <div className="end">
          <Button disabled={!numbers} onClick={() => next('budget')}>Next</Button>
          <Button quiet onClick={() => next('welcome')}>Back</Button>
        </div>
      </Screen>
    )
  if (step === 'budget')
    return (
      <Screen section="home" nav={false} title={<>Your month,<br />roughly</>}>
        <Card tone="soft"><p>Include rent, bills and subscriptions in the budget. Pocket sets them aside for you later.</p></Card>
        <BudgetFields value={texts} onChange={setTexts} />
        <p className="note">A guess is fine for what you’ve already spent this month. It keeps your first days realistic.</p>
        <div className="end">
          <Button disabled={!numbers} onClick={() => next('passcode')}>Next</Button>
          <Button quiet onClick={() => next('balances')}>Back</Button>
        </div>
      </Screen>
    )
  return (
    <Screen section="home" nav={false} title="Lock it">
      <NewPasscode onDone={(c) => void finish(c)} />
      {error && <p role="alert" className="note">{error}</p>}
      <p className="note">There is no way to recover a forgotten passcode. You would need to erase Pocket and restore a backup.</p>
      <Button quiet onClick={() => next('budget')}>Back</Button>
    </Screen>
  )
}
