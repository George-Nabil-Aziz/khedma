import { useSyncExternalStore } from 'react'
import { get, setMany } from 'idb-keyval'
import { supabase } from './supabase'
import { detectExpenses, isSeparator, type Expense, type ParsedJournal, type TagLike } from './journal'

export { isSeparator, normalizeAr, highlightRanges, parseJournal, detectExpenses, tagsOf } from './journal'
export type { Expense, ParsedDay, ParsedPeriod, ParsedJournal } from './journal'

/*
 * الخروجات: a journal of car outings. Periods ("Matrix Car 1") hold days; each day has a label, its
 * lines and the expenses; tags (people / places) are found in the text. Admins, and members who joined
 * with a code (046), read; only admins write (047). Like trips, everything is cached in IndexedDB so it
 * can be read offline, but a change needs a connection: it goes to Supabase, then all is pulled again.
 */

export type OutingPeriod = { id: string; name: string; note: string | null; created_at: string; updated_at: string }
export type OutingDay = { id: string; period_id: string | null; day: string; label: string; lines: string[]; expenses: Expense[]; created_at: string; updated_at: string }
export type OutingTag = TagLike & { created_at: string }
export type DayInput = { period_id: string | null; day: string; label: string; lines: string[]; expenses: Expense[] }

type OutingsState = { periods: OutingPeriod[]; days: OutingDay[]; tags: OutingTag[]; loading: boolean; loaded: boolean; error: string | null }

const EMPTY: OutingsState = { periods: [], days: [], tags: [], loading: false, loaded: false, error: null }
let state: OutingsState = EMPTY
const listeners = new Set<() => void>()

function set(patch: Partial<OutingsState>) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}

export function useOutings() {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Cached copy first, then the newest from the server when online. */
export async function loadOutings() {
  if (!state.loaded) {
    const cached = await get<Pick<OutingsState, 'periods' | 'days' | 'tags'>>('outings').catch(() => undefined)
    set({ ...(cached ?? {}), loaded: true })
  }
  await refreshOutings()
}

export async function refreshOutings() {
  if (!navigator.onLine) return
  set({ loading: true, error: null })
  const [periods, days, tags] = await Promise.all([
    supabase.from('outing_periods').select('*').order('created_at'),
    supabase.from('outing_days').select('*').order('day', { ascending: false }).limit(5000),
    supabase.from('outing_tags').select('*').order('name'),
  ])
  const error = periods.error ?? days.error ?? tags.error
  if (error) return set({ loading: false, error: error.message })
  const data = {
    periods: periods.data as OutingPeriod[],
    days: (days.data as OutingDay[]).map(d => ({ ...d, lines: (d.lines ?? []).filter(l => !isSeparator(l)), expenses: ((d.expenses ?? []) as Expense[]).map(e => ({ amount: Number(e.amount), note: e.note ?? '' })) })),
    tags: tags.data as OutingTag[],
  }
  set({ ...data, loading: false })
  setMany([['outings', data]]).catch(() => {})
}

async function run(change: PromiseLike<{ error: { message: string } | null }>): Promise<string | null> {
  const { error } = await change
  if (error) return error.message
  await refreshOutings()
  return null
}

const now = () => new Date().toISOString()

// ---- periods -------------------------------------------------------------------------------------

export async function createPeriod(name: string, note: string): Promise<{ id: string } | { error: string }> {
  const { data, error } = await supabase.from('outing_periods').insert({ name: name.trim(), note: note.trim() || null }).select('id').single()
  if (error) return { error: error.message }
  await refreshOutings()
  return { id: (data as { id: string }).id }
}

export const updatePeriod = (id: string, name: string, note: string) =>
  run(supabase.from('outing_periods').update({ name: name.trim(), note: note.trim() || null, updated_at: now() }).eq('id', id))

/** Its days stay, without a period. */
export const deletePeriod = (id: string) => run(supabase.from('outing_periods').delete().eq('id', id))

// ---- days ----------------------------------------------------------------------------------------

/** The day already written for this date (YYYY-MM-DD), if any. */
export const findDay = (iso: string, days: OutingDay[]) => days.find(d => d.day === iso)

const clean = (i: DayInput) => ({ ...i, label: i.label.trim(), lines: i.lines.map(l => l.trim()).filter(l => l && !isSeparator(l)), expenses: i.expenses.filter(e => Number.isFinite(e.amount) && e.amount > 0) })

export async function createDay(input: DayInput): Promise<{ id: string } | { error: string }> {
  const { data, error } = await supabase.from('outing_days').insert(clean(input)).select('id').single()
  if (error) return { error: error.message }
  await refreshOutings()
  return { id: (data as { id: string }).id }
}

export const updateDay = (id: string, input: DayInput) => run(supabase.from('outing_days').update({ ...clean(input), updated_at: now() }).eq('id', id))
export const deleteDay = (id: string) => run(supabase.from('outing_days').delete().eq('id', id))

// ---- tags ----------------------------------------------------------------------------------------

export const createTag = (kind: 'person' | 'place', name: string, aliases: string[]) => run(supabase.from('outing_tags').insert({ kind, name: name.trim(), aliases }))
export const updateTag = (id: string, name: string, aliases: string[]) => run(supabase.from('outing_tags').update({ name: name.trim(), aliases }).eq('id', id))
export const deleteTag = (id: string) => run(supabase.from('outing_tags').delete().eq('id', id))

// ---- import --------------------------------------------------------------------------------------

export type ImportResult = { periods: number; added: number; replaced: number; skipped: number } | { error: string }

/**
 * Writes a parsed journal. Periods are matched by exact name (created when missing, note updated).
 * A date that already exists is left alone ('skip') or has its label, lines and period replaced
 * ('replace'; its stored expenses are kept unless it has none). New days get detectExpenses as a prefill.
 */
export async function importJournal(parsed: ParsedJournal, existing: 'skip' | 'replace'): Promise<ImportResult> {
  const periodIds = new Map(state.periods.map(p => [p.name, p.id]))
  let periods = 0
  for (const p of parsed.periods) {
    // days pasted without a period header: kept with no period
    if (!p.name) continue
    const known = periodIds.get(p.name)
    if (known) {
      if (p.note) {
        const err = await run(supabase.from('outing_periods').update({ note: p.note, updated_at: now() }).eq('id', known))
        if (err) return { error: err }
      }
    } else {
      const r = await createPeriod(p.name, p.note)
      if ('error' in r) return r
      periodIds.set(p.name, r.id)
      periods++
    }
  }

  const byDate = new Map(state.days.map(d => [d.day, d]))
  const rows = new Map<string, DayInput>()
  let added = 0
  let replaced = 0
  let skipped = 0
  for (const p of parsed.periods)
    for (const d of p.days) {
      const old = byDate.get(d.day)
      if (rows.has(d.day) || (old && existing === 'skip')) {
        skipped++ // already there, or the same date twice in the text (the first one wins)
        continue
      }
      const expenses = old && old.expenses.length > 0 ? old.expenses : detectExpenses(d.lines)
      rows.set(d.day, { period_id: periodIds.get(p.name) ?? null, day: d.day, label: d.label, lines: d.lines, expenses })
      if (old) replaced++
      else added++
    }

  if (rows.size > 0) {
    const { error } = await supabase.from('outing_days').upsert([...rows.values()].map(clean), { onConflict: 'day' })
    if (error) return { error: error.message }
  }
  await refreshOutings()
  return { periods, added, replaced, skipped }
}

// ---- who may use الخروجات: admins and members who joined with a code ----------------------------

let access = false
const accessListeners = new Set<() => void>()

/** True for an admin or an outings member. Hidden (false) until the server says so — and offline. */
export function useOutingsAccess() {
  return useSyncExternalStore(
    l => {
      accessListeners.add(l)
      return () => accessListeners.delete(l)
    },
    () => access,
  )
}

/** Signing out: the next account starts hidden again. */
export function resetOutingsAccess() {
  access = false
  state = EMPTY
  accessListeners.forEach(l => l())
  listeners.forEach(l => l())
}

/** Asks the server once (the sidebar item and the routes follow it). */
export async function refreshOutingsAccess() {
  if (!navigator.onLine) return
  const { data, error } = await supabase.rpc('is_outings_member')
  if (error) return // 046 not run yet, or no connection: stays as it was
  access = data === true
  accessListeners.forEach(l => l())
}

/** A one-time 6-digit code, valid 15 minutes, that gives a colleague the section. */
export async function createOutingsInvite(): Promise<{ ok: true; value: { code: string; expires_at: string } } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc('create_outings_invite')
  if (error) return { ok: false, error: error.message }
  return { ok: true, value: (data as { code: string; expires_at: string }[])[0] }
}

export type OutingsMember = { user_id: string; email: string; display_name: string | null; joined_at: string }

export async function listOutingsMembers(): Promise<OutingsMember[] | string> {
  const { data, error } = await supabase.rpc('admin_list_outings_members')
  return error ? error.message : (data as OutingsMember[])
}

export async function removeOutingsMember(userId: string): Promise<string | null> {
  const { error } = await supabase.rpc('remove_outings_member', { p_user: userId })
  return error ? error.message : null
}

/** A member leaves the section (admins have no membership to leave). */
export async function leaveOutings(): Promise<string | null> {
  const { error } = await supabase.rpc('leave_outings')
  if (error) return error.message
  await refreshOutingsAccess()
  return null
}
