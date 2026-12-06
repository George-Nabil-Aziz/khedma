import { useSyncExternalStore } from 'react'
import { clear, get, setMany } from 'idb-keyval'
import { CORE_FIELDS, TEXT_FIELDS, supabase, type Child, type ChildInput, type ClassInfo, type CustomField, type FieldType, type Profile, type SheetInfo } from './supabase'
import { load, save } from './storage'
import { FRIDAY, iso, setYearEndWeeks } from './serviceYear'
import { resetTrips } from './trips'
import { refreshMassAccess, resetMassAccess } from './mass'
import { refreshOutingsAccess, resetOutingsAccess } from './outings'

/*
 * Offline-first store.
 * - `rows` is the last copy pulled from Supabase, kept in IndexedDB so the list works offline.
 * - Every add/edit goes into `outbox` first, then sync() pushes it when the device is online.
 * - An edit carries the row as it was when the edit started (`base`). If someone else changed
 *   the same field on the server meanwhile, the edit moves to `conflicts` for the user to decide.
 * - Edits are compared field by field on a "flat" view of the child: built-in columns by name,
 *   custom columns as "x:<key>" (they live inside the `extra` jsonb column).
 */

export type Flat = Record<string, unknown>

export type InsertOp = { kind: 'insert'; client_id: string; class_id: string; data: ChildInput; queued_at: string; error?: string }
export type UpdateOp = { kind: 'update'; client_id: string; base: Child; changes: Flat; queued_at: string; error?: string }
export type Op = InsertOp | UpdateOp

export type Conflict = {
  client_id: string
  base: Child
  changes: Flat
  server: Child | null // null = deleted on the server
  fields: string[]
}

type State = {
  rows: Child[]
  fields: CustomField[]
  classes: ClassInfo[]
  /** My name and photo (shown in the sidebar). */
  profile: Profile | null
  /** The class shown on screen (chosen per device). */
  currentClass: string | null
  outbox: Op[]
  conflicts: Conflict[]
  lastSyncAt: string | null
  syncing: boolean
  online: boolean
  loaded: boolean
  syncError: string | null
  /** A class was just opened and its first sync has not finished yet. */
  classLoading: boolean
  /** متابعة ticks from the server, keyed by attKey(child, date, kind). */
  attendance: Record<string, boolean>
  /** الافتقاد: phone call or home visit, keyed like attendance (visit ticks only). */
  visitTypes: Record<string, VisitType>
  /** متابعة ticks made on this device and not sent yet. */
  attOutbox: AttOp[]
  attError: string | null
  /** Fridays marked as communion / club days, keyed by dayKey(class, date, kind). */
  dayMarks: Record<string, boolean>
  /** Communion / club marks made on this device and not sent yet. */
  dayOutbox: DayOp[]
  /** Fridays added to (or taken off) the end of every service year — set by an admin. */
  yearEndWeeks: number
  /** The admin's column layout — what "default" in the columns menu goes back to; null = built-in. */
  columnDefaults: ColumnLayout | null
}

/**
 * The children table's columns: their order and which are hidden (column ids). `removed`: built-in
 * columns an admin took out of the app (the table, the child's page and form, the export) — their
 * data stays, and an admin can bring them back.
 */
export type ColumnLayout = {
  order: string[]
  hidden: string[]
  removed?: string[]
  /** The كشف الأولاد's columns ticked by default (its column ids) — "رجّع الافتراضي" goes back to them. */
  export?: string[]
  /** The كشف الأولاد's order, block by block: column ids, 'address' for العنوان's parts, 'phones' for the phones. */
  exportOrder?: string[]
}

/** Two ticks per child per Friday: الحضور (attendance) and الافتقاد (visit). */
export type FollowUpKind = 'attendance' | 'visit'

/** How a الافتقاد was done: a phone call or a home visit. */
export type VisitType = 'phone' | 'home'

/** `visit`: for a الافتقاد tick, how it was done (missing on الحضور ticks and older ones). */
export type AttOp = { child: string; date: string; kind: FollowUpKind; checked: boolean; visit?: VisitType | null; queued_at: string }

export const attKey = (child: string, date: string, kind: FollowUpKind) => `${child}|${date}|${kind}`

let state: State = {
  rows: [],
  fields: [],
  classes: [],
  profile: null,
  currentClass: load('class') || null,
  outbox: [],
  conflicts: [],
  lastSyncAt: null,
  syncing: false,
  online: navigator.onLine,
  loaded: false,
  syncError: null,
  classLoading: false,
  attendance: {},
  visitTypes: {},
  attOutbox: [],
  attError: null,
  dayMarks: {},
  dayOutbox: [],
  yearEndWeeks: 0,
  columnDefaults: null,
}

const listeners = new Set<() => void>()

function set(patch: Partial<State>, persist = true) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
  if (persist) {
    setMany([
      ['rows', state.rows],
      ['fields', state.fields],
      ['classes', state.classes],
      ['profile', state.profile],
      ['outbox', state.outbox],
      ['conflicts', state.conflicts],
      ['lastSyncAt', state.lastSyncAt],
      ['followUp', state.attendance],
      ['visitTypes', state.visitTypes],
      ['attOutbox', state.attOutbox],
      ['dayMarks', state.dayMarks],
      ['dayOutbox', state.dayOutbox],
      ['yearEndWeeks', state.yearEndWeeks],
      ['columnDefaults', state.columnDefaults],
    ]).catch(() => {})
  }
}

/** The store outside React. */
export const getState = () => state

export function useStore() {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

// ---- flat view -------------------------------------------------------------

export const X = 'x:'

/** Fills defaults so rows cached by an older version (or before the SQL migration) still work. */
function normalize<T extends ChildInput>(row: T): T {
  return { ...row, phones: Array.isArray(row.phones) ? row.phones : [], primary_contacts: Array.isArray(row.primary_contacts) ? row.primary_contacts : [], photo: row.photo ?? null, other_address: row.other_address ?? null, position: row.position ?? null, extra: row.extra ?? {} }
}

function toFlat(c: ChildInput): Flat {
  const out: Flat = {}
  for (const f of CORE_FIELDS) out[f] = c[f] ?? null
  for (const [k, v] of Object.entries(c.extra ?? {})) out[X + k] = v ?? null
  return out
}

export function flatGet(c: ChildInput, key: string): unknown {
  return key.startsWith(X) ? (c.extra?.[key.slice(X.length)] ?? null) : ((c as unknown as Flat)[key] ?? null)
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

function diff(from: ChildInput, to: ChildInput): Flat {
  const a = toFlat(from)
  const b = toFlat(to)
  const out: Flat = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) out[k] = b[k] ?? null
  return out
}

function applyFlat<T extends ChildInput>(row: T, changes: Flat): T {
  const next = { ...row, extra: { ...(row.extra ?? {}) } }
  for (const [k, v] of Object.entries(changes)) {
    if (k.startsWith(X)) next.extra[k.slice(X.length)] = v
    else (next as unknown as Flat)[k] = v
  }
  return next
}

function pick(input: ChildInput): ChildInput {
  const out = { full_name: input.full_name, phones: input.phones ?? [], primary_contacts: input.primary_contacts ?? [], photo: input.photo ?? null, other_address: input.other_address ?? null, position: input.position ?? null, extra: input.extra ?? {} } as ChildInput
  for (const f of TEXT_FIELDS) out[f] = input[f] ?? null
  return out
}

// ---- lifecycle -------------------------------------------------------------

let started = false // this account's data is loaded (or loading); sign-out clears it
let listening = false

export async function startStore(userId: string) {
  if (started) return
  started = true
  if ((await get<string>('owner').catch(() => undefined)) !== userId) {
    await clear().catch(() => {})
    save('class', '')
    state = { ...state, currentClass: null }
    await setMany([['owner', userId]]).catch(() => {})
  }
  const [rows, fields, outbox, conflicts, lastSyncAt, attendance, attOutbox, classes, profile, dayMarks, dayOutbox, yearEndWeeks, columnDefaults, visitTypes] = await Promise.all([
    get<Child[]>('rows'),
    get<CustomField[]>('fields'),
    get<Op[]>('outbox'),
    get<Conflict[]>('conflicts'),
    get<string>('lastSyncAt'),
    get<Record<string, boolean>>('followUp'),
    get<AttOp[]>('attOutbox'),
    get<ClassInfo[]>('classes'),
    get<Profile>('profile'),
    get<Record<string, boolean>>('dayMarks'),
    get<DayOp[]>('dayOutbox'),
    get<number>('yearEndWeeks'),
    get<ColumnLayout>('columnDefaults'),
    get<Record<string, VisitType>>('visitTypes'),
  ]).catch(() => [] as undefined[])
  set(
    {
      rows: (rows ?? []).map(normalize),
      fields: fields ?? [],
      outbox: outbox ?? [],
      conflicts: conflicts ?? [],
      lastSyncAt: lastSyncAt ?? null,
      attendance: attendance ?? {},
      attOutbox: (attOutbox ?? []).filter(o => o.kind), // drop ticks queued by an older version
      classes: classes ?? [],
      dayMarks: dayMarks ?? {},
      // marks queued by an older version were communion-only: { communion } instead of { kind, on }
      dayOutbox: (dayOutbox ?? []).map(o => (o.kind ? o : { ...o, kind: 'communion' as const, on: (o as unknown as { communion: boolean }).communion })),
      profile: profile ?? null,
      yearEndWeeks: setWeeks(yearEndWeeks ?? 0),
      columnDefaults: columnDefaults ?? null,
      visitTypes: visitTypes ?? {},
      loaded: true,
    },
    false,
  )

  // once per page: they outlive a sign-out, and sync() does nothing until the next account is loaded
  if (!listening) {
    listening = true
    window.addEventListener('online', () => {
      set({ online: true }, false)
      sync()
    })
    window.addEventListener('offline', () => set({ online: false }, false))
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync())
    setInterval(sync, 60_000)
  }
  sync()
}

/** Wipes every local copy of the children data (used on sign-out). */
export async function resetStore() {
  await clear().catch(() => {})
  save('class', '')
  save('lastActive', '') // the idle sign-out clock (idle.ts) starts again at the next sign-in
  resetTrips()
  resetMassAccess()
  resetOutingsAccess()
  openedDefault = false // the next user to sign in gets their own ⭐ class
  // The next account signing in without a refresh loads its own data again. Until then nothing
  // syncs (loaded: false): signed out, a sync would store an empty class list, and the next
  // account would open on "no class yet".
  started = false
  set(
    { loaded: false, rows: [], fields: [], classes: [], profile: null, currentClass: null, outbox: [], conflicts: [], lastSyncAt: null, syncError: null, classLoading: false, attendance: {}, visitTypes: {}, attOutbox: [], attError: null, dayMarks: {}, dayOutbox: [], yearEndWeeks: setWeeks(0), columnDefaults: null },
    false,
  )
}

// ---- my profile -------------------------------------------------------------

async function myId() {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.id ?? null
}

async function pullProfile() {
  const id = await myId()
  if (!id) return
  // '*': still works before 033 adds export_columns
  const { data, error } = await supabase.from('profiles').select('*').eq('user_id', id).maybeSingle()
  if (error) throw isNetworkError(error.message) ? new Offline() : new Error(error.message)
  const row = data as Profile | null
  set({ profile: { display_name: row?.display_name ?? null, photo: row?.photo ?? null, export_columns: row?.export_columns ?? {} } })
}

/** Name and photo; needs a connection. */
export async function saveProfile(profile: Profile): Promise<string | null> {
  const id = await myId()
  if (!id) return 'not signed in'
  const { error } = await supabase.from('profiles').upsert({ user_id: id, display_name: profile.display_name, photo: profile.photo })
  if (error) return error.message
  set({ profile: { ...state.profile, ...profile } })
  return null
}

/** التصدير → العواميد: my columns for a class (null = back to the default), kept on my account. Needs a connection. */
export async function saveExportColumns(classId: string, columns: string[] | null): Promise<string | null> {
  const id = await myId()
  if (!id) return 'not signed in'
  const next = { ...(state.profile?.export_columns ?? {}) }
  if (columns) next[classId] = columns
  else delete next[classId]
  const { error } = await supabase.from('profiles').upsert({ user_id: id, export_columns: next })
  if (error) return error.message
  set({ profile: { display_name: null, photo: null, ...state.profile, export_columns: next } })
  return null
}

export async function changePassword(password: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ password })
  return error?.message ?? null
}

// ---- الإعدادات ----------------------------------------------------------------

/** serviceYear.ts reads the offset directly, so it is set there before the store re-renders. */
function setWeeks(n: number) {
  setYearEndWeeks(n)
  return n
}

async function pullSettings() {
  const { data, error } = await supabase.from('settings').select('key,value').in('key', ['year_end_weeks', 'column_defaults'])
  if (error) {
    if (isNetworkError(error.message)) throw new Offline()
    return // the settings table is not there yet (014 not run) — keep the default
  }
  const value = (key: string) => (data as { key: string; value: unknown }[]).find(r => r.key === key)?.value
  const cols = value('column_defaults') as ColumnLayout | undefined
  set({
    yearEndWeeks: setWeeks(Number(value('year_end_weeks') ?? 0)),
    columnDefaults: cols && Array.isArray(cols.order) && Array.isArray(cols.hidden) ? cols : null,
  })
}

/** Admins only; needs a connection. The admin's column layout becomes everyone's "default". */
export async function saveColumnDefaults(layout: ColumnLayout): Promise<string | null> {
  const { error } = await supabase.rpc('set_column_defaults', { p_value: layout })
  if (error) return error.message
  set({ columnDefaults: layout })
  return null
}

/** Admins only; needs a connection. */
export async function saveYearEndWeeks(weeks: number): Promise<string | null> {
  const { error } = await supabase.rpc('set_year_end_weeks', { p_weeks: weeks })
  if (error) return error.message
  set({ yearEndWeeks: setWeeks(weeks) })
  return null
}

// ---- فصول --------------------------------------------------------------------

export function setCurrentClass(id: string | null) {
  const changed = id !== state.currentClass
  save('class', id ?? '')
  set({ currentClass: id, classLoading: changed && !!id }, false)
  if (changed && id) sync() // fetch the newest data of the class just opened
}

/** Custom columns of the class on screen. */
/** The class's extra columns as the table and form show them: approved ones, and my own still waiting for an admin.
 *  (Columns saved on this device before approval existed have no `approved` — they count as approved.) */
export const classFields = (s: State) => s.fields.filter(f => f.class_id === s.currentClass && (f.approved !== false || f.mine))
/** Admins: columns servants added that wait for approval (an admin's own never wait). */
export const pendingFields = (s: State) => s.fields.filter(f => f.class_id === s.currentClass && f.approved === false && !f.mine)

// The ⭐ class opens by itself once per app start; after that the user's own choice sticks.
let openedDefault = false

/** Classes I can open — not the ones I left (those stay listed for a week so I can rejoin). */
export const activeClasses = (classes: ClassInfo[]) => classes.filter(c => !c.left_at)

async function pullClasses() {
  const { data, error } = await supabase.rpc('my_classes')
  if (error) throw isNetworkError(error.message) ? new Offline() : new Error(error.message)
  const classes = data as ClassInfo[]
  set({ classes })
  const open = activeClasses(classes) // a class I left can't be opened
  const starred = open.find(c => c.is_default)
  if (!openedDefault && starred) setCurrentClass(starred.id)
  else if (!open.some(c => c.id === state.currentClass)) setCurrentClass((starred ?? open.find(c => c.is_member) ?? open[0])?.id ?? null)
  openedDefault = true
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string }

export async function createClass(name: string, year: string): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('create_class', { p_name: name, p_year: year })
  if (error) return { ok: false, error: error.message }
  setCurrentClass(data as string)
  await sync()
  return { ok: true, value: data as string }
}

/** The class's يوم الخدمة (Friday until one is chosen). */
export const serviceDayOf = (classes: ClassInfo[], id: string | null) => classes.find(c => c.id === id)?.service_day ?? FRIDAY

/** Admins (الإعدادات → إعدادات الخدمة): the day a class meets. */
export async function setServiceDay(id: string, day: number): Promise<Result<null>> {
  const { error } = await supabase.from('classes').update({ service_day: day }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  await sync()
  return { ok: true, value: null }
}

/** بيانات الكشف of a class (التصدير). Any member can change it; needs a connection. */
export async function saveSheetInfo(id: string, info: SheetInfo): Promise<Result<null>> {
  const { error } = await supabase.from('classes').update({ sheet_info: info }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  await sync()
  return { ok: true, value: null }
}

export async function renameClass(id: string, name: string): Promise<Result<null>> {
  const { error } = await supabase.from('classes').update({ name }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  await sync()
  return { ok: true, value: null }
}

/** ⭐ this year's class (opens automatically), or null to clear. */
export async function setDefaultClass(id: string | null): Promise<Result<null>> {
  const { error } = await supabase.rpc('set_default_class', { p_class: id })
  if (error) return { ok: false, error: error.message }
  await sync()
  return { ok: true, value: null }
}

/** A one-time 6-digit code for the class on screen, valid 15 minutes. */
/** A share code for `classId` — passed in, so a class switched to meanwhile can't get it. */
export async function createInvite(classId: string): Promise<Result<{ code: string; expires_at: string }>> {
  const { data, error } = await supabase.rpc('create_invite', { p_class: classId })
  if (error) return { ok: false, error: error.message }
  return { ok: true, value: (data as { code: string; expires_at: string }[])[0] }
}

export async function joinClass(code: string): Promise<Result<string>> {
  const { data, error } = await supabase.rpc('join_class', { p_code: code })
  if (error) return { ok: false, error: error.message }
  const r = data as { class_id?: string; mass?: boolean; outings?: boolean; error?: 'invalid' | 'too_many' }
  // a القداس code (036): the same input takes both kinds
  if (r.mass) {
    await refreshMassAccess()
    return { ok: true, value: 'mass' }
  }
  // an الخروجات code (046)
  if (r.outings) {
    await refreshOutingsAccess()
    return { ok: true, value: 'outings' }
  }
  if (!r.class_id) return { ok: false, error: r.error ?? 'invalid' }
  setCurrentClass(r.class_id)
  await sync()
  return { ok: true, value: r.class_id }
}

export async function leaveClass(id: string): Promise<Result<null>> {
  const { error } = await supabase.rpc('leave_class', { p_class: id })
  if (error) return { ok: false, error: error.message }
  if (state.currentClass === id) setCurrentClass(null)
  await sync()
  return { ok: true, value: null }
}

/** Admins only: delete a whole class and everything in it. */
export async function deleteClass(id: string): Promise<Result<null>> {
  const { error } = await supabase.rpc('delete_class', { p_class: id })
  if (error) return { ok: false, error: error.message }
  if (state.currentClass === id) setCurrentClass(null)
  await sync()
  return { ok: true, value: null }
}

/** Back into a class I left less than 7 days ago. */
export async function rejoinClass(id: string): Promise<Result<null>> {
  const { data, error } = await supabase.rpc('rejoin_class', { p_class: id })
  if (error) return { ok: false, error: error.message }
  if (data !== true) return { ok: false, error: 'too_late' }
  setCurrentClass(id)
  await sync()
  return { ok: true, value: null }
}

// ---- متابعة -----------------------------------------------------------------

const sameTick = (o: AttOp, child: string, date: string, kind: FollowUpKind) => o.child === child && o.date === date && o.kind === kind

/** Server value with this device's unsent ticks on top. */
export function isChecked(s: State, child: string, date: string, kind: FollowUpKind): boolean {
  for (let i = s.attOutbox.length - 1; i >= 0; i--) {
    const o = s.attOutbox[i]
    if (sameTick(o, child, date, kind)) return o.checked
  }
  return s.attendance[attKey(child, date, kind)] ?? false
}

/**
 * الافتقاد of a child on a Friday: 'phone', 'home', 'done' (ticked before the type existed),
 * or null when not done.
 */
export function visitOf(s: State, child: string, date: string): VisitType | 'done' | null {
  for (let i = s.attOutbox.length - 1; i >= 0; i--) {
    const o = s.attOutbox[i]
    if (sameTick(o, child, date, 'visit')) return o.checked ? (o.visit ?? 'done') : null
  }
  const key = attKey(child, date, 'visit')
  return s.attendance[key] ? (s.visitTypes[key] ?? 'done') : null
}

/** Each tap on a الافتقاد box: empty → 📞 phone → 🏠 home → empty. Works offline. */
export function cycleVisit(child: string, date: string) {
  const now = visitOf(state, child, date)
  const next: VisitType | null = now === null ? 'phone' : now === 'phone' ? 'home' : null
  const attOutbox = state.attOutbox.filter(o => !sameTick(o, child, date, 'visit'))
  attOutbox.push({ child, date, kind: 'visit', checked: next !== null, visit: next, queued_at: new Date().toISOString() })
  set({ attOutbox })
  scheduleSync()
}

/** Tick / untick الحضور or الافتقاد for a child on a Friday. Works offline; the last tick wins. */
export function toggleFollowUp(child: string, date: string, kind: FollowUpKind) {
  const checked = !isChecked(state, child, date, kind)
  const attOutbox = state.attOutbox.filter(o => !sameTick(o, child, date, kind))
  attOutbox.push({ child, date, kind, checked, queued_at: new Date().toISOString() })
  set({ attOutbox })
  scheduleSync()
}

// ---- يوم تناول / نادي — a Friday marked for the whole class ------------------

/** A Friday can be a communion day (تناول), a club day (نادي), or both. */
export type DayKind = 'communion' | 'club'
export const DAY_KINDS: DayKind[] = ['communion', 'club']

export type DayOp = { classId: string; date: string; kind: DayKind; on: boolean; queued_at: string }

export const dayKey = (classId: string, date: string, kind: DayKind) => `${classId}|${date}|${kind}`

export function dayMark(s: State, classId: string, date: string, kind: DayKind): boolean {
  for (let i = s.dayOutbox.length - 1; i >= 0; i--) {
    const o = s.dayOutbox[i]
    if (o.classId === classId && o.date === date && o.kind === kind) return o.on
  }
  return s.dayMarks[dayKey(classId, date, kind)] ?? false
}

/** Is this Friday of the class on screen marked as `kind`? */
export function isDay(s: State, date: string, kind: DayKind): boolean {
  return !!s.currentClass && dayMark(s, s.currentClass, date, kind)
}

/**
 * Each tap on a Friday's date, for the class on screen:
 * nothing → ✝ communion → ⚽ club → ✝⚽ both → nothing. Works offline.
 */
export function cycleDay(date: string) {
  const classId = state.currentClass
  if (!classId) return
  const communion = isDay(state, date, 'communion')
  const club = isDay(state, date, 'club')
  const [nextCommunion, nextClub] = !communion && !club ? [true, false] : communion && !club ? [false, true] : !communion && club ? [true, true] : [false, false]
  const now = new Date().toISOString()
  const dayOutbox = state.dayOutbox.filter(o => !(o.classId === classId && o.date === date))
  dayOutbox.push({ classId, date, kind: 'communion', on: nextCommunion, queued_at: now }, { classId, date, kind: 'club', on: nextClub, queued_at: now })
  set({ dayOutbox })
  scheduleSync()
}

/**
 * الإعدادات → أيام التناول والنادي: marks (or clears) `kind` on many Fridays of the class on
 * screen at once — `on(date)` says which. Only days that change are sent. Works offline.
 */
export function setDays(kind: DayKind, dates: string[], on: (date: string) => boolean) {
  const classId = state.currentClass
  if (!classId) return
  const now = new Date().toISOString()
  const changes = dates.filter(d => isDay(state, d, kind) !== on(d))
  if (!changes.length) return
  const dayOutbox = state.dayOutbox.filter(o => !(o.classId === classId && o.kind === kind && changes.includes(o.date)))
  for (const date of changes) dayOutbox.push({ classId, date, kind, on: on(date), queued_at: now })
  set({ dayOutbox })
  scheduleSync()
}

// Ticking many boxes quickly should send one request, not one per click.
let syncTimer: ReturnType<typeof setTimeout> | undefined
function scheduleSync() {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(sync, 1500)
}

// ---- reading ---------------------------------------------------------------

export type RowStatus = 'synced' | 'pending' | 'conflict' | 'error'
export type ViewRow = Child & { status: RowStatus }

/** Server rows with local, not-yet-synced changes applied on top. */
export function viewRows(s: State): ViewRow[] {
  return classRows(s, s.currentClass)
}

/** viewRows of any class, not only the one on screen (التصدير). */
export function classRows(s: State, classId: string | null): ViewRow[] {
  const byId = new Map<string, ViewRow>(s.rows.map(r => [r.client_id, { ...normalize(r), status: 'synced' }]))
  for (const op of s.outbox) {
    const status: RowStatus = op.error ? 'error' : 'pending'
    if (op.kind === 'insert') {
      byId.set(op.client_id, {
        ...normalize(op.data),
        id: 0,
        client_id: op.client_id,
        class_id: op.class_id,
        created_at: op.queued_at,
        updated_at: op.queued_at,
        status,
      })
    } else {
      const row = byId.get(op.client_id) ?? { ...normalize(op.base), status }
      byId.set(op.client_id, { ...applyFlat(row, op.changes), status })
    }
  }
  for (const c of s.conflicts) {
    const row = byId.get(c.client_id)
    if (row) row.status = 'conflict'
  }
  return [...byId.values()].filter(r => r.class_id === classId)
}

/**
 * True while the children of the class on screen may still be on their way: nothing is shown
 * yet, and either nothing was ever synced or the class was just opened and its first sync is
 * still running. Not the sync every minute — an empty class would flash "loading" each time.
 * Offline there is nothing to wait for.
 */
export function childrenLoading(s: State, count: number): boolean {
  // a sync that failed (shown on the Sync page) must not leave "loading" up for good
  return !s.loaded || (count === 0 && s.online && !s.syncError && (!s.lastSyncAt || s.classLoading))
}

export function findRow(s: State, clientId: string) {
  return viewRows(s).find(r => r.client_id === clientId)
}

// ---- writing children ------------------------------------------------------

/** Save a new child (clientId = null) or an edit. Works offline. */
/**
 * Children still in the class first, then — in the same order — those who left it. Tables
 * draw a line between the two groups.
 */
export function stillInClassFirst<T extends ChildInput>(rows: T[]): T[] {
  return [...rows.filter(r => !r.moved_out_on), ...rows.filter(r => r.moved_out_on)]
}

/**
 * ترتيبي: save the class's children in this order (client ids, first to last), all at once
 * with one sync — only the children whose place changed are sent. Works offline like any edit.
 */
export function saveOrder(ids: string[]) {
  ids.forEach((id, k) => {
    const row = findRow(state, id)
    const position = (k + 1) * 10
    if (row && row.position !== position) queueChild(id, { ...row, position })
  })
  sync()
}

/**
 * Deletes a child for good, with their متابعة ticks and trips (the database removes those
 * with them). Needs a connection. The audit log keeps everything the child had.
 */
export async function deleteChild(clientId: string): Promise<string | null> {
  const queued = state.outbox.find(o => o.client_id === clientId)
  // never sent: nothing on the server yet — just drop it here
  if (queued?.kind !== 'insert') {
    const { error } = await supabase.from('children').delete().eq('client_id', clientId)
    if (error) return error.message
  }
  set({
    rows: state.rows.filter(r => r.client_id !== clientId),
    outbox: state.outbox.filter(o => o.client_id !== clientId),
    conflicts: state.conflicts.filter(c => c.client_id !== clientId),
    attOutbox: state.attOutbox.filter(o => o.child !== clientId),
  })
  return null
}

/** The child left the class (today), or came back (null). Works offline like any edit. */
export function setMovedOut(clientId: string, movedOut: boolean) {
  const row = findRow(state, clientId)
  if (!row) return
  saveChild(clientId, movedOut ? { ...row, moved_out_on: iso(new Date()) } : { ...row, moved_out_on: null, moved_to_church: null, moved_to_servant: null })
}

export function saveChild(clientId: string | null, input: ChildInput) {
  queueChild(clientId, input)
  sync()
}

/** Puts an add / edit in the outbox without syncing yet. */
function queueChild(clientId: string | null, input: ChildInput) {
  const data = pick(input)
  const now = new Date().toISOString()
  let outbox = [...state.outbox]

  if (!clientId) {
    if (!state.currentClass) return
    outbox.push({ kind: 'insert', client_id: crypto.randomUUID(), class_id: state.currentClass, data, queued_at: now })
  } else {
    const i = outbox.findIndex(o => o.client_id === clientId)
    const existing = outbox[i]
    if (existing?.kind === 'insert') {
      outbox[i] = { ...existing, data, error: undefined }
    } else if (existing?.kind === 'update') {
      const changes = diff(normalize(existing.base), data)
      if (Object.keys(changes).length) outbox[i] = { ...existing, changes, error: undefined }
      else outbox = outbox.filter((_, j) => j !== i)
    } else {
      const base = state.rows.find(r => r.client_id === clientId)
      if (!base) return
      const changes = diff(normalize(base), data)
      if (!Object.keys(changes).length) return
      outbox.push({ kind: 'update', client_id: clientId, base, changes, queued_at: now })
    }
  }
  set({ outbox })
}

export function discardOp(clientId: string) {
  set({ outbox: state.outbox.filter(o => o.client_id !== clientId) })
}

export function retryOp(clientId: string) {
  set({ outbox: state.outbox.map(o => (o.client_id === clientId ? { ...o, error: undefined } : o)) })
  sync()
}

export function resolveConflict(clientId: string, keep: 'mine' | 'server') {
  const c = state.conflicts.find(x => x.client_id === clientId)
  if (!c) return
  const conflicts = state.conflicts.filter(x => x.client_id !== clientId)
  if (keep === 'server' || !c.server) {
    set({ conflicts })
    return
  }
  // Re-apply my changes on top of the server's current version.
  const op: UpdateOp = { kind: 'update', client_id: clientId, base: c.server, changes: c.changes, queued_at: new Date().toISOString() }
  set({ conflicts, outbox: [...state.outbox, op] })
  sync()
}

// ---- custom columns (need a connection) ------------------------------------

async function pullFields() {
  const columns = 'key,label,type,position,class_id'
  const query = (cols: string) => supabase.from('custom_fields').select(cols).order('position').order('created_at')
  let [{ data, error }, me] = await Promise.all([query(`${columns},approved,created_by`), myId()])
  // before 030 runs there is no approval yet: every column counts as approved
  if (error?.code === '42703') ({ data, error } = await query(columns))
  if (error) throw isNetworkError(error.message) ? new Offline() : new Error(error.message)
  const rows = (data ?? []) as unknown as (Omit<CustomField, 'mine'> & { approved?: boolean; created_by?: string | null })[]
  set({ fields: rows.map(f => ({ ...f, approved: f.approved ?? true, created_by: f.created_by ?? null, mine: f.created_by != null && f.created_by === me })) })
}

/** Admins: the whole class sees a column a servant added. */
export async function approveField(key: string): Promise<string | null> {
  const { error } = await supabase.from('custom_fields').update({ approved: true }).eq('key', key)
  if (error) return error.message
  await pullFields().catch(() => {})
  return null
}

export async function addField(label: string, type: FieldType): Promise<string | null> {
  const key = 'f_' + crypto.randomUUID().slice(0, 8)
  const position = Math.max(0, ...state.fields.map(f => f.position)) + 1
  const { error } = await supabase.from('custom_fields').insert({ key, label, type, position, class_id: state.currentClass })
  if (error) return error.message
  await pullFields().catch(() => {})
  return null
}

export async function renameField(key: string, label: string): Promise<string | null> {
  const { error } = await supabase.from('custom_fields').update({ label }).eq('key', key)
  if (error) return error.message
  await pullFields().catch(() => {})
  return null
}

/** Admins (or whoever added it, while it waits): removes the column AND the values typed into it, for every child of the class. */
export async function deleteField(key: string): Promise<string | null> {
  const { error } = await supabase.rpc('delete_custom_field', { p_key: key })
  if (error) return error.message
  await sync()
  return null
}

// ---- sync ------------------------------------------------------------------

function isNetworkError(message: string) {
  return !navigator.onLine || /fetch|network|timeout|load failed/i.test(message)
}

class Offline extends Error {}

// A sync asked for while another is running must not be dropped (e.g. right after creating or
// opening a class): it waits for the running one, then runs once more.
let running: Promise<void> | null = null
let again = false

export function sync(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await syncOnce()
    } while (again)
  })().finally(() => {
    running = null
  })
  return running
}

async function syncOnce() {
  if (!state.loaded) return
  if (!navigator.onLine) {
    set({ online: false }, false)
    return
  }
  set({ syncing: true, online: true, syncError: null }, false)

  try {
    for (const op of [...state.outbox]) {
      if (op.error) continue // waits for the user to retry or discard
      const result = op.kind === 'insert' ? await pushInsert(op) : await pushUpdate(op)
      let outbox = state.outbox.filter(o => o !== op)
      if (result === 'done' && op.kind === 'update') {
        // If the child was edited again while this push was in flight, the newer edit now
        // starts from what we just wrote — otherwise it would look like a conflict with itself.
        outbox = outbox.map(o => (o.client_id === op.client_id && o.kind === 'update' ? { ...o, base: applyFlat(normalize(o.base), op.changes) } : o))
      }
      // Sent: put the change into the local copy right away. The fresh copy only comes at the
      // end of the sync, and until then the child would show as before the edit, then flip back.
      if (result === 'done') set({ outbox, rows: withPushed(state.rows, op) })
      else if ('conflict' in result) set({ outbox, conflicts: [...state.conflicts.filter(c => c.client_id !== op.client_id), result.conflict] })
      else set({ outbox: state.outbox.map(o => (o === op ? { ...o, error: result.error } : o)) })
    }

    await pushAttendance()
    await pushDayMarks()

    await pullClasses()
    await pullProfile()
    await pullSettings()
    await pullFields()
    const children = await fetchAll<Child>((from, to) => supabase.from('children').select('*').order('id').range(from, to))
    // '*': still works before 024 adds visit_type
    const att = await fetchAll<{ child_client_id: string; date: string; kind: FollowUpKind; checked: boolean; visit_type?: VisitType | null }>((from, to) =>
      supabase.from('follow_up').select('*').order('child_client_id').order('date').order('kind').range(from, to),
    )
    // '*': still works before 015 adds the club column
    const days = await fetchAll<{ class_id: string; date: string; communion: boolean; club?: boolean }>((from, to) =>
      supabase.from('class_day_marks').select('*').order('class_id').order('date').range(from, to),
    )
    set({
      rows: children.map(normalize),
      attendance: Object.fromEntries(att.map(a => [attKey(a.child_client_id, a.date, a.kind), a.checked])),
      visitTypes: Object.fromEntries(att.filter(a => a.visit_type).map(a => [attKey(a.child_client_id, a.date, a.kind), a.visit_type!])),
      dayMarks: Object.fromEntries(
        days.flatMap(d => [
          [dayKey(d.class_id, d.date, 'communion'), d.communion],
          [dayKey(d.class_id, d.date, 'club'), d.club ?? false],
        ]),
      ),
      lastSyncAt: new Date().toISOString(),
    })
  } catch (e) {
    if (!(e instanceof Offline)) set({ syncError: (e as Error).message }, false)
  } finally {
    set({ syncing: false, classLoading: false }, false)
  }
}

/** The local copy of the children with a change that was just sent applied to it. */
function withPushed(rows: Child[], op: Op): Child[] {
  if (op.kind === 'update') return rows.map(r => (r.client_id === op.client_id ? applyFlat(normalize(r), op.changes) : r))
  if (rows.some(r => r.client_id === op.client_id)) return rows
  // a new child: a stand-in until the next pull brings the server's own row (with its id)
  return [...rows, { ...op.data, id: 0, client_id: op.client_id, class_id: op.class_id, created_at: op.queued_at, updated_at: op.queued_at }]
}

/** Supabase returns at most 1000 rows per request — page through everything. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const size = 1000
  const out: T[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) throw isNetworkError(error.message) ? new Offline() : new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < size) return out
  }
}

async function pushDayMarks() {
  const batch = state.dayOutbox
  if (!batch.length) return
  // One row per class + Friday holding both marks, so each changed day is sent whole.
  const days = [...new Map(batch.map(o => [`${o.classId}|${o.date}`, o])).values()].map(o => ({
    class_id: o.classId,
    date: o.date,
    communion: dayMark(state, o.classId, o.date, 'communion'),
    club: dayMark(state, o.classId, o.date, 'club'),
  }))
  const { error } = await supabase.from('class_day_marks').upsert(days, { onConflict: 'class_id,date' })
  if (error) {
    if (isNetworkError(error.message)) throw new Offline()
    set({ attError: error.message }, false)
    return
  }
  const dayMarks = { ...state.dayMarks }
  for (const o of batch) dayMarks[dayKey(o.classId, o.date, o.kind)] = o.on
  set({ dayOutbox: state.dayOutbox.filter(o => !batch.includes(o)), dayMarks })
}

async function pushAttendance() {
  // A tick on a child whose own insert is still failing would be rejected — keep it for later.
  const batch = state.attOutbox.filter(o => !state.outbox.some(op => op.kind === 'insert' && op.client_id === o.child))
  if (!batch.length) return
  const send = (withType: boolean) =>
    supabase.from('follow_up').upsert(
      // visit_type only on الافتقاد ticks; a ✓ from before the type existed (undefined) keeps what the server has
      batch.map(o => ({ child_client_id: o.child, date: o.date, kind: o.kind, checked: o.checked, ...(withType && o.kind === 'visit' && o.visit !== undefined ? { visit_type: o.visit } : {}) })),
      { onConflict: 'child_client_id,date,kind' },
    )
  let { error } = await send(true)
  // before 024 adds the column: send the ticks without their type rather than not at all
  if (error && /visit_type/.test(error.message)) ({ error } = await send(false))
  if (error) {
    if (isNetworkError(error.message)) throw new Offline()
    set({ attError: error.message }, false)
    return
  }
  // Only drop what was sent — ticks made during the request stay queued.
  const attendance = { ...state.attendance }
  const visitTypes = { ...state.visitTypes }
  for (const o of batch) {
    const key = attKey(o.child, o.date, o.kind)
    attendance[key] = o.checked
    if (o.visit) visitTypes[key] = o.visit
    else if (o.visit === null) delete visitTypes[key]
  }
  set({ attOutbox: state.attOutbox.filter(o => !batch.includes(o)), attendance, visitTypes, attError: null })
}

type PushResult = 'done' | { conflict: Conflict } | { error: string }

async function pushInsert(op: InsertOp): Promise<PushResult> {
  // Upsert on client_id: if a previous attempt already reached the server, this just rewrites
  // the same child (with its latest local data) instead of adding it twice.
  const { error } = await supabase.from('children').upsert({ ...pick(op.data), client_id: op.client_id, class_id: op.class_id }, { onConflict: 'client_id' })
  if (!error) return 'done'
  if (isNetworkError(error.message)) throw new Offline()
  return { error: error.message }
}

async function pushUpdate(op: UpdateOp, attempt = 0): Promise<PushResult> {
  if (attempt > 3) return { error: 'The child keeps changing on the server — try again.' }

  const { data, error } = await supabase.from('children').select('*').eq('client_id', op.client_id).maybeSingle()
  if (error) {
    if (isNetworkError(error.message)) throw new Offline()
    return { error: error.message }
  }
  if (!data) {
    return { conflict: { client_id: op.client_id, base: op.base, changes: op.changes, server: null, fields: Object.keys(op.changes) } }
  }
  const server = normalize(data as Child)
  const base = normalize(op.base)

  // A field conflicts only if the server changed it too, to a different value than mine.
  const fields = Object.keys(op.changes).filter(k => !same(flatGet(server, k), flatGet(base, k)) && !same(flatGet(server, k), op.changes[k]))
  if (fields.length) return { conflict: { client_id: op.client_id, base: op.base, changes: op.changes, server, fields } }

  // Built-in columns are sent as-is; custom columns are merged into the server's current `extra`.
  const payload: Flat = {}
  for (const [k, v] of Object.entries(op.changes)) if (!k.startsWith(X)) payload[k] = v
  if (Object.keys(op.changes).some(k => k.startsWith(X))) payload.extra = applyFlat(server, op.changes).extra

  // Guard on updated_at so an edit landing between our read and write is not overwritten.
  const { data: updated, error: updateError } = await supabase
    .from('children')
    .update(payload)
    .eq('client_id', op.client_id)
    .eq('updated_at', server.updated_at)
    .select('client_id')
  if (updateError) {
    if (isNetworkError(updateError.message)) throw new Offline()
    return { error: updateError.message }
  }
  if (!updated?.length) return pushUpdate(op, attempt + 1) // server moved again — re-check
  return 'done'
}
