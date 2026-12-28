import { useEffect, useState } from 'react'
import { db } from '../db'
import { tryUnlock } from '../passcode'
import { Button, Card, Keypad, Screen } from '../ui'

export async function eraseEverything() {
  await db.delete()
  localStorage.clear()
  location.hash = ''
  location.reload()
}

export function EraseCard({ onCancel }: { onCancel: () => void }) {
  const [typed, setTyped] = useState('')
  return (
    <Card tone="danger">
      <b>Erase Pocket on this phone?</b>
      <p>Every balance and entry here will be deleted. Only a backup file you saved can bring them back.</p>
      <div className="field">
        <label htmlFor="erase">Type ERASE to confirm</label>
        <input id="erase" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </div>
      <Button disabled={typed.trim().toUpperCase() !== 'ERASE'} onClick={() => void eraseEverything()}>Erase everything</Button>
      <Button quiet onClick={onCancel}>Keep my data</Button>
    </Card>
  )
}

export function Lock({ onUnlock }: { onUnlock: () => void }) {
  const [message, setMessage] = useState<string>()
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const seconds = Math.ceil((waitUntil - now) / 1000)

  useEffect(() => {
    if (!waitUntil) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waitUntil])

  const submit = async (code: string) => {
    setBusy(true)
    try {
      const r = await tryUnlock(db, code)
      if (r.ok) return onUnlock()
      setNow(Date.now())
      setWaitUntil(r.waitUntil)
      setMessage('That’s not it. Try again.')
    } catch {
      setMessage('Something went wrong. Close Pocket and open it again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Screen section="home" nav={false} title="Pocket">
      {forgot ? <EraseCard onCancel={() => setForgot(false)} /> : (
        <>
          <Keypad title="Your passcode" busy={busy || seconds > 0}
            message={seconds > 0 ? `Wait ${seconds} seconds, then try again.` : message}
            onSubmit={(c) => void submit(c)} />
          <Button quiet onClick={() => setForgot(true)}>I forgot my passcode</Button>
        </>
      )}
    </Screen>
  )
}
