import { useRef, useState } from 'react'
import { db } from '../db'
import { parseBackup, restoreBackup, type Backup } from '../backup'
import { balances } from '../domain/accounts'
import { formatMoney } from '../domain/money'
import { formatDateTime } from '../domain/dates'
import { Button, Card, Row } from '../ui'

export function Restore({ replaces, onRestored }: { replaces: boolean; onRestored?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState<Backup | null>(null)
  const [message, setMessage] = useState('')

  const choose = async (file?: File) => {
    setFound(null)
    setMessage('')
    if (!file) return
    try {
      setFound(parseBackup(await file.text()))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'This file could not be read.')
    }
  }
  const restore = async () => {
    if (!found) return
    try {
      await restoreBackup(db, found)
      setFound(null)
      setMessage('Restored. Everything from the backup is back.')
      onRestored?.()
    } catch {
      setMessage('Restoring did not work. Your data was not changed.')
    }
  }
  const b = found && balances(found.data.accounts, found.data.entries)
  return (
    <>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Backup file"
        onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      <Button quiet onClick={() => input.current?.click()}>Choose a backup file</Button>
      {message && <p role="status" className="note">{message}</p>}
      {found && b && (
        <Card tone="soft">
          <b>What’s inside</b>
          <Row label="Made on" value={formatDateTime(Date.parse(found.exportedAt))} />
          <Row label="Entries" value={found.data.entries.length} />
          <Row label="€ Spending" value={formatMoney(b['eur-spending'], 'EUR')} />
          <Row label="€ Saving" value={formatMoney(b['eur-saving'], 'EUR')} />
          <Row label="$ Spending" value={formatMoney(b['usd-spending'], 'USD')} />
          <Row label="$ Saving" value={formatMoney(b['usd-saving'], 'USD')} />
          {replaces && <p>This replaces everything now in Pocket. It can’t be undone.</p>}
          <Button onClick={() => void restore()}>{replaces ? 'Replace my data' : 'Restore this backup'}</Button>
          <Button quiet onClick={() => setFound(null)}>Cancel</Button>
        </Card>
      )}
    </>
  )
}
