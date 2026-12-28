import { useState } from 'react'
import { db } from '../db'
import { plainNote, type Category } from '../domain/categories'
import { useData } from '../hooks'
import { run } from '../toast'
import { Button, Card, Chip, Screen, TextField } from '../ui'

export function Categories() {
  const data = useData()
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  if (!data) return <Screen section="add" back="settings" title="Categories">{null}</Screen>
  const list = [...data.categories].sort((a, b) => a.order - b.order)
  const taken = (n: string, except?: string) => list.some((c) => c.id !== except && plainNote(c.name) === plainNote(n))
  const used = (id: string) => [...data.entries, ...data.shortcuts, ...data.recurring].some((x) => x.category === id)
  const put = (text: string, old: Category, next: Category) => run(text, async () => { await db.categories.put(next); return async () => { await db.categories.put(old) } })
  const add = async () => {
    const c: Category = { id: crypto.randomUUID(), name: name.trim(), order: Math.max(-1, ...list.map((x) => x.order)) + 1, hidden: false }
    if (await run(`${c.name} added.`, async () => { await db.categories.add(c); return () => db.categories.delete(c.id) })) setName('')
  }
  return (
    <Screen section="add" back="settings" title="Categories">
      <Card>
        <TextField label="New category" value={name} onChange={setName} placeholder="Pets, music…" />
        {name.trim() !== '' && taken(name) && <small>You already have that one.</small>}
        <Button disabled={!name.trim() || taken(name)} onClick={() => void add()}>Add category</Button>
      </Card>
      {list.map((c) => (
        <Card key={c.id}>
          <button type="button" className="review" aria-expanded={editing === c.id} onClick={() => { setEditing(editing === c.id ? null : c.id); setNewName(c.name) }}>
            <span className="row"><span>{c.name}</span><small>{c.hidden ? 'Hidden' : editing === c.id ? 'Close' : 'Change'}</small></span>
          </button>
          {editing === c.id && (
            <>
              <TextField label="Name" value={newName} onChange={setNewName} />
              {newName.trim() !== '' && taken(newName, c.id) && <small>You already have that one.</small>}
              <Button disabled={!newName.trim() || newName.trim() === c.name || taken(newName, c.id)}
                onClick={() => void put('Renamed.', c, { ...c, name: newName.trim() }).then((ok) => { if (ok) setEditing(null) })}>Save name</Button>
              <div className="chips">
                <Chip on={c.hidden} onClick={() => void put(c.hidden ? 'Shown again.' : 'Hidden. Old entries keep it.', c, { ...c, hidden: !c.hidden })}>Hide when adding</Chip>
                {!used(c.id) && <Chip onClick={() => void run('Deleted.', async () => { await db.categories.delete(c.id); return async () => { await db.categories.put(c) } })}>Delete</Chip>}
              </div>
            </>
          )}
        </Card>
      ))}
    </Screen>
  )
}
