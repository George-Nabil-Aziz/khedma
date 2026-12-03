import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { go, type Path } from '../lib/router'
import { useStore } from '../lib/store'
import { dmy } from '../lib/serviceYear'
import {
  MASS_PALETTE,
  classColor,
  copticDate,
  massCounts,
  setClassColor,
  saveServiceOrder,
  addGroup,
  updateGroup,
  deleteGroup,
  addService,
  updateService,
  deleteService,
  groupFill,
  kindOf,
  groupTitle,
  titleRest,
  slotCount,
  slotsOf,
  slotText,
  labelsFor,
  MAX_SLOTS,
  type ServiceInput,
  type MassItem,
  ALTAR,
  ALTAR_FILL,
  altarHolders,
  altarLast,
  createMass,
  deleteChild,
  deleteClass,
  deleteMass,
  loadAssignments,
  loadMass,
  saveAssignment,
  saveChild,
  saveClass,
  useMass,
  type MassAssignment,
  type MassClass,
} from '../lib/mass'
import { openPicker } from '../lib/picker'
import { duties, massImage, massText, servantText } from '../lib/massShare'
import { load, save } from '../lib/storage'
import { telLink, whatsappLink } from '../lib/phones'
import { Loading } from '../components/Loading'
import { SortableList, type DragHandle } from '../components/SortableList'
import { toast } from '../components/Toast'
import { confirmDialog } from '../components/ConfirmDialog'
import { ArrowBackIcon, CardsIcon, ChurchIcon, CloudOffIcon, HashIcon, LinkIcon, PencilIcon, PhoneIcon, ChevronDownIcon, CopyIcon, DownloadIcon, GripIcon, ImageIcon, SheetIcon, ShareIcon, PlusIcon, TableIcon, TrashIcon, WhatsAppIcon, XIcon } from '../components/Icons'

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800'
const errorBox = 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300'
const iconBtn = 'grid size-9 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800'

/** "4-12-2026 · 25 هاتور" */
const massDay = (iso: string) => `${dmy(iso)} · ${copticDate(iso)}`

/** The same, as two parts: the Gregorian date, then the Coptic one in a soft badge of its own. */
function MassDay({ iso, className = '' }: { iso: string; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      <span dir="ltr" className="whitespace-nowrap">{dmy(iso)}</span>
      {/* a pill that may drop under the date on a very narrow screen, but never breaks inside itself */}
      <span className="shrink-0 whitespace-nowrap rounded-full bg-indigo-50 px-2.5 py-0.5 text-[0.8em] font-semibold text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">{copticDate(iso)}</span>
    </span>
  )
}

function OfflineNote() {
  const { t } = useI18n()
  const { online } = useStore()
  if (online) return null
  return (
    <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      <CloudOffIcon className="size-4 shrink-0" />
      {t('needsOnline')}
    </div>
  )
}

const COUNTS_BY_KEY = 'massCountsBy'

/**
 * العدد, by المخدومين (each child serving in this mass) or by الخدام (each servant class): how many
 * lines, and — folded under the name — what they do.
 */
function CountsTable({ rows }: { rows: Record<string, MassAssignment> }) {
  const { t } = useI18n()
  const { classes, children, groups } = useMass()
  const [by, setByState] = useState<'children' | 'servants'>(() => (load(COUNTS_BY_KEY) === 'servants' ? 'servants' : 'children'))
  const setBy = (v: 'children' | 'servants') => {
    setByState(v)
    save(COUNTS_BY_KEY, v)
  }
  const all = duties({ groups, rows, children }, t('massAltarDuty'))
  const childName = (id: string | null) => children.find(c => c.id === id)?.name
  const entries =
    by === 'children'
      ? massCounts(rows, children, classes).map(x => ({ id: x.child.id, name: x.child.name, cls: x.cls, count: x.count, mine: all.filter(d => d.childId === x.child.id) }))
          .map(x => ({ ...x, count: x.mine.length }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'))
      : classes
          .map(c => ({ id: c.id, name: c.name, cls: undefined as MassClass | undefined, dot: c.id, mine: all.filter(d => d.classId === c.id) }))
          .filter(x => x.mine.length)
          .map(x => ({ ...x, count: x.mine.length }))
  const [closed, setClosed] = useState<string[]>([])
  const anyOpen = entries.some(x => !closed.includes(x.id))
  const toggle = (id: string) => setClosed(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]))
  const tab = (on: boolean) => `min-w-0 rounded-md px-4 py-1.5 text-sm font-semibold ${on ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-300'}`
  return (
    <div className="space-y-3">
      <div role="group" className="grid grid-cols-2 rounded-lg bg-slate-100 p-0.5 sm:inline-grid dark:bg-slate-800">
        <button className={tab(by === 'children')} aria-pressed={by === 'children'} onClick={() => setBy('children')}>
          {t('massByServed')}
        </button>
        <button className={tab(by === 'servants')} aria-pressed={by === 'servants'} onClick={() => setBy('servants')}>
          {t('massByServants')}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <p className="flex-1 font-semibold">
          {t(by === 'children' ? 'massChildrenServing' : 'massServantsServing')}: <span dir="ltr">{entries.length}</span>
        </p>
        {entries.length > 0 && (
          <button
            onClick={() => setClosed(anyOpen ? entries.map(x => x.id) : [])}
            className="shrink-0 whitespace-nowrap rounded-xl border border-slate-300 px-4 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {anyOpen ? t('massCollapseAll') : t('massExpandAll')}
          </button>
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {entries.map((x, i) => {
          const open = !closed.includes(x.id)
          return (
            <div key={x.id} className="border-t border-slate-200 first:border-t-0 dark:border-slate-800">
              <button type="button" onClick={() => toggle(x.id)} aria-expanded={open} className={`flex w-full items-center gap-1 py-2 pe-3 ps-1 text-start hover:bg-slate-50 dark:hover:bg-slate-800/60 ${i % 2 ? stripe : ''}`}>
                <ChevronDownIcon className={`mx-1.5 size-4 shrink-0 text-slate-500 transition-transform ${open ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} />
                <Num n={i + 1} />
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {by === 'servants' && <ClassDot id={x.id} />}
                  <span className="min-w-0">
                    <span className="font-semibold">{x.name}</span>{' '}
                    {x.cls && <span className={`ms-1 inline-block rounded-full px-2 py-px align-middle text-xs font-semibold ${classColor(classes, x.cls.id)?.fill ?? 'bg-slate-100 dark:bg-slate-800'}`}>{x.cls.name}</span>}
                  </span>
                </span>
                <span dir="ltr" title={t('massCount')} className="grid min-w-8 shrink-0 place-items-center rounded-full bg-indigo-600 px-2 py-0.5 text-sm font-bold text-white">
                  {x.count}
                </span>
              </button>
              {open && (
                <ul className="space-y-1 border-t border-slate-100 py-2 pe-3 ps-14 text-sm dark:border-slate-800">
                  {x.mine.map((d, j) => (
                    <li key={j} className="flex gap-2">
                      <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-indigo-400" />
                      <span className="min-w-0">
                        {/* a space between the parts, so the last letter of one never joins the first of the next */}
                        <span className="font-semibold">{d.service}</span> {d.long && <LongTag />} {d.group && <span className="ms-1 text-xs text-slate-500">{d.group}</span>}{' '}
                        {by === 'servants' && (d.childId ? <span className="ms-1 whitespace-nowrap text-indigo-700 dark:text-indigo-300">← {childName(d.childId)}</span> : <span className="ms-1 whitespace-nowrap text-amber-700 dark:text-amber-400">← {t('massNoChildYet')}</span>)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The colour dot of a class, so the colours on the schedule can be matched to names. */
function ClassDot({ id, onClick }: { id: string; onClick?: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { classes, colorsReady } = useMass()
  const c = classColor(classes, id)
  if (!c) return null
  if (!onClick || !colorsReady) return <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${c.dot}`} />
  // tap the dot to pick another colour; a roomy button around a small dot, easy to hit on a phone
  return (
    <button type="button" onClick={onClick} disabled={!online} title={t('massColor')} aria-label={t('massColor')} className="-m-2 grid size-7 shrink-0 place-items-center rounded-full disabled:opacity-60">
      <span className={`size-3 rounded-full ring-2 ring-white/80 dark:ring-slate-900/80 ${c.dot}`} />
    </button>
  )
}

/** The palette as swatches: tap one to give the class that colour (saved at once). */
function ColorRow({ id, onDone }: { id: string; onDone: () => void }) {
  const { t } = useI18n()
  const { classes } = useMass()
  const current = classColor(classes, id)?.key
  async function pick(key: string) {
    onDone()
    if (key === current) return
    const err = await setClassColor(id, key)
    if (err) toast(err)
  }
  return (
    <div className="flex flex-wrap gap-2 border-t border-slate-100 px-3 py-2.5 dark:border-slate-800" role="group" aria-label={t('massColor')}>
      {MASS_PALETTE.map(c => (
        <button key={c.key} type="button" onClick={() => pick(c.key)} aria-label={c.key} aria-pressed={c.key === current} className={`grid size-9 place-items-center rounded-full ${c.fill} ${c.key === current ? 'ring-2 ring-indigo-500' : 'ring-1 ring-slate-300 dark:ring-slate-600'}`}>
          <span className={`size-3 rounded-full ${c.dot}`} />
        </button>
      ))}
    </div>
  )
}

/** A small muted running number before an entry; a fixed width so the names line up. */
function Num({ n }: { n: number }) {
  return (
    <span dir="ltr" className="w-7 shrink-0 text-center text-sm tabular-nums text-slate-400">
      {n}
    </span>
  )
}

/**
 * A bar of equal-width tabs in one row — the phone look of the app's other tab bars (boxes, the open
 * one filled with the accent); short text that never wraps, so four fit at 360px.
 */
function TabBar({ cols, tabs }: { cols: 3 | 4; tabs: { on: boolean; label: string; path: Path }[] }) {
  return (
    <nav className={`grid max-w-xl gap-1.5 ${cols === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
      {tabs.map(x => (
        <button
          key={x.path}
          onClick={() => go(x.path)}
          aria-current={x.on ? 'page' : undefined}
          className={`min-w-0 truncate rounded-lg border px-1 py-2 text-center text-xs font-semibold sm:text-sm ${
            x.on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-slate-200'
          }`}
        >
          {x.label}
        </button>
      ))}
    </nav>
  )
}

/** The tabs of القداس: the masses, the names to pick from, the services, and sharing. */
export function MassTabs({ active }: { active: 'masses' | 'names' | 'services' | 'share' }) {
  const { t } = useI18n()
  return (
    <TabBar
      cols={4}
      tabs={[
        { on: active === 'masses', label: t('massList'), path: '/masses' },
        { on: active === 'names', label: t('massNames'), path: '/mass-names' },
        { on: active === 'services', label: t('massServices'), path: '/mass-services' },
        { on: active === 'share', label: t('share'), path: '/mass-share' },
      ]}
    />
  )
}

/** The three sub-tabs of الأسماء: classes with their children, only the classes, only the children. */
function NamesTabs({ active }: { active: 'names' | 'servants' | 'children' }) {
  const { t } = useI18n()
  const { classes, children } = useMass() // live totals in the tab names
  return (
    <TabBar
      cols={3}
      tabs={[
        { on: active === 'names', label: `${t('massAll')} (${classes.length + children.length})`, path: '/mass-names' },
        { on: active === 'servants', label: `${t('massServants')} (${classes.length})`, path: '/mass-servants' },
        { on: active === 'children', label: `${t('massChildren')} (${children.length})`, path: '/mass-children' },
      ]}
    />
  )
}

// ---- list ---------------------------------------------------------------------

/** The masses, newest first; add one by its date, delete one. */
export function MassesPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { masses, loaded, error } = useMass()
  const [adding, setAdding] = useState(false)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    loadMass()
  }, [])

  async function add(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setFormError('')
    const r = await createMass(date)
    setBusy(false)
    if ('error' in r) return setFormError(r.error === 'duplicate' ? t('massDuplicate') : r.error)
    go(`/mass/${r.id}`)
  }

  async function remove(id: string, iso: string) {
    const ok = await confirmDialog({ title: t('deleteMass'), message: t('deleteMassConfirm').replace('{date}', massDay(iso)), confirmLabel: t('deleteMass'), danger: true })
    if (!ok) return
    const err = await deleteMass(id)
    if (err) toast(err)
  }

  if (!loaded) return <Loading />

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <MassTabs active="masses" />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {adding ? (
        <form onSubmit={add} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="flex items-center gap-2 font-bold">
            <ChurchIcon className="size-5 text-indigo-600 dark:text-indigo-300" />
            {t('newMass')}
          </h2>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">{t('massDate')}</span>
            <input type="date" required dir="ltr" className={input} value={date} onChange={e => setDate(e.target.value)} onClick={openPicker} disabled={busy} autoFocus />
          </label>
          {date && <MassDay iso={date} className="text-sm text-slate-500" />}
          {formError && <p className={errorBox}>{formError}</p>}
          <div className="flex gap-2">
            <button disabled={!online || busy || !date} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              {t('save')}
            </button>
            <button type="button" onClick={() => setAdding(false)} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
              {t('cancel')}
            </button>
          </div>
        </form>
      ) : (
        <button
          onClick={() => setAdding(true)}
          disabled={!online}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          <PlusIcon className="size-5" />
          {t('newMass')}
        </button>
      )}

      {masses.length === 0 && !adding && (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-slate-500">
          <ChurchIcon className="size-10 text-slate-300 dark:text-slate-600" />
          <p className="font-semibold">{t('noMasses')}</p>
        </div>
      )}

      <section className="space-y-2">
        {masses.map(m => (
          <div key={m.id} className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white pe-2 hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/40">
            <button onClick={() => go(`/mass/${m.id}`)} className="flex min-w-0 flex-1 items-center gap-2 p-4 text-start">
              <ChurchIcon className="size-5 shrink-0 text-indigo-600 dark:text-indigo-300" />
              <MassDay iso={m.mass_date} className="min-w-0 flex-1 text-lg font-bold" />
            </button>
            <button onClick={() => remove(m.id, m.mass_date)} disabled={!online} title={t('deleteMass')} aria-label={t('deleteMass')} className={`${iconBtn} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10`}>
              <TrashIcon />
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}

// ---- one mass -----------------------------------------------------------------

const keyOf = (service: string, slot: number) => `${service}#${slot}`
/** «مرد طويل»: a red dashed frame round its row (كروت) or its cell (جدول), and a small red tag by its name. */
const longBox = 'm-1.5 rounded-lg border-2! border-dashed! border-red-500! bg-red-50/40 dark:bg-red-500/5'
/** Every other service (all its lines alike) is a shade darker, to tell one from the next at a glance. */
const stripe = 'bg-slate-100 dark:bg-slate-800/60'
const longCell = 'border-2 border-dashed border-red-500 bg-red-50/40 dark:bg-red-500/5'
function LongTag() {
  const { t } = useI18n()
  return <span className="ms-1.5 inline-block whitespace-nowrap rounded-full border border-dashed border-red-500 px-2 py-px align-middle text-xs font-bold text-red-600 dark:text-red-400">{t('massLongResponse')}</span>
}
const VIEW_KEY = 'massView'
const COLLAPSED_KEY = 'massCollapsed'
const SERVICES_COLLAPSED_KEY = 'massServicesCollapsed'
/** A button of the export row. */
const outBtn = 'flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-3 text-sm font-bold text-white disabled:opacity-60 sm:gap-2 sm:px-5'

/** The schedule of one mass: per service, a class of servants and one of its children. */
export function MassPage({ id }: { id: string }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { masses, classes, children, loaded, groups } = useMass()
  const [exporting, setExporting] = useState(false)
  const [menu, setMenu] = useState(false)
  const [q, setQ] = useState('') // search by a child's name: only the lines of the children matching it show
  const [rows, setRows] = useState<Record<string, MassAssignment> | null>(null)
  const [error, setError] = useState('')
  // جدول (the sheet) or كروت (cards): remembered on this device
  const [view, setViewState] = useState<'table' | 'cards' | 'counts'>(() => {
    const v = load(VIEW_KEY)
    return v === 'cards' || v === 'counts' ? v : 'table'
  })
  const setView = (v: 'table' | 'cards' | 'counts') => {
    setViewState(v)
    save(VIEW_KEY, v)
  }

  useEffect(() => {
    loadMass()
    loadAssignments(id).then(r => {
      if (typeof r === 'string') {
        setError(r)
        setRows({})
      } else setRows(Object.fromEntries(r.map(a => [keyOf(a.service_key, a.slot), a])))
    })
  }, [id])

  const mass = masses.find(m => m.id === id)
  if (!loaded || !rows) return <Loading />
  if (!mass) return <p className="py-10 text-center text-slate-500">{t('massNotFound')}</p>

  // search: letters that are spelled in more than one way count the same
  const fold = (x: string) => x.replace(/[ً-ٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase().trim()
  const needle = fold(q)
  /** Whether the line shows: always without a search, else when its child's name has the search in it. */
  const hit = (service: string, slot: number) => {
    if (!needle) return true
    const name = children.find(c => c.id === rows[keyOf(service, slot)]?.child_id)?.name
    return !!name && fold(name).includes(needle)
  }
  const hitChild = (id: string | null) => fold(children.find(c => c.id === id)?.name ?? '').includes(needle)

  // الولاد اللى هتقف على المذبح: the lines picked so far and one empty one to add the next (only the matching ones while searching)
  const altarLines = Array.from({ length: Math.min(MAX_SLOTS, altarLast(rows) + (needle ? 0 : 1)) }, (_, i) => i + 1).filter(slot => hit(ALTAR, slot))

  /** Pick a class (child cleared) or a child; shown at once, saved to Supabase, undone if it fails. */
  async function change(service: string, slot: number, patch: { class_id: string | null; child_id: string | null }) {
    const k = keyOf(service, slot)
    const before = rows![k]
    const next: MassAssignment = { mass_id: id, service_key: service, slot, ...patch }
    setRows(r => ({ ...r, [k]: next }))
    const err = await saveAssignment(next)
    if (err) {
      setRows(r => {
        const copy = { ...r }
        if (before) copy[k] = before
        else delete copy[k]
        return copy
      })
      toast(err)
    }
  }

  const select = 'w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700'
  const plain = 'bg-white dark:bg-slate-800'
  const dim = 'text-slate-400 dark:text-slate-500' // the placeholder shows muted while the field is empty
  const normal = 'text-slate-900 dark:text-slate-100' // the options of an empty field keep normal text

  /**
   * The two dropdowns of one line, the same in both views: servant class, then a child. With no
   * servant picked the child list holds everyone, grouped by class; picking a child then does not
   * fill the servant. A × beside a field (only when it has a value) empties it and saves at once.
   */
  const pickers = (service: string, slot: number) => {
    const a = rows[keyOf(service, slot)]
    const classId = a?.class_id ?? ''
    const childId = a?.child_id ?? ''
    const color = classColor(classes, classId) // the servant field takes its class's colour
    const clear = (label: string, onClear: () => void) => (
      <button type="button" onClick={onClear} disabled={!online} title={t('clear')} aria-label={`${t('clear')}: ${label}`} className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-600 disabled:opacity-40 dark:hover:bg-slate-700">
        <XIcon className="size-4" />
      </button>
    )
    const option = (c: { id: string; name: string }, plainText = false) => (
      <option key={c.id} value={c.id} className={plainText ? normal : undefined}>
        {c.name}
      </option>
    )
    return [
      <div key="s" className="flex items-center gap-1">
        <select className={`${select} ${color?.fill ?? `${plain} ${dim}`}`} disabled={!online} value={classId} aria-label={t('massServant')} onChange={e => change(service, slot, { class_id: e.target.value || null, child_id: null })}>
          <option value="" disabled hidden>{t('pickServant')}</option>
          {classes.map(c => option(c, !color))}
        </select>
        {classId && clear(t('massServant'), () => change(service, slot, { class_id: null, child_id: null }))}
      </div>,
      <div key="c" className="flex items-center gap-1">
        <select className={`${select} ${plain} ${childId ? '' : dim}`} disabled={!online} value={childId} aria-label={t('massServed')} onChange={e => change(service, slot, { class_id: classId || children.find(c => c.id === e.target.value)?.class_id || null, child_id: e.target.value || null })}>
          <option value="" disabled hidden>{t('pickChild')}</option>
          {classId
            ? children.filter(c => c.class_id === classId).map(c => option(c, !childId))
            : classes.map(cl => (
                <optgroup key={cl.id} label={cl.name}>
                  {children.filter(c => c.class_id === cl.id).map(c => option(c, !childId))}
                </optgroup>
              ))}
        </select>
        {childId && clear(t('massServed'), () => change(service, slot, { class_id: classId || null, child_id: null }))}
      </div>,
    ]
  }

  const slotLabel = (it: MassItem, slot: number) => (
    <>
      <span className="whitespace-pre-line">{it.label}</span>{" "}
      {slotCount(it) > 1 && <span className="ms-1 text-sm font-normal text-slate-500">{slotText(it, slot)}</span>}
      {it.long && <LongTag />}
    </>
  )

  // كروت: a card per group, a row per line (on a phone the service is the row's title)
  const line = (it: MassItem, slot: number, odd: boolean) => {
    const service = it.key
    const [servant, child] = pickers(service, slot)
    return (
      <div key={keyOf(service, slot)} className={`grid gap-2 border-t border-slate-300 p-3 first:border-t-0 dark:border-slate-600 sm:grid-cols-3 sm:items-center ${it.long ? longBox : odd ? stripe : ''}`}>
        {servant}
        {child}
        <span className="font-semibold max-sm:order-first">{slotLabel(it, slot)}</span>
      </div>
    )
  }

  // جدول: the sheet — it keeps this layout on a phone and scrolls sideways inside its own box
  const sheet = (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full min-w-[760px] border-collapse text-start">
        <thead>
          <tr className="bg-slate-100 text-sm dark:bg-slate-800">
            <th className="w-[36%] border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massServant')}</th>
            <th className="w-[30%] border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massServed')}</th>
            <th className="border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massService')}</th>
          </tr>
        </thead>
        <tbody>
          {groups.filter(g => g.items.some(it => slotsOf(it).some(sl => hit(it.key, sl)))).map(g => (
            <Fragment key={g.key}>
              <tr>
                <th colSpan={3} style={groupBar(g).style} className="border border-slate-200 px-3 py-2 text-center text-sm font-bold text-slate-900 dark:border-slate-700">
                  {g.title}
                </th>
              </tr>
              {g.items.flatMap((it, ii) =>
                slotsOf(it).filter(slot => hit(it.key, slot)).map(slot => {
                  const [servant, child] = pickers(it.key, slot)
                  return (
                    <tr key={keyOf(it.key, slot)} className={ii % 2 ? stripe : ''}>
                      <td className={`border border-slate-200 p-1.5 dark:border-slate-700 ${classColor(classes, rows[keyOf(it.key, slot)]?.class_id)?.fill ?? ''}`}>{servant}</td>
                      <td className="border border-slate-200 p-1.5 dark:border-slate-700">{child}</td>
                      <td className={`px-3 py-1.5 font-semibold ${it.long ? longCell : 'border border-slate-200 dark:border-slate-700'}`}>{slotLabel(it, slot)}</td>
                    </tr>
                  )
                }),
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )

  // الولاد اللى هتقف على المذبح — كروت: a card like the others, a row per line
  const altarHolderList = altarHolders(groups, rows, children).filter(h => !needle || hitChild(h.childId))
  const altarCards = (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <h3 style={{ backgroundColor: `#${ALTAR_FILL}` }} className="px-3 py-2 text-sm font-bold text-slate-900">{t('massAltar')}</h3>
      {altarHolderList.map((h, i) => (
        <div key={`h${i}`} className={`grid gap-2 border-t border-slate-300 p-3 first:border-t-0 sm:grid-cols-3 sm:items-center dark:border-slate-600 ${i % 2 ? stripe : ''}`}>
          <span className={`rounded-lg px-3 py-2 ${classColor(classes, h.classId)?.fill ?? ''}`}>{classes.find(c => c.id === h.classId)?.name}</span>
          <span className="px-3 py-2">{children.find(c => c.id === h.childId)?.name}</span>
          <span className="font-semibold max-sm:order-first">{h.service}</span>
        </div>
      ))}
      {altarLines.map((slot, j) => {
        const [servant, child] = pickers(ALTAR, slot)
        return (
          <div key={slot} className={`grid gap-2 border-t border-slate-300 p-3 first:border-t-0 sm:grid-cols-3 sm:items-center dark:border-slate-600 ${(altarHolderList.length + j) % 2 ? stripe : ''}`}>
            {servant}
            {child}
          </div>
        )
      })}
    </section>
  )

  // الولاد اللى هتقف على المذبح — جدول: a table of its own, as wide as the sheet and scrolling with it
  const altar = (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <table className="w-full min-w-[760px] border-collapse text-start">
        <thead>
          <tr>
            <th colSpan={3} style={{ backgroundColor: `#${ALTAR_FILL}` }} className="border border-slate-200 px-3 py-2 text-center text-sm font-bold text-slate-900 dark:border-slate-700">
              {t('massAltar')}
            </th>
          </tr>
          <tr className="bg-slate-100 text-sm dark:bg-slate-800">
            <th className="w-[36%] border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massServant')}</th>
            <th className="w-[30%] border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massServed')}</th>
            <th className="border border-slate-200 px-3 py-2 text-start font-bold dark:border-slate-700">{t('massService')}</th>
          </tr>
        </thead>
        <tbody>
          {/* القارورة، ابريق المياه، الشورية: filled by themselves from the schedule above */}
          {altarHolderList.map((h, i) => (
            <tr key={`h${i}`} className="bg-slate-50 dark:bg-slate-800/50">
              <td className={`border border-slate-200 px-3 py-2 dark:border-slate-700 ${classColor(classes, h.classId)?.fill ?? ''}`}>{classes.find(c => c.id === h.classId)?.name}</td>
              <td className="border border-slate-200 px-3 py-2 dark:border-slate-700">{children.find(c => c.id === h.childId)?.name}</td>
              <td className="border border-slate-200 px-3 py-2 font-semibold dark:border-slate-700">{h.service}</td>
            </tr>
          ))}
          {altarLines.map(slot => {
            const [servant, child] = pickers(ALTAR, slot)
            return (
              <tr key={slot} className={slot % 2 ? '' : stripe}>
                <td className={`border border-slate-200 p-1.5 dark:border-slate-700 ${classColor(classes, rows[keyOf(ALTAR, slot)]?.class_id)?.fill ?? ''}`}>{servant}</td>
                <td className="border border-slate-200 p-1.5 dark:border-slate-700">{child}</td>
                <td className="border border-slate-200 dark:border-slate-700" />
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  /** This mass as the exports need it, with the saved service names and order. */
  const sheetData = () => ({ dateText: dmy(mass!.mass_date), copticText: copticDate(mass!.mass_date), groups, rows: rows ?? {}, classes, children })
  const headings = () => ({ servant: t('massServant'), served: t('massServed'), service: t('massService'), altar: t('massAltar') })

  // each file is built only when asked for (exceljs and html2canvas are big libraries)
  async function run(make: () => Promise<void>) {
    setExporting(true)
    try {
      await make()
    } catch (e) {
      toast((e as Error).message)
    }
    setExporting(false)
  }
  const exportExcel = () =>
    run(async () => {
      const { exportMass } = await import('../lib/exportMass')
      await exportMass({ ...sheetData(), labels: headings() })
    })
  const exportImage = () => run(() => massImage(sheetData(), headings()))

  // a text (the whole schedule, or one class for its servant) goes to the clipboard at once; if that is blocked, the share sheet
  async function sendText(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast(t('massTextCopied'))
    } catch {
      try {
        if (!navigator.share) throw new Error('no share')
        await navigator.share({ text })
      } catch (e) {
        if ((e as Error).name !== 'AbortError') toast(t('massCopyFailed'))
      }
    }
  }
  /** A choice in the export menu: the menu shuts, then it runs. */
  const pickOut = (act: () => unknown) => {
    setMenu(false)
    act()
  }
  // the classes with a line in this mass (a servant picked, or a child of theirs), in the classes' order
  const used = new Set(duties({ groups, rows, children }, '').map(x => x.classId))
  const servantClasses = classes.filter(c => used.has(c.id))
  const menuItem = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start font-semibold hover:bg-slate-100 dark:hover:bg-slate-800'

  const toggle = (on: boolean) =>
    `min-w-0 rounded-md px-4 py-1.5 ${on ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-300'}`

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-16">
      <MassTabs active="masses" />
      <button onClick={() => go('/masses')} className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
        <ArrowBackIcon className="size-4" />
        {t('massList')}
      </button>
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {/* phone: the date, then the view bar full width, then export; wider screens: date and view bar on one row */}
      <div className="space-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:space-y-0">
        <h2 className="flex min-w-0 items-center gap-2 text-xl font-bold sm:flex-1">
          <ChurchIcon className="size-6 shrink-0 text-indigo-600 dark:text-indigo-300" />
          <MassDay iso={mass.mass_date} />
        </h2>
        {/* icons only (the name shows on hover and is read out): table, cards, counts */}
        <div role="group" aria-label={t('massView')} className="grid grid-cols-3 rounded-lg bg-slate-100 p-0.5 sm:flex dark:bg-slate-800">
          {(
            [
              ['table', t('massViewTable'), TableIcon],
              ['cards', t('massViewCards'), CardsIcon],
              ['counts', t('massViewCounts'), HashIcon],
            ] as const
          ).map(([v, label, Icon]) => (
            <button key={v} className={toggle(view === v)} aria-pressed={view === v} onClick={() => setView(v)} title={label} aria-label={label}>
              <Icon className="mx-auto size-5" />
            </button>
          ))}
        </div>
      </div>

      {/* تصدير: one button; its menu holds Excel, a picture, the text, and a text per class for its servant */}
      <div className="flex flex-wrap items-center gap-2">
      <div className="relative max-sm:w-full">
        <button onClick={() => setMenu(m => !m)} disabled={exporting} aria-expanded={menu} aria-haspopup="menu" className={`${outBtn} w-full bg-indigo-600 hover:bg-indigo-700 sm:w-auto`}>
          <DownloadIcon className="size-5 shrink-0" />
          <span>{t('massExportMenu')}</span>
          <ChevronDownIcon className={`size-4 shrink-0 transition-transform ${menu ? 'rotate-180' : ''}`} />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
            <div role="menu" className="absolute inset-x-0 top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl sm:inset-x-auto sm:inset-s-0 sm:w-80 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  [exportExcel, 'Excel', SheetIcon, 'text-emerald-600'],
                  [exportImage, t('massImage'), ImageIcon, 'text-sky-600'],
                  [() => sendText(massText(sheetData(), t('massAltar'))), t('massText'), CopyIcon, 'text-indigo-600'],
                ] as const
              ).map(([act, label, Icon, color]) => (
                <button key={label} role="menuitem" onClick={() => pickOut(act)} className={menuItem}>
                  <Icon className={`size-5 shrink-0 ${color}`} />
                  {label}
                </button>
              ))}
              <div className="mx-2 mt-1.5 border-t border-slate-200 pt-2 dark:border-slate-700">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <WhatsAppIcon className="size-4 shrink-0 text-emerald-500" />
                  {t('massForServant')}
                </div>
                <p className="text-xs text-slate-500">{t('massForServantHelp')}</p>
              </div>
              {servantClasses.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">{t('massNoServantsYet')}</p>}
              {servantClasses.map(c => (
                <button key={c.id} role="menuitem" onClick={() => pickOut(() => sendText(servantText(sheetData(), c.id, { altarDuty: t('massAltarDuty'), noChild: t('massNoChildYet') })))} className={menuItem}>
                  <span aria-hidden className={`size-3 shrink-0 rounded-full ${classColor(classes, c.id)?.dot ?? 'bg-slate-300'}`} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <CopyIcon className="size-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      {/* بحث بسيط باسم الولد: يظهر بس اللى اسمه فيه الكلام ده */}
      {view !== 'counts' && (
        <input
          type="search"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={t('searchName')}
          aria-label={t('searchName')}
          className="min-w-40 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:max-w-xs dark:border-slate-700 dark:bg-slate-900"
        />
      )}
      </div>

      {view === 'counts' ? (
        <CountsTable rows={rows} />
      ) : view === 'table' ? (
        <>
          {sheet}
          {altar}
        </>
      ) : (
        <>
          {/* column titles, only where the rows are laid out as columns (not on a phone) */}
          <div className="hidden grid-cols-3 gap-2 px-3 text-sm font-bold text-slate-500 sm:grid">
            <span>{t('massServant')}</span>
            <span>{t('massServed')}</span>
            <span>{t('massService')}</span>
          </div>

          {groups.filter(g => g.items.some(it => slotsOf(it).some(sl => hit(it.key, sl)))).map(g => (
            <section key={g.key} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <h3 style={groupBar(g).style} className="px-3 py-2 text-sm font-bold text-slate-900">{g.title}</h3>
              {g.items.flatMap(it => slotsOf(it).filter(slot => hit(it.key, slot)).map(slot => [it, slot] as const)).map(([it, slot], i) => line(it, slot, i % 2 === 1))}
            </section>
          ))}
          {altarCards}
        </>
      )}
    </div>
  )
}

/** A phone field with one number or more (split by a dash, slash or comma): each gets call and WhatsApp. */
function PhoneLinks({ phone }: { phone: string }) {
  const { t } = useI18n()
  const numbers = phone
    .split(/[-–/،,]/)
    .map(n => n.trim())
    .filter(n => n.replace(/\D/g, '').length >= 3)
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {numbers.map(n => (
        <span key={n} className="flex items-center">
          <span dir="ltr">{n}</span>
          <a href={telLink(n)} title={t('call')} aria-label={t('call')} className="grid size-7 place-items-center rounded-md text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/10">
            <PhoneIcon className="size-4" />
          </a>
          <a href={whatsappLink(n)} target="_blank" rel="noreferrer" title="WhatsApp" className="grid size-7 place-items-center rounded-md text-emerald-500 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/10">
            <WhatsAppIcon className="size-4" />
          </a>
        </span>
      ))}
    </span>
  )
}

// ---- names --------------------------------------------------------------------

/** The servant classes and their children: add, edit, delete. */
export function MassNamesPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { classes, children, loaded, error } = useMass()
  const [editClass, setEditClass] = useState<string | 'new' | null>(null)
  // the classes folded shut, remembered on this device; a class not in the list (a new one) is open
  const [collapsed, setCollapsedState] = useState<string[]>(() => {
    try {
      const v = JSON.parse(load(COLLAPSED_KEY) ?? '[]')
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const setCollapsed = (ids: string[]) => {
    setCollapsedState(ids)
    save(COLLAPSED_KEY, JSON.stringify(ids))
  }
  const isOpen = (id: string) => !collapsed.includes(id)
  const anyOpen = classes.some(c => isOpen(c.id))

  useEffect(() => {
    loadMass()
  }, [])

  async function removeClass(id: string, name: string) {
    const count = children.filter(c => c.class_id === id).length
    const ok = await confirmDialog({ title: t('deleteMassClass'), message: t('deleteMassClassConfirm').replace('{name}', name).replace('{n}', String(count)), confirmLabel: t('deleteMassClass'), danger: true })
    if (!ok) return
    const err = await deleteClass(id)
    if (err) toast(err)
  }

  if (!loaded) return <Loading />

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16">
      <MassTabs active="names" />
      <NamesTabs active="names" />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {editClass === 'new' ? (
        <ClassForm title={t('addMassClass')} initial="" onDone={() => setEditClass(null)} id={null} />
      ) : (
        <div className="flex gap-2">
          <button
            onClick={() => setEditClass('new')}
            disabled={!online}
            className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
          >
            <PlusIcon className="size-5" />
            {t('addMassClass')}
          </button>
          {classes.length > 0 && (
            <button
              onClick={() => setCollapsed(anyOpen ? classes.map(c => c.id) : [])}
              className="shrink-0 whitespace-nowrap rounded-xl border border-slate-300 px-4 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {anyOpen ? t('massCollapseAll') : t('massExpandAll')}
            </button>
          )}
        </div>
      )}

      {classes.map((c, i) =>
        editClass === c.id ? (
          <ClassForm key={c.id} title={t('editMassClass')} initial={c.name} id={c.id} onDone={() => setEditClass(null)} />
        ) : (
          <ClassCard key={c.id} num={i + 1} id={c.id} name={c.name} open={isOpen(c.id)} onToggle={() => setCollapsed(isOpen(c.id) ? [...collapsed, c.id] : collapsed.filter(x => x !== c.id))} onEdit={() => setEditClass(c.id)} onDelete={() => removeClass(c.id, c.name)} />
        ),
      )}
    </div>
  )
}

/** A group's title bar in the sheet's colour (the same fill as Excel and the picture), dark text always. */
function groupBar(g: { key: string; color?: string | null }) {
  return { style: { backgroundColor: `#${groupFill(g).hex}` }, className: 'text-slate-900' }
}

type Editing = { kind: 'service'; key: string } | { kind: 'newService'; group: string } | { kind: 'group'; key: string } | { kind: 'newGroup' } | null

/** الخدمات: add, change (name, one or two lines, group, link), delete and drag to reorder — all in one place. */
export function MassServicesPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { groups, kinds, servicesReady, loaded, error } = useMass()
  const [editing, setEditing] = useState<Editing>(null)
  // the groups folded shut, remembered on this device; a new group is open
  const [collapsed, setCollapsedState] = useState<string[]>(() => {
    try {
      const v = JSON.parse(load(SERVICES_COLLAPSED_KEY) ?? '[]')
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const setCollapsed = (keys: string[]) => {
    setCollapsedState(keys)
    save(SERVICES_COLLAPSED_KEY, JSON.stringify(keys))
  }
  const isOpen = (key: string) => !collapsed.includes(key)
  const anyOpen = groups.some(g => isOpen(g.key))
  const toggleGroup = (key: string) => setCollapsed(isOpen(key) ? [...collapsed, key] : collapsed.filter(x => x !== key))

  useEffect(() => {
    loadMass()
  }, [])

  if (!loaded) return <Loading />
  const off = !online || !servicesReady
  const done = () => setEditing(null)

  async function removeService(key: string, name: string) {
    const ok = await confirmDialog({ title: t('massDeleteService'), message: t('massDeleteServiceConfirm').replace('{name}', name), confirmLabel: t('massDeleteService'), danger: true })
    if (!ok) return
    const err = await deleteService(key)
    toast(err ?? t('massSaved'))
  }

  async function removeGroup(key: string, title: string, n: number) {
    const ok = await confirmDialog({ title: t('massDeleteGroup'), message: t('massDeleteGroupConfirm').replace('{name}', title).replace('{n}', String(n)), confirmLabel: t('massDeleteGroup'), danger: true })
    if (!ok) return
    const err = await deleteGroup(key)
    toast(err ?? t('massSaved'))
  }

  // a drop saves the new order at once (shown straight away; a failure puts the saved order back)
  const itemKeys = () => Object.fromEntries(groups.map(g => [g.key, g.items.map(i => i.key)]))
  async function reorder(groupKeys: string[], items: Record<string, string[]>) {
    const err = await saveServiceOrder(groupKeys, items)
    if (err) toast(err)
  }

  const smallBtn = 'grid size-8 shrink-0 place-items-center rounded-lg hover:bg-black/10 disabled:opacity-40'
  const grip = 'grid size-8 shrink-0 cursor-grab touch-manipulation select-none place-items-center rounded-lg [-webkit-touch-callout:none] disabled:cursor-default disabled:opacity-40'
  /** The drag handle: spreads the sortable's handle only while saving is possible. */
  const gripBtn = (handle: DragHandle, label: string, className: string) => (
    <button type="button" {...(off ? {} : handle)} disabled={off} aria-label={`${t('dragToReorder')}: ${label}`} title={t('dragToReorder')} className={`${grip} ${className}`}>
      <GripIcon className="size-4" />
    </button>
  )

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16">
      <MassTabs active="services" />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}
      {!servicesReady && !error && online && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('massServicesMissing')}</p>}

      {/* totals from the list as it is now: services, and lines to fill (a two-line service counts twice) */}
      <div className="flex gap-2">
        <p className="min-w-0 flex-1 rounded-xl bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
          {t('massTotalServices')}: <span dir="ltr">{groups.reduce((n, g) => n + g.items.length, 0)}</span> · {t('massTotalLines')}:{' '}
          <span dir="ltr">{groups.reduce((n, g) => n + g.items.reduce((m, it) => m + slotCount(it), 0), 0)}</span>
        </p>
        {groups.length > 0 && (
          <button
            onClick={() => setCollapsed(anyOpen ? groups.map(g => g.key) : [])}
            className="shrink-0 whitespace-nowrap rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {anyOpen ? t('massCollapseAll') : t('massExpandAll')}
          </button>
        )}
      </div>

      <SortableList
        items={groups.map(g => ({ id: g.key }))}
        onChange={o => reorder(o.map(x => x.id), itemKeys())}
        className="space-y-5"
        renderItem={(o, gi, handle, dragging) => {
          const g = groups.find(x => x.key === o.id)!
          const bar = groupBar(g)
          return (
            <section className={`overflow-hidden rounded-xl border bg-white dark:bg-slate-900 ${dragging ? 'border-indigo-400 shadow-lg ring-2 ring-indigo-500/30' : 'border-slate-200 dark:border-slate-800'}`}>
              {editing?.kind === 'group' && editing.key === g.key ? (
                <GroupForm groupKey={g.key} initialTitle={g.title} initialKind={g.kind ?? null} onDone={done} />
              ) : (
                <div style={bar.style} className={`${bar.className} flex items-center gap-1 p-2`}>
                  {gripBtn(handle, g.title, "text-slate-600 hover:bg-black/10")}
                  <span dir="ltr" className="w-6 shrink-0 text-center text-sm tabular-nums text-slate-700">
                    {gi + 1}
                  </span>
                  {/* the title folds / unfolds the group */}
                  <button type="button" onClick={() => toggleGroup(g.key)} aria-expanded={isOpen(g.key)} className="flex min-w-0 flex-1 items-center gap-1.5 text-start">
                    <ChevronDownIcon className={`size-4 shrink-0 text-slate-600 transition-transform ${isOpen(g.key) ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} />
                    <h3 className="min-w-0 break-words font-bold">{g.title}</h3>
                  </button>
                  {/* how many services in the group, and (when a two-line one makes it more) how many lines */}
                  <span dir="ltr" title={t('massTotalServices')} className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-xs font-bold text-slate-800 ring-1 ring-black/10">
                    {g.items.length}
                    {g.items.some(it => slotCount(it) > 1) && ` / ${g.items.reduce((m, it) => m + slotCount(it), 0)}`}
                  </span>
                  <button className={smallBtn} disabled={off} onClick={() => setEditing({ kind: 'group', key: g.key })} aria-label={`${t('edit')}: ${g.title}`}>
                    <PencilIcon className="size-4" />
                  </button>
                  <button className={smallBtn} disabled={off} onClick={() => removeGroup(g.key, g.title, g.items.length)} aria-label={`${t('massDeleteGroup')}: ${g.title}`}>
                    <TrashIcon className="size-4" />
                  </button>
                </div>
              )}

              {/* folded: only the title bar shows */}
              {isOpen(g.key) && (
              <>
              <SortableList
                items={g.items.map(i => ({ id: i.key }))}
                onChange={v => reorder(groups.map(x => x.key), { ...itemKeys(), [g.key]: v.map(x => x.id) })}
                className=""
                renderItem={(x, ii, h, drag) => {
                  const it = g.items.find(i => i.key === x.id)!
                  return editing?.kind === 'service' && editing.key === it.key ? (
                    <ServiceForm serviceKey={it.key} initial={{ name: it.label, groupKey: g.key, slots: slotCount(it), slotLabels: labelsFor(slotCount(it), it.slotLabels), link: it.link ?? '', response: it.response ?? '', long: !!it.long }} onDone={done} />
                  ) : (
                    <div className={`flex items-start gap-1 border-t p-2 ${drag ? 'border-indigo-400 bg-white shadow-lg ring-2 ring-indigo-500/30 dark:bg-slate-900' : `border-slate-100 dark:border-slate-800 ${ii % 2 ? stripe : ''}`}`}>
                      {gripBtn(h, it.label, "mt-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800")}
                      <span className="pt-1.5">
                        <Num n={ii + 1} />
                      </span>
                      {/* plain text that wraps — no field here, so a long name never scrolls on its own */}
                      <div className="min-w-0 flex-1 py-1.5">
                        <p className="whitespace-pre-line break-words font-semibold">
                          {it.label}
                          {it.long && <LongTag />}
                        </p>
                        {slotCount(it) > 1 && <p className="break-words text-sm text-slate-500">{slotsOf(it).map(n => slotText(it, n)).join(' · ')}</p>}
                        {kindOf(g, kinds).hasResponse && <ServiceExtras name={it.label} link={it.link} response={it.response} />}
                      </div>
                      <button className={iconBtn} disabled={off} onClick={() => setEditing({ kind: 'service', key: it.key })} aria-label={`${t('edit')}: ${it.label}`}>
                        <PencilIcon className="size-4 text-slate-500" />
                      </button>
                      <button className={iconBtn} disabled={off} onClick={() => removeService(it.key, it.label)} aria-label={`${t('massDeleteService')}: ${it.label}`}>
                        <TrashIcon className="size-4 text-red-500" />
                      </button>
                    </div>
                  )
                }}
              />

              {editing?.kind === 'newService' && editing.group === g.key ? (
                <ServiceForm serviceKey={null} initial={{ name: '', groupKey: g.key, slots: 1, slotLabels: [], link: '', response: '', long: false }} onDone={done} />
              ) : (
                <button
                  onClick={() => setEditing({ kind: 'newService', group: g.key })}
                  disabled={off}
                  className="flex w-full items-center justify-center gap-1.5 border-t border-dashed border-slate-200 p-2 text-sm font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 dark:border-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
                >
                  <PlusIcon className="size-4" />
                  {t('massAddService')}
                </button>
              )}
              </>
              )}
            </section>
          )
        }}
      />

      {editing?.kind === 'newGroup' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <GroupForm groupKey={null} initialTitle="" initialKind={null} onDone={done} />
        </section>
      ) : (
        <button
          onClick={() => setEditing({ kind: 'newGroup' })}
          disabled={off}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-3 font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <PlusIcon className="size-5" />
          {t('massAddGroup')}
        </button>
      )}
    </div>
  )
}

/** A service's response words (as written, line breaks kept) and its link: open it, or send both (the share sheet on a phone, else copied). */
function ServiceExtras({ name, link, response }: { name: string; link?: string | null; response?: string | null }) {
  const { t } = useI18n()
  if (!link && !response) return null
  async function send() {
    const text = [name, response].filter(Boolean).join('\n')
    try {
      if (navigator.share) return await navigator.share(link ? { title: name, text, url: link } : { title: name, text })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
    try {
      await navigator.clipboard.writeText([text, link].filter(Boolean).join('\n'))
      toast(t('massCopied'))
    } catch {
      toast(t('massCopyFailed'))
    }
  }
  const chip = 'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold'
  return (
    <>
      {response && <p className="mt-1.5 whitespace-pre-line break-words rounded-lg bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">{response}</p>}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className={`${chip} bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20`}>
            <LinkIcon className="size-3.5" />
            {t('massOpenLink')}
          </a>
        )}
        <button type="button" onClick={send} className={`${chip} bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20`}>
          <ShareIcon className="size-3.5" />
          {t('massSend')}
        </button>
      </div>
    </>
  )
}

/** A text box that grows with what is typed (Enter starts a new line), so a long text shows whole. */
function AutoTextarea({ value, onChange, minRows = 1, className = '', ...rest }: { value: string; onChange: (v: string) => void; minRows?: number; className?: string; required?: boolean; disabled?: boolean; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  return <textarea ref={ref} rows={minRows} value={value} onChange={e => onChange(e.target.value)} className={`${className} resize-none overflow-hidden leading-relaxed`} {...rest} />
}

/** Add or change a service: its name, its group, one line or two (with a name for each line), its link. */
function ServiceForm({ serviceKey, initial, onDone }: { serviceKey: string | null; initial: ServiceInput; onDone: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { groups, kinds, linksReady, responsesReady, longReady } = useMass()
  const [d, setD] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // fewer lines keeps the names of the first ones; more adds empty ones at the end
  const setCount = (n: number) => setD({ ...d, slots: Math.min(MAX_SLOTS, Math.max(1, n)), slotLabels: labelsFor(Math.max(1, n), d.slotLabels) })
  // the group's kind decides the fields: a response (المرد بالقبطى + link) or a thing to hold; more than one or not
  const kind = kindOf(groups.find(g => g.key === d.groupKey), kinds)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    // «مرد طويل» belongs to المردات only: moved to another kind, it is dropped
    const data = { ...d, long: kind.key === 'responses' && d.long }
    const err = serviceKey ? await updateService(serviceKey, data) : await addService(data)
    setBusy(false)
    if (err) return setError(err)
    toast(t('massSaved'))
    onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t(kind.hasResponse ? 'massServiceName' : 'massThingName')}</span>
        <AutoTextarea required className={input} minRows={2} value={d.name} onChange={v => setD({ ...d, name: v })} disabled={busy} autoFocus />
      </label>
      {/* a response only (not a thing to hold): its words in Coptic, and its link */}
      {kind.hasResponse && (
      <>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('massResponse')}</span>
        <AutoTextarea className={input} minRows={2} value={d.response} onChange={v => setD({ ...d, response: v })} disabled={busy || !responsesReady} />
        {!responsesReady && <span className="text-xs text-amber-700 dark:text-amber-300">{t('massResponseMissing')}</span>}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <LinkIcon className="size-4 text-slate-500" />
          {t('massLink')}
        </span>
        <input type="text" inputMode="url" dir="ltr" autoComplete="off" className={input} value={d.link} placeholder={t('phMassLink')} onChange={e => setD({ ...d, link: e.target.value })} disabled={busy || !linksReady} />
        {!linksReady && <span className="text-xs text-amber-700 dark:text-amber-300">{t('massLinkMissing')}</span>}
      </label>
      {/* «مرد طويل» (المردات only): shown in القداسات with a red dashed border */}
      {kind.key === 'responses' && (
      <label className="flex flex-col gap-1">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-red-600" checked={d.long} onChange={e => setD({ ...d, long: e.target.checked })} disabled={busy || !longReady} />
          {t('massLongResponse')}
        </span>
        {!longReady && <span className="text-xs text-amber-700 dark:text-amber-300">{t('massLongMissing')}</span>}
      </label>
      )}
      </>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('massServiceGroup')}</span>
        <select className={input} value={d.groupKey} onChange={e => setD({ ...d, groupKey: e.target.value })} disabled={busy}>
          {groups.map((g, i) => (
            <option key={g.key} value={g.key}>
              {i + 1}. {g.title}
            </option>
          ))}
        </select>
      </label>
      {/* «more than one» (where the kind allows it, or a service that already has more): ticked opens how many (from 2, − / +) and a name for each */}
      {(kind.hasMany || d.slots > 1) && (
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-4" checked={d.slots > 1} onChange={e => setCount(e.target.checked ? 2 : 1)} disabled={busy} />
          {t('massManyLines')}
        </label>
        {d.slots > 1 && (
          <div className="flex items-center gap-2 ps-6">
            <span className="min-w-0 flex-1 text-sm font-semibold">{t('massLines')}</span>
            <button type="button" onClick={() => setCount(d.slots - 1)} disabled={busy || d.slots <= 2} aria-label={t('massLessLines')} className={`${iconBtn} border border-slate-300 dark:border-slate-700`}>
              <span className="text-lg font-bold leading-none">−</span>
            </button>
            <span dir="ltr" className="w-8 text-center text-lg font-bold tabular-nums">
              {d.slots}
            </span>
            <button type="button" onClick={() => setCount(d.slots + 1)} disabled={busy || d.slots >= MAX_SLOTS} aria-label={t('massMoreLines')} className={`${iconBtn} border border-slate-300 dark:border-slate-700`}>
              <PlusIcon className="size-4" />
            </button>
          </div>
        )}
        {d.slots > 1 &&
          labelsFor(d.slots, d.slotLabels).map((label, i) => (
            <div key={i} className="flex items-center gap-1 ps-2">
              <span dir="ltr" className="w-7 shrink-0 text-center text-sm text-slate-400">
                ({i + 1})
              </span>
              <input
                className={input}
                value={label}
                aria-label={t('massSlotLabel').replace('{n}', String(i + 1))}
                placeholder={t('massSlotLabel').replace('{n}', String(i + 1))}
                disabled={busy}
                onChange={e => {
                  const labels = labelsFor(d.slots, d.slotLabels)
                  labels[i] = e.target.value
                  setD({ ...d, slotLabels: labels })
                }}
              />
            </div>
          ))}
      </div>
      )}
      {error && <p className={errorBox}>{error}</p>}
      <div className="flex gap-2">
        <button disabled={!online || busy || !d.name.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {t('save')}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}

/** Add or change a group: its kind (هنمسك ايه، مردات، …) and its name — the title is «النوع: الاسم»; the kind sets the colour and the fields of its services. */
function GroupForm({ groupKey, initialTitle, initialKind, onDone }: { groupKey: string | null; initialTitle: string; initialKind: string | null; onDone: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { kinds } = useMass()
  const [kind, setKind] = useState<string | null>(initialKind ?? kinds.find(k => k.key === 'responses')?.key ?? kinds[0]?.key ?? null)
  // only what comes after «النوع:» is typed; the kind's title is put before it
  const [rest, setRest] = useState(() => titleRest(initialTitle, kinds))
  const picked = kinds.find(k => k.key === kind)
  const title = picked ? groupTitle(picked.title, rest) : rest.trim()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = groupKey ? await updateGroup(groupKey, title, kind) : await addGroup(title, kind)
    setBusy(false)
    if (err) return setError(err)
    toast(t('massSaved'))
    onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3 bg-slate-50 p-3 dark:bg-slate-800/40">
      {/* the kind first, each in its own colour: the group takes that colour, and its title starts with it */}
      <div className="space-y-1.5">
        <span className="text-sm font-semibold">{t('massGroupKind')}</span>
        <div className="flex flex-wrap gap-2">
          {kinds.map(k => (
            <button
              key={k.key}
              type="button"
              onClick={() => setKind(k.key)}
              aria-pressed={kind === k.key}
              disabled={busy}
              style={{ backgroundColor: `#${k.color}` }}
              className={`rounded-full px-3.5 py-1.5 text-sm font-bold text-slate-900 ring-1 ring-black/20 ${kind === k.key ? 'outline outline-2 outline-offset-2 outline-indigo-600 dark:outline-indigo-300' : 'opacity-80'}`}
            >
              {kind === k.key && '✓ '}
              {k.title}
            </button>
          ))}
        </div>
      </div>
      {/* the name: «النوع:» stands before it, only the rest is typed */}
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('massGroupTitle')}</span>
        <div className="flex items-stretch overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900">
          {picked && (
            <span style={{ backgroundColor: `#${picked.color}` }} className="flex shrink-0 items-center whitespace-nowrap px-3 font-bold text-slate-900">
              {picked.title}:
            </span>
          )}
          <input className="min-w-0 flex-1 bg-transparent px-3 py-2 outline-none" value={rest} onChange={e => setRest(e.target.value)} disabled={busy} autoFocus />
        </div>
      </label>
      {error && <p className={errorBox}>{error}</p>}
      <div className="flex gap-2">
        <button disabled={!online || busy || !title.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {t('save')}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}

/** الخدام: only the classes, as a plain list. */
export function MassServantsPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { classes, children, loaded, error } = useMass()
  const [edit, setEdit] = useState<string | 'new' | null>(null)
  const [picking, setPicking] = useState<string | null>(null) // the class whose colour is being picked

  useEffect(() => {
    loadMass()
  }, [])

  async function remove(id: string, name: string) {
    const count = children.filter(c => c.class_id === id).length
    const ok = await confirmDialog({ title: t('deleteMassClass'), message: t('deleteMassClassConfirm').replace('{name}', name).replace('{n}', String(count)), confirmLabel: t('deleteMassClass'), danger: true })
    if (!ok) return
    const err = await deleteClass(id)
    if (err) toast(err)
  }

  if (!loaded) return <Loading />

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16">
      <MassTabs active="names" />
      <NamesTabs active="servants" />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {edit === 'new' ? (
        <ClassForm title={t('addMassClass')} initial="" onDone={() => setEdit(null)} id={null} />
      ) : (
        <button
          onClick={() => setEdit('new')}
          disabled={!online}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          <PlusIcon className="size-5" />
          {t('addMassClass')}
        </button>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {classes.map((c, i) =>
          edit === c.id ? (
            <ClassForm key={c.id} title={t('editMassClass')} initial={c.name} id={c.id} onDone={() => setEdit(null)} />
          ) : (
            <Fragment key={c.id}>
            <div className="flex items-center gap-1 border-t border-slate-100 ps-1 pe-1 first:border-t-0 dark:border-slate-800">
              <Num n={i + 1} />
              <div className="min-w-0 flex-1 py-2">
                <div className="flex items-center gap-2 font-semibold">
                  <ClassDot id={c.id} onClick={() => setPicking(p => (p === c.id ? null : c.id))} />
                  <span className="min-w-0">
                    {c.name} <span dir="ltr">({children.filter(x => x.class_id === c.id).length})</span>
                  </span>
                </div>
              </div>
              <button onClick={() => setEdit(c.id)} disabled={!online} title={t('editMassClass')} aria-label={t('editMassClass')} className={`${iconBtn} text-slate-500`}>
                <PencilIcon />
              </button>
              <button onClick={() => remove(c.id, c.name)} disabled={!online} title={t('deleteMassClass')} aria-label={t('deleteMassClass')} className={`${iconBtn} text-red-500`}>
                <TrashIcon />
              </button>
            </div>
            {picking === c.id && <ColorRow id={c.id} onDone={() => setPicking(null)} />}
            </Fragment>
          ),
        )}
      </section>
    </div>
  )
}

/** الأولاد: every child in one list, with their class; search by name; add / edit with a class picker. */
export function MassChildrenPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { classes, children, loaded, error } = useMass()
  const [edit, setEdit] = useState<string | 'new' | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    loadMass()
  }, [])

  async function remove(id: string, name: string) {
    const ok = await confirmDialog({ title: t('deleteMassChild'), message: t('deleteMassChildConfirm').replace('{name}', name), confirmLabel: t('deleteMassChild'), danger: true })
    if (!ok) return
    const err = await deleteChild(id)
    if (err) toast(err)
  }

  if (!loaded) return <Loading />

  const className = (id: string) => classes.find(c => c.id === id)?.name ?? ''
  const query = q.trim()
  const shown = children.filter(c => !query || c.name.includes(query))

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-16">
      <MassTabs active="names" />
      <NamesTabs active="children" />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {edit === 'new' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <ChildForm classId="" child={null} classes={classes} onDone={() => setEdit(null)} />
        </section>
      ) : (
        <button
          onClick={() => setEdit('new')}
          disabled={!online}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          <PlusIcon className="size-5" />
          {t('addMassChild')}
        </button>
      )}

      <input className={input} value={q} onChange={e => setQ(e.target.value)} placeholder={t('searchName')} aria-label={t('searchName')} />

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {shown.length === 0 && <p className="p-4 text-center text-sm text-slate-500">{t('noMassChildren')}</p>}
        {shown.map((c, i) =>
          edit === c.id ? (
            <ChildForm key={c.id} classId={c.class_id} child={c} classes={classes} onDone={() => setEdit(null)} />
          ) : (
            <div key={c.id} className="flex items-center gap-1 border-t border-slate-100 ps-1 pe-1 first:border-t-0 dark:border-slate-800">
              <Num n={i + 1} />
              <div className="min-w-0 flex-1 py-2">
                <div className="font-semibold">{c.name}</div>
                <div className="text-sm text-indigo-700 dark:text-indigo-300">{className(c.class_id)}</div>
                {(c.phone || c.note) && (
                  <div className="flex flex-wrap gap-x-3 text-sm text-slate-500">
                    {c.phone && <PhoneLinks phone={c.phone} />}
                    {c.note && <span>{c.note}</span>}
                  </div>
                )}
              </div>
              <button onClick={() => setEdit(c.id)} disabled={!online} title={t('edit')} aria-label={t('edit')} className={`${iconBtn} text-slate-500`}>
                <PencilIcon />
              </button>
              <button onClick={() => remove(c.id, c.name)} disabled={!online} title={t('deleteMassChild')} aria-label={t('deleteMassChild')} className={`${iconBtn} text-red-500`}>
                <TrashIcon />
              </button>
            </div>
          ),
        )}
      </section>
    </div>
  )
}

function ClassForm({ id, title, initial, onDone }: { id: string | null; title: string; initial: string; onDone: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = await saveClass(id, name)
    setBusy(false)
    if (err) return setError(err.includes('duplicate') ? t('massClassDuplicate') : err)
    onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="font-bold">{title}</h2>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('massClassName')}</span>
        <input required className={input} placeholder={t('phMassClass')} value={name} onChange={e => setName(e.target.value)} disabled={busy} autoFocus />
      </label>
      {error && <p className={errorBox}>{error}</p>}
      <div className="flex gap-2">
        <button disabled={!online || busy || !name.trim() || name.trim() === initial} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {t('save')}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}

function ClassCard({ num, id, name, open, onToggle, onEdit, onDelete }: { num: number; id: string; name: string; open: boolean; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { children } = useMass()
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [picking, setPicking] = useState(false)
  const mine = children.filter(c => c.class_id === id)

  async function remove(childId: string, childName: string) {
    const ok = await confirmDialog({ title: t('deleteMassChild'), message: t('deleteMassChildConfirm').replace('{name}', childName), confirmLabel: t('deleteMassChild'), danger: true })
    if (!ok) return
    const err = await deleteChild(childId)
    if (err) toast(err)
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* a tap on the header (not on its buttons) folds the class shut or open */}
      <div
        onClick={e => !(e.target as HTMLElement).closest('button') && onToggle()}
        className="flex cursor-pointer items-center gap-1 bg-indigo-50 ps-1 pe-1 dark:bg-indigo-500/10"
      >
        <button type="button" onClick={onToggle} aria-expanded={open} title={t(open ? 'massCollapse' : 'massExpand')} aria-label={t(open ? 'massCollapse' : 'massExpand')} className={`${iconBtn} size-8 text-slate-500`}>
          <ChevronDownIcon className={`size-4 transition-transform ${open ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} />
        </button>
        <Num n={num} />
        <h3 className="flex min-w-0 flex-1 items-center gap-2 py-2 font-bold text-indigo-700 dark:text-indigo-300">
          <ClassDot id={id} onClick={() => setPicking(p => !p)} />
          {/* the number of children, which is what stays visible when it is folded */}
          <span className="min-w-0">
            {name} <span dir="ltr">({mine.length})</span>
          </span>
        </h3>
        <button onClick={onEdit} disabled={!online} title={t('editMassClass')} aria-label={t('editMassClass')} className={`${iconBtn} text-slate-500`}>
          <PencilIcon />
        </button>
        <button onClick={onDelete} disabled={!online} title={t('deleteMassClass')} aria-label={t('deleteMassClass')} className={`${iconBtn} text-red-500`}>
          <TrashIcon />
        </button>
      </div>
      {picking && <ColorRow id={id} onDone={() => setPicking(false)} />}

      {open && mine.map((c, i) =>
        editing === c.id ? (
          <ChildForm key={c.id} classId={id} child={c} onDone={() => setEditing(null)} />
        ) : (
          <div key={c.id} className="flex items-center gap-1 border-t border-slate-100 ps-1 pe-1 dark:border-slate-800">
            <Num n={i + 1} />
            <div className="min-w-0 flex-1 py-2">
              <div className="font-semibold">{c.name}</div>
              {(c.phone || c.note) && (
                <div className="flex flex-wrap gap-x-3 text-sm text-slate-500">
                  {c.phone && <PhoneLinks phone={c.phone} />}
                  {c.note && <span>{c.note}</span>}
                </div>
              )}
            </div>
            <button onClick={() => setEditing(c.id)} disabled={!online} title={t('edit')} aria-label={t('edit')} className={`${iconBtn} text-slate-500`}>
              <PencilIcon />
            </button>
            <button onClick={() => remove(c.id, c.name)} disabled={!online} title={t('deleteMassChild')} aria-label={t('deleteMassChild')} className={`${iconBtn} text-red-500`}>
              <TrashIcon />
            </button>
          </div>
        ),
      )}

      {!open ? null : editing === 'new' ? (
        <ChildForm classId={id} child={null} onDone={() => setEditing(null)} />
      ) : (
        <button onClick={() => setEditing('new')} disabled={!online} className="flex w-full items-center justify-center gap-2 border-t border-slate-100 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-500/10">
          <PlusIcon className="size-4" />
          {t('addMassChild')}
        </button>
      )}
    </section>
  )
}

/** `classes`: given → the form lets you pick the class (the flat children list); otherwise the child stays in `classId`. */
function ChildForm({ classId: initialClass, child, classes, onDone }: { classId: string; child: { id: string; name: string; phone: string | null; note: string | null } | null; classes?: MassClass[]; onDone: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [classId, setClassId] = useState(initialClass)
  const [d, setD] = useState({ name: child?.name ?? '', phone: child?.phone ?? '', note: child?.note ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = !child || classId !== initialClass || d.name !== child.name || d.phone !== (child.phone ?? '') || d.note !== (child.note ?? '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = await saveChild(child?.id ?? null, classId, { name: d.name, phone: d.phone, note: d.note })
    setBusy(false)
    if (err) return setError(err)
    onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-slate-100 p-3 dark:border-slate-800">
      {classes && (
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('massServant')}</span>
          <select required className={input} value={classId} onChange={e => setClassId(e.target.value)} disabled={busy}>
            <option value="" disabled hidden>{t('pickServant')}</option>
            {classes.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('name')}</span>
          <input required className={input} value={d.name} onChange={e => setD({ ...d, name: e.target.value })} disabled={busy} autoFocus />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('massPhone')}</span>
          {/* text, not type=tel / number: keeps the leading 0 and allows two numbers */}
          <input dir="ltr" inputMode="tel" className={input} value={d.phone} onChange={e => setD({ ...d, phone: e.target.value })} disabled={busy} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('notes')}</span>
          <input className={input} value={d.note} onChange={e => setD({ ...d, note: e.target.value })} disabled={busy} />
        </label>
      </div>
      {error && <p className={errorBox}>{error}</p>}
      <div className="flex gap-2">
        <button disabled={!online || busy || !d.name.trim() || !classId || !changed} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {t('save')}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}
