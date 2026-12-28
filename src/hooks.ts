import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { readAll } from './backup'
import { localDay } from './domain/dates'

export const useData = () => useLiveQuery(() => readAll(db))

/** Today's date, refreshed when the app comes back after midnight. */
export function useToday(): string {
  const [today, set] = useState(() => localDay())
  useEffect(() => {
    const check = () => set(localDay())
    const timer = setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [])
  return today
}
export const useLastBackup = () =>
  useLiveQuery(async () => {
    const r = await db.device.get('lastBackupAt')
    return r?.key === 'lastBackupAt' ? r.value : null
  })
