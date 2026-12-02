import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'

/*
 * القداس (admins only): the services of a children's mass, who serves each one (a class of
 * servants + one of its children) and the names to pick from. Needs a connection — every change
 * goes straight to Supabase.
 */

// ---- the services (a constant: the DB only keeps who serves what, by key) ---------------------

export type MassItem = {
  key: string
  label: string
  /** how many lines (a servant + child pair each); absent = 1 */
  slots?: number
  /** a name per line of a service with more than one (empty = just the number) */
  slotLabels?: string[]
  /** a link to the response (YouTube or anything), to open or send (041) */
  link?: string | null
  /** the response in Coptic written in Arabic letters, a line or two (043) */
  response?: string | null
  /** a long response (045): marked with a red dashed border in القداسات */
  long?: boolean
}

/** الولاد اللى هتقف على المذبح: saved like a service under this key (a line per child), shown as a table of its own. */
export const ALTAR = '__altar'
/** The fill of its title row. */
export const ALTAR_FILL = 'B6D7A8'
/** The last altar line with someone picked (0 = none). */
export const altarLast = (rows: Record<string, MassAssignment>) =>
  Math.max(0, ...Object.values(rows).filter(a => a.service_key === ALTAR && (a.class_id || a.child_id)).map(a => a.slot))

/** A fixed top row of the altar table: whoever is picked for these services in the schedule shows up here by itself. */
export type AltarHolder = { service: string; classId: string | null; childId: string | null }
const HOLD_ROWS: { label: string; itemKey?: string; groupKey?: string }[] = [
  { label: 'القارورة', itemKey: 'qarura' },
  { label: 'ابريق المياه', itemKey: 'water_jug' },
  { label: 'الشورية', groupKey: 'incense' },
]
/**
 * The first rows of the altar table: القارورة, ابريق المياه, الشورية — each with everyone picked for it
 * in the schedule (one row per different person; one empty row when nobody is). الشورية takes every
 * service of its group.
 */
export function altarHolders(groups: MassGroup[], rows: Record<string, MassAssignment>, children: { id: string; class_id: string }[]): AltarHolder[] {
  return HOLD_ROWS.flatMap(h => {
    const keys = groups.flatMap(g => (h.groupKey ? (g.key === h.groupKey ? g.items : []) : g.items.filter(i => i.key === h.itemKey))).flatMap(it => slotsOf(it).map(s => `${it.key}#${s}`))
    const seen = new Set<string>()
    const people: AltarHolder[] = []
    for (const k of keys) {
      const a = rows[k]
      if (!a || (!a.class_id && !a.child_id)) continue
      const classId = a.class_id ?? children.find(c => c.id === a.child_id)?.class_id ?? null
      const id = `${a.child_id ?? ''}|${classId ?? ''}`
      if (seen.has(id)) continue
      seen.add(id)
      people.push({ service: h.label, classId, childId: a.child_id })
    }
    return people.length ? people : [{ service: h.label, classId: null, childId: null }]
  })
}

/** The most lines one service can have (the database allows the same, 042). */
export const MAX_SLOTS = 10
/** How many lines a service has. */
export const slotCount = (it: { slots?: number }) => Math.max(1, it.slots ?? 1)
/** Its line numbers: [1], or [1, 2, 3] … */
export const slotsOf = (it: { slots?: number }) => Array.from({ length: slotCount(it) }, (_, i) => i + 1)
/** Exactly n labels (missing ones empty, extra ones dropped). */
export const labelsFor = (n: number, labels?: string[] | null) => Array.from({ length: n }, (_, i) => labels?.[i] ?? '')
/** "(1) الصليب" — a line's number, and its name when it has one. */
export const slotText = (it: MassItem, slot: number) => `(${slot})${it.slotLabels?.[slot - 1]?.trim() ? ` ${it.slotLabels[slot - 1].trim()}` : ''}`

export type MassGroup = {
  key: string
  title: string
  items: MassItem[]
  /** the kind (044): sets the colour and the fields of its services */
  kind?: string | null
  /** the fill of its title row, hex without '#' (040); absent = the built-in one for its key */
  color?: string | null
}

export const MASS_GROUPS: MassGroup[] = [
  {
    key: 'hold_lamb',
    title: 'هنمسك ايه : تقديم الحمل',
    items: [
      { key: 'qarura', label: 'القارورة' },
      { key: 'water_jug', label: 'ابريق المياه' },
    ],
  },
  {
    key: 'responses_1',
    title: 'المردات',
    items: [
      { key: 'pray_offerings', label: 'صلوا من أجل هذه القرابين' },
      { key: 'amen_rushumat', label: 'أمين و الرشومات' },
      { key: 'aspatir', label: 'اسباتير' },
      { key: 'ai_ebros_1', label: 'ايه يى ابروس ايفشى 1' },
      { key: 'pros_afxasti', label: 'بروس افكساستى' },
      { key: 'ask_mercy', label: 'اطلبوا لكى يرحمنا الله' },
    ],
  },
  {
    key: 'readings',
    title: 'القراءات',
    items: [
      { key: 'bolos', label: 'قرأة البولس' },
      { key: 'bolos_round', label: 'دورة البولس', slots: 2, slotLabels: ['الصليب', 'البشارة'] },
      { key: 'catholicon', label: 'الكاثوليكون' },
      { key: 'abraksis', label: 'الابركسيس' },
      { key: 'abraksis_round', label: 'دورة الابركسيس', slots: 2, slotLabels: ['الصليب', 'البشارة'] },
      { key: 'gospel_prayer', label: 'اوشية الأنجيل' },
      { key: 'gospel', label: 'الأنجيل' },
      { key: 'ensofia', label: 'انصوفيا' },
    ],
  },
  {
    key: 'responses_2',
    title: 'باقى المردات',
    items: [
      { key: 'ai_ebros_2', label: 'ايه يى ابروس ايفشى 2' },
      { key: 'pray_peace', label: 'صلوا من أجل السلام الكامل' },
      { key: 'kiss', label: 'قبلوا بعضكم بعضا' },
      { key: 'sit_stand', label: 'ايها الجلوس قفوا' },
      { key: 'look_east', label: 'و الى الشرق انظروا' },
      { key: 'listen', label: 'ننصت' },
    ],
  },
  {
    key: 'incense',
    title: 'الشورية',
    items: [
      { key: 'incense_incarnation', label: 'تقديم الشريا وتجسد و تأنس' },
      { key: 'incense_foundation', label: 'تقديم الشريا فى صلوات التأسيس' },
    ],
  },
  {
    key: 'responses_3',
    title: 'باقى المردات',
    items: [
      { key: 'bow_to_god', label: 'اسجدوا لله بخوف' },
      { key: 'listen_amen', label: 'ننصت أمين' },
      { key: 'offerings_prayer', label: 'اوشية القرابين' },
      { key: 'readers', label: 'القارئون' },
    ],
  },
  {
    key: 'hold_readers',
    title: 'هنمسك ايه: فى القارئون',
    items: [{ key: 'incense_tray', label: 'يمسك درج البخور فى القارئون' }],
  },
  {
    key: 'responses_4',
    title: 'باقى المردات',
    items: [
      { key: 'amen_amen', label: 'أمين أمين صلوا' },
      { key: 'taski_falas', label: 'طاسكي فالاس' },
      { key: 'abros_khomin', label: 'أبروس خومين' },
      { key: 'truly_done', label: 'خلصت حقا' },
      { key: 'confession', label: 'الاعتراف' },
    ],
  },
  { key: 'after_fraction', title: 'مردات بعد القسمة', items: [] },
]

// ---- the kind of a group (044): its colour, and which fields its services have ----------------

export type MassKind = {
  key: string
  title: string
  /** the fill of its groups' title rows, hex without '#' */
  color: string
  /** a response: the name is «المرد», with المرد بالقبطى and the link; otherwise a thing to hold / do */
  hasResponse: boolean
  /** a service can have more than one line («الخدمة دى أكتر من واحد») */
  hasMany: boolean
}

/** The kinds before 044 is run — the same ones 044 seeds. */
export const BUILT_IN_KINDS: MassKind[] = [
  { key: 'hold', title: 'هنمسك ايه', color: 'E49EDD', hasResponse: false, hasMany: true },
  { key: 'responses', title: 'مردات', color: 'FFFF00', hasResponse: true, hasMany: false },
  { key: 'readings', title: 'قراءات', color: 'FF9900', hasResponse: true, hasMany: true },
  { key: 'incense', title: 'الشورية', color: '6D9EEB', hasResponse: false, hasMany: true },
]

/** The kind a built-in group starts with (what 044 sets); any other group → مردات. */
export const builtInKind = (groupKey: string) =>
  groupKey === 'hold_lamb' || groupKey === 'hold_readers' ? 'hold' : groupKey === 'readings' ? 'readings' : groupKey === 'incense' ? 'incense' : 'responses'

/** A group's kind; one whose kind was deleted (or unknown) acts as a response with every field. */
export function kindOf(g: Pick<MassGroup, 'kind'> | undefined, kinds: MassKind[]): MassKind {
  return kinds.find(k => k.key === g?.kind) ?? { key: '', title: '', color: 'FFFF00', hasResponse: true, hasMany: true }
}

/** A group's title is «النوع: الاسم» — the kind's title, then what was typed (nothing typed → the kind alone). */
export const groupTitle = (kindTitle: string, rest: string) => (rest.trim() ? `${kindTitle.trim()}: ${rest.trim()}` : kindTitle.trim())

/** What was typed after the kind: «مردات: بعد القسمة» → «بعد القسمة»; an older title without a kind stays whole. */
export function titleRest(title: string, kinds: MassKind[]): string {
  const t = title.trim()
  const prefixes = kinds.flatMap(k => [k.title.trim(), `ال${k.title.trim()}`]).filter(Boolean).sort((a, b) => b.length - a.length)
  const p = prefixes.find(x => t === x || t.startsWith(`${x}:`) || t.startsWith(`${x} `))
  return p ? t.slice(p.length).replace(/^\s*:?\s*/, '') : t
}

/** The kind of a group, and its colour: the kind's when it has one, else the group's own. */
const kindFields = (kind: string | null, color: string | null, kinds: MassKind[]) => ({ kind, color: kinds.find(k => k.key === kind)?.color ?? color })

/** The built-in list with the kinds laid on (before the 037 tables exist). */
const withKinds = (groups: MassGroup[], kinds: MassKind[]): MassGroup[] => groups.map(g => ({ ...g, ...kindFields(builtInKind(g.key), g.color ?? null, kinds) }))

/** أنواع العناوين: add, change or delete a kind (its groups take the new colour at once). */
export function saveKind(key: string | null, k: Omit<MassKind, 'key'>): Promise<string | null> {
  const position = key ? state.kinds.findIndex(x => x.key === key) + 1 : state.kinds.length + 1
  const row = { key: key ?? newKey('k'), title: k.title.trim(), color: k.color.toUpperCase(), has_response: k.hasResponse, has_many: k.hasMany, position }
  return write(() => supabase.from('mass_group_kinds').upsert(row, { onConflict: 'key' }))
}
export const deleteKind = (key: string) => write(() => supabase.from('mass_group_kinds').delete().eq('key', key))

// ---- the colour of a group (its title row, as on the owner's sheet) ---------------------------

/** The sheet's fills for a group title row, to pick from; the first four are the sheet's own. */
export const GROUP_FILLS = [
  { hex: 'FFFF00', name: 'أصفر' },
  { hex: 'E49EDD', name: 'بمبى' },
  { hex: 'FF9900', name: 'برتقالى' },
  { hex: '6D9EEB', name: 'أزرق' },
  { hex: '93C47D', name: 'أخضر' },
  { hex: 'D9D9D9', name: 'رمادى' },
]

/** The built-in colour of each built-in group (before 040 stores one). */
const BUILT_IN_FILL: Record<string, string> = { hold_lamb: 'E49EDD', hold_readers: 'E49EDD', readings: 'FF9900', incense: '6D9EEB' }

/** A group's title-row fill: the stored one, else the built-in one, else yellow (the المردات rows). Shared by the app, Excel and the picture. */
export function groupFill(g: Pick<MassGroup, 'key' | 'color'>): { hex: string; bold: boolean } {
  const hex = g.color && /^[0-9A-F]{6}$/i.test(g.color) ? g.color.toUpperCase() : (BUILT_IN_FILL[g.key] ?? 'FFFF00')
  return { hex, bold: true }
}

// ---- Coptic date ------------------------------------------------------------------------------

export const COPTIC_MONTHS = ['توت', 'بابه', 'هاتور', 'كيهك', 'طوبة', 'أمشير', 'برمهات', 'برمودة', 'بشنس', 'بؤونة', 'أبيب', 'مسرى', 'نسئ']

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** "2026-12-04" → "25 هاتور 1743" (the Coptic year is the Gregorian one − 283 from 1 توت on, − 284 before it). 1 توت is 11 September, or 12 September when the next Gregorian year is a leap year. */
export function copticDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const day = Date.UTC(y, m - 1, d)
  const newYear = (year: number) => Date.UTC(year, 8, isLeap(year + 1) ? 12 : 11)
  const afterNewYear = day >= newYear(y)
  const start = afterNewYear ? newYear(y) : newYear(y - 1)
  const n = Math.round((day - start) / 86400000)
  return `${(n % 30) + 1} ${COPTIC_MONTHS[Math.floor(n / 30)]} ${afterNewYear ? y - 283 : y - 284}`
}

// ---- a colour per class ----------------------------------------------------------------------

/**
 * The colours of the servant classes: ten clearly different hues, a medium tint in light mode and a
 * deeper muted one in dark mode, text kept readable. A class keeps the colour stored for it (038/039);
 * without one it takes the palette by position, wrapping round. The order keeps neighbours far apart on
 * the wheel. `fill`: the cell / select; `dot`: the mark beside a name; `hex`: the Excel tint. (Whole
 * class names, so Tailwind sees them.)
 */
export const MASS_PALETTE = [
  { key: 'red', fill: 'bg-red-200 text-slate-900 dark:bg-red-900 dark:text-red-50', dot: 'bg-red-500', hex: 'FECACA' },
  { key: 'blue', fill: 'bg-blue-200 text-slate-900 dark:bg-blue-900 dark:text-blue-50', dot: 'bg-blue-500', hex: 'BFDBFE' },
  { key: 'green', fill: 'bg-green-200 text-slate-900 dark:bg-green-900 dark:text-green-50', dot: 'bg-green-500', hex: 'BBF7D0' },
  { key: 'orange', fill: 'bg-orange-200 text-slate-900 dark:bg-orange-900 dark:text-orange-50', dot: 'bg-orange-500', hex: 'FED7AA' },
  { key: 'purple', fill: 'bg-purple-200 text-slate-900 dark:bg-purple-900 dark:text-purple-50', dot: 'bg-purple-500', hex: 'E9D5FF' },
  { key: 'teal', fill: 'bg-teal-200 text-slate-900 dark:bg-teal-900 dark:text-teal-50', dot: 'bg-teal-500', hex: '99F6E4' },
  { key: 'yellow', fill: 'bg-yellow-200 text-slate-900 dark:bg-yellow-800 dark:text-yellow-50', dot: 'bg-yellow-500', hex: 'FEF08A' },
  { key: 'pink', fill: 'bg-pink-200 text-slate-900 dark:bg-pink-900 dark:text-pink-50', dot: 'bg-pink-500', hex: 'FBCFE8' },
  { key: 'brown', fill: 'bg-[#e0c9ae] text-slate-900 dark:bg-[#6b4f3a] dark:text-amber-50', dot: 'bg-[#8b5e3c]', hex: 'E0C9AE' },
  { key: 'slate', fill: 'bg-slate-300 text-slate-900 dark:bg-slate-600 dark:text-slate-50', dot: 'bg-slate-500', hex: 'CBD5E1' },
]
export type MassColor = (typeof MASS_PALETTE)[number]

/** The names 038 stored before the palette changed (039) → the colour they became; keeps the site right before 039 runs. */
const OLD_COLOR_KEYS: Record<string, string> = { sky: 'blue', emerald: 'green', amber: 'yellow', rose: 'red', violet: 'purple', teal: 'teal', orange: 'orange', lime: 'brown', fuchsia: 'pink', cyan: 'slate' }

/** The colour of a class: the stored one, else the palette by position (wrapping round); null for no class. */
export function classColor(classes: MassClass[], id: string | null | undefined): MassColor | null {
  const i = classes.findIndex(c => c.id === id)
  if (i < 0) return null
  const stored = classes[i].color
  const found = stored ? MASS_PALETTE.find(c => c.key === (OLD_COLOR_KEYS[stored] ?? stored)) : undefined
  if (found) return found
  const n = (classes[i].position ?? i + 1) - 1
  return MASS_PALETTE[((n % MASS_PALETTE.length) + MASS_PALETTE.length) % MASS_PALETTE.length]
}

// ---- data -------------------------------------------------------------------------------------

export type MassClass = { id: string; name: string; position: number | null; /** a palette name (038); absent before 038 */ color?: string | null }
export type MassChild = { id: string; class_id: string; name: string; phone: string | null; note: string | null; position: number | null }
export type Mass = { id: string; mass_date: string; notes: string | null }
export type MassAssignment = { mass_id: string; service_key: string; slot: number; class_id: string | null; child_id: string | null }

/**
 * The schedule as shown: the built-in MASS_GROUPS (the source of truth for keys and how many
 * lines a service has) with what the admins edited (037) laid over it — group titles, service names,
 * the labels of two-line services, and the order of the groups and of the services in a group.
 */
type State = {
  masses: Mass[]
  classes: MassClass[]
  children: MassChild[]
  loaded: boolean
  error: string | null
  groups: MassGroup[]
  /** false until the 037 tables were read: then the built-in names are shown and renaming is off */
  servicesReady: boolean
  /** false until 038 is run: the colour is then the palette by position and cannot be changed */
  colorsReady: boolean
  /** false until 041 is run: no link column on the services yet */
  linksReady: boolean
  /** false until 043 is run: no response text on the services yet */
  responsesReady: boolean
  /** false until 045 is run: a service cannot be marked «مرد طويل» yet */
  longReady: boolean
  /** the kinds of group (هنمسك ايه، مردات، …): the built-in ones until 044 is run */
  kinds: MassKind[]
  /** false until 044 is run: the kinds cannot be edited and a group cannot pick one */
  kindsReady: boolean
}

const EMPTY: State = { masses: [], classes: [], children: [], loaded: false, error: null, groups: MASS_GROUPS, servicesReady: false, colorsReady: false, linksReady: false, responsesReady: false, longReady: false, kinds: BUILT_IN_KINDS, kindsReady: false }

let state: State = EMPTY
const listeners = new Set<() => void>()

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}

export function useMass() {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

const byPosition = <T extends { position: number | null }>(a: T, b: T) => (a.position ?? 1e9) - (b.position ?? 1e9)

export async function loadMass() {
  if (!navigator.onLine) return set({ loaded: true })
  const [masses, classes, children] = await Promise.all([
    supabase.from('masses').select('id,mass_date,notes').order('mass_date', { ascending: false }),
    supabase.from('mass_classes').select('id,name,position,color'),
    supabase.from('mass_children').select('id,class_id,name,phone,note,position'),
  ])
  // no colour column yet (038 not run): ask again without it, and carry on with the palette by position
  let colorsReady = !classes.error
  let classRows = classes
  if (classes.error) {
    classRows = await supabase.from('mass_classes').select('id,name,position')
    colorsReady = false
  }
  const error = masses.error ?? classRows.error ?? children.error
  if (error) return set({ loaded: true, error: error.message })
  // the 037 list: missing tables or any failure → the built-in list, silently
  // newest columns first, then without them: response (043), link (041)
  const base = 'key,group_key,name,slots,slot_labels,position'
  let sv = await supabase.from('mass_services').select(`${base},link,response,long_response`)
  const longReady = !sv.error
  if (sv.error) sv = (await supabase.from('mass_services').select(`${base},link,response`)) as typeof sv // 045 not run yet
  const responsesReady = !sv.error
  if (sv.error) sv = (await supabase.from('mass_services').select(`${base},link`)) as typeof sv // 043 not run yet
  const linksReady = !sv.error
  if (sv.error) sv = (await supabase.from('mass_services').select(base)) as typeof sv // 041 not run yet
  // the kinds (044) and each group's kind; before 044: the built-in kinds, a group's kind from its key
  const k = await supabase.from('mass_group_kinds').select('key,title,color,has_response,has_many,position')
  const kindsReady = !k.error
  const kinds: MassKind[] = kindsReady
    ? (k.data as KindRow[]).sort((a, b) => a.position - b.position).map(r => ({ key: r.key, title: r.title.trim(), color: r.color, hasResponse: r.has_response, hasMany: r.has_many }))
    : BUILT_IN_KINDS
  let g = await supabase.from('mass_service_groups').select(kindsReady ? 'key,title,position,color,kind' : 'key,title,position,color')
  if (g.error) g = (await supabase.from('mass_service_groups').select('key,title,position')) as typeof g // 040 not run yet
  const ready = !g.error && !sv.error
  set({
    groups: ready ? fromRows(g.data as unknown as GroupRow[], sv.data as ServiceRow[], kinds) : withKinds(MASS_GROUPS, kinds),
    kinds,
    kindsReady: ready && kindsReady,
    servicesReady: ready,
    linksReady: ready && linksReady,
    responsesReady: ready && responsesReady,
    longReady: ready && longReady,
    loaded: true,
    error: null,
    masses: masses.data as Mass[],
    colorsReady,
    classes: (classRows.data as MassClass[]).sort(byPosition),
    children: (children.data as MassChild[]).sort(byPosition),
  })
}

type GroupRow = { key: string; title: string; position: number; color?: string | null; kind?: string | null }
type KindRow = { key: string; title: string; color: string; has_response: boolean; has_many: boolean; position: number }
type ServiceRow = { key: string; group_key: string; name: string; slots: number; slot_labels: string[] | null; position: number; link?: string | null; response?: string | null; long_response?: boolean | null }

/**
 * The schedule from the 037 tables — they hold the whole list (groups and services are added, moved and
 * deleted in the app). Tables that were never seeded → the built-in list.
 */
function fromRows(gs: GroupRow[], ss: ServiceRow[], kinds: MassKind[]): MassGroup[] {
  if (!gs.length) return withKinds(MASS_GROUPS, kinds)
  return [...gs]
    .sort((a, b) => a.position - b.position)
    .map((g): MassGroup => ({
      key: g.key,
      title: g.title.trim(),
      ...kindFields(g.kind ?? builtInKind(g.key), g.color ?? null, kinds),
      items: ss
        .filter(s => s.group_key === g.key)
        .sort((a, b) => a.position - b.position)
        .map((s): MassItem => ({
          key: s.key,
          label: s.name.trim(),
          ...(s.slots > 1 ? { slots: s.slots, slotLabels: s.slot_labels ?? [] } : {}),
          link: s.link?.trim() || null,
          response: s.response?.trim() || null,
          ...(s.long_response ? { long: true } : {}),
        })),
    }))
}

/** الخدمات: save a new order — the groups, and the services inside each (they stay in their group). */
export async function saveServiceOrder(groupKeys: string[], itemKeys: Record<string, string[]>): Promise<string | null> {
  const current = state.groups
  // shown in the new order at once (a drop must not jump back while it saves); a failure reloads the saved one
  set({
    groups: groupKeys.map(gk => {
      const g = current.find(x => x.key === gk)!
      return { ...g, items: itemKeys[gk].map(k => g.items.find(i => i.key === k)!) }
    }),
  })
  const groupRows = groupKeys.map((key, i) => ({ key, title: current.find(g => g.key === key)!.title, position: i + 1 }))
  const serviceRows = groupKeys.flatMap(gk => {
    const g = current.find(x => x.key === gk)!
    return itemKeys[gk].map((key, i) => {
      const it = g.items.find(x => x.key === key)!
      return { key, group_key: gk, name: it.label, slots: slotCount(it), slot_labels: slotCount(it) > 1 ? labelsFor(slotCount(it), it.slotLabels) : null, position: i + 1 }
    })
  })
  const g1 = await supabase.from('mass_service_groups').upsert(groupRows, { onConflict: 'key' })
  const g2 = g1.error ? null : await supabase.from('mass_services').upsert(serviceRows, { onConflict: 'key' })
  await loadMass()
  if (g1.error) return g1.error.message
  if (g2?.error) return g2.error.message
  return null
}

/** A key for a service or group made in the app (the built-in ones keep theirs). */
const newKey = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Save a group, leaving out what its database lacks yet: the kind (044), then the colour (040). */
async function upsertGroup(row: { key: string; title: string; position: number; color: string | null; kind: string | null }) {
  const { kind: _kind, ...noKind } = row
  const first = await supabase.from('mass_service_groups').upsert(state.kindsReady ? row : noKind, { onConflict: 'key' })
  if (!first.error || !first.error.message.includes('color')) return first
  const { color: _color, ...plain } = noKind
  return supabase.from('mass_service_groups').upsert(plain, { onConflict: 'key' })
}

/** A group takes its kind's colour. */
const kindColor = (kind: string | null) => state.kinds.find(k => k.key === kind)?.color ?? null

/** الخدمات: a new group at the end, of a kind. */
export function addGroup(title: string, kind: string | null): Promise<string | null> {
  return write(() => upsertGroup({ key: newKey('g'), title: title.trim(), position: state.groups.length + 1, color: kindColor(kind), kind }))
}

/** الخدمات: rename a group and/or change its kind. */
export function updateGroup(key: string, title: string, kind: string | null): Promise<string | null> {
  const position = state.groups.findIndex(g => g.key === key) + 1 // the place it has now
  return write(() => upsertGroup({ key, title: title.trim(), position, color: kindColor(kind), kind }))
}

/** الخدمات: delete a group and its services (the database cascades). */
export const deleteGroup = (key: string) => write(() => supabase.from('mass_service_groups').delete().eq('key', key))

export type ServiceInput = { name: string; groupKey: string; slots: number; slotLabels: string[]; link: string; response: string; long: boolean }

/** "youtube.com/…" → "https://youtube.com/…"; empty → null. */
export function normalizeLink(link: string): string | null {
  const l = link.trim()
  if (!l) return null
  return /^[a-z][a-z0-9+.-]*:/i.test(l) ? l : `https://${l}`
}

const serviceRow = (key: string, d: ServiceInput, position: number) => ({
  key,
  group_key: d.groupKey,
  name: d.name.trim(),
  slots: d.slots,
  slot_labels: d.slots > 1 ? labelsFor(d.slots, d.slotLabels).map(l => l.trim()) : null,
  position,
  // the link column exists only after 041: leave it out until then
  ...(state.linksReady ? { link: normalizeLink(d.link) } : {}),
  ...(state.responsesReady ? { response: d.response.trim() || null } : {}),
  ...(state.longReady ? { long_response: d.long } : {}),
})

/** الخدمات: a new service at the end of its group. */
export function addService(d: ServiceInput): Promise<string | null> {
  const position = (state.groups.find(g => g.key === d.groupKey)?.items.length ?? 0) + 1
  return write(() => supabase.from('mass_services').insert(serviceRow(newKey('s'), d, position)))
}

/** الخدمات: change a service — name, one or two lines and their labels, its group (moved → the end of the new one). */
export function updateService(key: string, d: ServiceInput): Promise<string | null> {
  const from = state.groups.find(g => g.items.some(i => i.key === key))
  const to = state.groups.find(g => g.key === d.groupKey)
  const position = from?.key === d.groupKey ? from.items.findIndex(i => i.key === key) + 1 : (to?.items.length ?? 0) + 1
  return write(() => supabase.from('mass_services').upsert(serviceRow(key, d, position), { onConflict: 'key' }))
}

/** الخدمات: delete a service (who served it in past masses is simply no longer shown). */
export const deleteService = (key: string) => write(() => supabase.from('mass_services').delete().eq('key', key))

/** Runs a write, then pulls everything again. Returns the error text, or null. */
async function write(run: () => PromiseLike<{ error: { message: string } | null }>): Promise<string | null> {
  const { error } = await run()
  if (error) return error.message
  await loadMass()
  return null
}

export async function createMass(date: string): Promise<{ id: string } | { error: string }> {
  const { data, error } = await supabase.from('masses').insert({ mass_date: date }).select('id').single()
  if (error) return { error: error.code === '23505' ? 'duplicate' : error.message }
  await loadMass()
  return { id: data.id as string }
}

export const deleteMass = (id: string) => write(() => supabase.from('masses').delete().eq('id', id))

export async function loadAssignments(massId: string): Promise<MassAssignment[] | string> {
  const { data, error } = await supabase.from('mass_assignments').select('mass_id,service_key,slot,class_id,child_id').eq('mass_id', massId)
  return error ? error.message : (data as MassAssignment[])
}

/** One line of the schedule: its class and child (either may be null). Saved at once. */
export async function saveAssignment(a: MassAssignment): Promise<string | null> {
  const { error } = await supabase.from('mass_assignments').upsert(a, { onConflict: 'mass_id,service_key,slot' })
  return error ? error.message : null
}

const clean = (s: string | null | undefined) => s?.trim() || null

export async function saveClass(id: string | null, name: string): Promise<string | null> {
  const n = name.trim()
  if (id) return write(() => supabase.from('mass_classes').update({ name: n }).eq('id', id))
  const position = Math.max(0, ...state.classes.map(c => c.position ?? 0)) + 1
  // a new class gets the first palette colour nobody uses yet, else wraps round
  const used = new Set(state.classes.map(c => classColor(state.classes, c.id)?.key))
  const color = (MASS_PALETTE.find(c => !used.has(c.key)) ?? MASS_PALETTE[state.classes.length % MASS_PALETTE.length]).key
  if (state.colorsReady) {
    const first = await supabase.from('mass_classes').insert({ name: n, position, color })
    if (!first.error) {
      await loadMass()
      return null
    }
    if (!first.error.message.includes('color_check')) return first.error.message
    // 039 not run yet: the old check refuses the new colour names — add it without a colour
  }
  return write(() => supabase.from('mass_classes').insert({ name: n, position }))
}

/** Picks a class's colour (038): shown at once, saved at once. */
export async function setClassColor(id: string, color: string): Promise<string | null> {
  return write(() => supabase.from('mass_classes').update({ color }).eq('id', id))
}

export const deleteClass = (id: string) => write(() => supabase.from('mass_classes').delete().eq('id', id))

export type ChildInput = { name: string; phone: string | null; note: string | null }

export async function saveChild(id: string | null, classId: string, d: ChildInput): Promise<string | null> {
  const row = { name: d.name.trim(), phone: clean(d.phone), note: clean(d.note) }
  if (id) return write(() => supabase.from('mass_children').update({ ...row, class_id: classId }).eq('id', id))
  const position = Math.max(0, ...state.children.filter(c => c.class_id === classId).map(c => c.position ?? 0)) + 1
  return write(() => supabase.from('mass_children').insert({ ...row, class_id: classId, position }))
}

export const deleteChild = (id: string) => write(() => supabase.from('mass_children').delete().eq('id', id))

// ---- who may use القداس: admins and members who joined with a code ------------------------------

let access = false
const accessListeners = new Set<() => void>()

/** True for an admin or a mass member. Hidden (false) until the server says so — and offline. */
export function useMassAccess() {
  return useSyncExternalStore(
    l => {
      accessListeners.add(l)
      return () => accessListeners.delete(l)
    },
    () => access,
  )
}

/** Signing out: the next account starts hidden again. */
export function resetMassAccess() {
  access = false
  state = EMPTY
  accessListeners.forEach(l => l())
  listeners.forEach(l => l())
}

/** Asks the server once (the sidebar item and the routes follow it). */
export async function refreshMassAccess() {
  if (!navigator.onLine) return
  const { data, error } = await supabase.rpc('is_mass_member')
  if (error) return // 036 not run yet, or no connection: stays as it was
  access = data === true
  accessListeners.forEach(l => l())
}

/** A one-time 6-digit code, valid 15 minutes, that gives a colleague the whole section. */
export async function createMassInvite(): Promise<{ ok: true; value: { code: string; expires_at: string } } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc('create_mass_invite')
  if (error) return { ok: false, error: error.message }
  return { ok: true, value: (data as { code: string; expires_at: string }[])[0] }
}

export type MassMember = { user_id: string; email: string; display_name: string | null; joined_at: string }

export async function listMassMembers(): Promise<MassMember[] | string> {
  const { data, error } = await supabase.rpc('admin_list_mass_members')
  return error ? error.message : (data as MassMember[])
}

export async function removeMassMember(userId: string): Promise<string | null> {
  const { error } = await supabase.rpc('remove_mass_member', { p_user: userId })
  return error ? error.message : null
}

/** A member leaves the section (admins have no membership to leave). */
export async function leaveMass(): Promise<string | null> {
  const { error } = await supabase.rpc('leave_mass')
  if (error) return error.message
  await refreshMassAccess()
  return null
}

/** How many lines of this mass each child serves in: only children with at least one, most first, then by name. */
export function massCounts(rows: Record<string, MassAssignment>, children: MassChild[], classes: MassClass[]) {
  const n = new Map<string, number>()
  for (const a of Object.values(rows)) if (a.child_id) n.set(a.child_id, (n.get(a.child_id) ?? 0) + 1)
  return children
    .filter(c => n.has(c.id))
    .map(child => ({ child, cls: classes.find(c => c.id === child.class_id), count: n.get(child.id)! }))
    .sort((x, y) => y.count - x.count || x.child.name.localeCompare(y.child.name, 'ar'))
}
