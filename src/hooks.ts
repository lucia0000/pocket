import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { readAll } from './backup'
import { localDay } from './domain/dates'
import { makeFiles, type Drawing } from './picture'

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

/** Image and PDF of a drawing, made ahead of the tap. `key` says when it changed. */
export function useFiles(key: string, name: string, draw: (key: string) => Drawing) {
  const [files, setFiles] = useState<{ key: string; image: File; pdf: File } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    setFailed(false)
    const timer = setTimeout(() => {
      makeFiles(draw(key), name).then((f) => { if (live) setFiles({ key, ...f }) }, () => { if (live) setFailed(true) })
    }, 150)
    return () => { live = false; clearTimeout(timer) }
  }, [key, name, draw])
  return { ready: files?.key === key ? files : null, failed }
}
