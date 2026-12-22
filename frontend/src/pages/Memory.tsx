import { useState } from 'react'
import { Brain, Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { checkPreference } from '../lib/checks'
import { fmtDateTime, titleCase } from '../lib/utils'
import { Page } from '../components/Layout'
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Input, Label, PageHeader, Select, Spinner } from '../components/ui'

const HELP: Record<string, string> = {
  home_city: 'Where trips start, like Islamabad',
  stay_tier: 'budget, standard, comfort or luxury',
  transport_mode: 'own_car, hired_car, bus or flight',
  travellers: 'Usual group size',
  interests: 'Separate with commas: scenic, food',
  max_drive_hours: 'Longest drive you want in one day',
}
const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v))

function parse(key: string, raw: string): unknown {
  if (key === 'interests') return raw.split(',').map((s) => s.trim()).filter(Boolean)
  if (key === 'travellers' || key === 'max_drive_hours') return Number(raw)
  return raw.trim()
}

export default function Memory() {
  const { userId } = useUser()
  const prefs = useAsync(() => api.preferences(userId), [userId])
  const [editKey, setEditKey] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const existing = new Set(prefs.data?.preferences.map((p) => p.key))
  const free = (prefs.data?.allowed_keys ?? []).filter((k) => !existing.has(k))

  async function save() {
    if (!editKey || !value.trim()) return
    const problem = checkPreference(editKey, value)
    if (problem) { setErr(problem); return }
    setSaving(true)
    setErr(null)
    try {
      await api.setPreferences(userId, { [editKey]: parse(editKey, value) })
      setEditKey(null)
      setValue('')
      prefs.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(key?: string) {
    if (!key && !confirm('Delete all your saved preferences?')) return
    setErr(null)
    try {
      await api.deletePreference(userId, key)
      prefs.reload()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Page>
      <PageHeader title="Preferences" subtitle="Used when your request leaves something out." />
      {prefs.loading && <Spinner />}
      {prefs.error && <ErrorState message={prefs.error} onRetry={prefs.reload} />}
      {prefs.data && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHeader title="Saved" icon={<Brain className="size-4" />}
              action={prefs.data.preferences.length > 0 && <Button size="sm" variant="danger" onClick={() => remove()}><Trash2 className="size-3.5" />Delete all</Button>} />
            {prefs.data.preferences.length === 0 ? (
              <div className="p-5"><EmptyState title="Nothing saved yet">Add one on the right, or approve a trip.</EmptyState></div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {prefs.data.preferences.map((p) => (
                  <li key={p.key} className="flex items-center gap-4 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-slate-500">{titleCase(p.key)}</div>
                      <div className="truncate text-sm font-medium text-slate-900">{show(p.value)}</div>
                    </div>
                    <Badge tone={p.source === 'user' ? 'violet' : 'accent'}>{p.source === 'user' ? 'Added by you' : 'From a trip you approved'}</Badge>
                    <span className="hidden text-xs text-slate-400 sm:block">{fmtDateTime(p.updated_at)}</span>
                    <button className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Edit"
                      onClick={() => { setEditKey(p.key); setValue(show(p.value)) }}><Pencil className="size-4" /></button>
                    <button className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Delete"
                      onClick={() => remove(p.key)}><Trash2 className="size-4" /></button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="self-start p-5">
            <div className="flex items-center gap-2 text-sm font-semibold"><Plus className="size-4" />{editKey && existing.has(editKey) ? 'Edit preference' : 'Add a preference'}</div>
            <div className="mt-4 space-y-3">
              <div>
                <Label>Key</Label>
                <Select value={editKey ?? ''} onChange={(e) => { setEditKey(e.target.value || null); setValue('') }}>
                  <option value="">Pick one</option>
                  {editKey && existing.has(editKey) && <option value={editKey}>{titleCase(editKey)}</option>}
                  {free.map((k) => <option key={k} value={k}>{titleCase(k)}</option>)}
                </Select>
              </div>
              {editKey && (
                <div>
                  <Label hint={HELP[editKey]}>Value</Label>
                  <Input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
                </div>
              )}
              <Button className="w-full" disabled={!editKey || !value.trim()} loading={saving} onClick={save}>Save</Button>
              {err && <ErrorState message={err} />}
            </div>
          </Card>
        </div>
      )}
    </Page>
  )
}
