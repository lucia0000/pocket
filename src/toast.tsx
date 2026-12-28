import { useEffect, useSyncExternalStore } from 'react'
import type { Undo } from './actions'

interface Toast { id: number; text: string; undo?: Undo }
let current: Toast | null = null
let count = 0
const listeners = new Set<() => void>()
const set = (t: Toast | null) => { current = t; listeners.forEach((l) => l()) }
export const toast = (text: string, undo?: Undo) => set({ id: ++count, text, ...(undo ? { undo } : {}) })

/** Runs a change and says what happened. Returns false when it could not be saved. */
export async function run(text: string, action: () => Promise<Undo | void>): Promise<boolean> {
  try {
    toast(text, (await action()) ?? undefined)
    return true
  } catch {
    toast('That could not be saved. Please try again.')
    return false
  }
}

export function ToastBar() {
  const t = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => current)
  useEffect(() => {
    if (!t) return
    const timer = setTimeout(() => { if (current?.id === t.id) set(null) }, t.undo ? 10_000 : 4_000)
    return () => clearTimeout(timer)
  }, [t])
  if (!t) return <div className="toast-area" role="status" />
  const { undo } = t
  return (
    <div className="toast-area" role="status">
      <div className="toast">
        <span>{t.text}</span>
        {undo && <button type="button" onClick={() => { set(null); void run('Undone.', undo) }}>Undo</button>}
      </div>
    </div>
  )
}
