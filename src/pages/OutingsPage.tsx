import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { go } from '../lib/router'
import { useStore } from '../lib/store'
import {
  createDay,
  createPeriod,
  deleteDay,
  detectExpenses,
  highlightRanges,
  loadOutings,
  normalizeAr,
  tagsOf,
  updateDay,
  useOutings,
  type Expense,
  type OutingDay,
  type OutingPeriod,
  type OutingTag,
} from '../lib/outings'
import { openPicker } from '../lib/picker'
import { Loading } from '../components/Loading'
import { Pagination, usePageSize } from '../components/Pagination'
import { confirmDialog } from '../components/ConfirmDialog'
import { toast } from '../components/Toast'
import { TabBar } from './MassPage'
import { ArrowBackIcon, ChevronDownIcon, CloudOffIcon, FilterIcon, MapPinIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../components/Icons'

export const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800'
export const errorBox = 'rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300'
export const primary = 'flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50'
export const secondary = 'rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
export const card = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900'
const iconBtn = 'grid size-9 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800'
const PAGE_SIZES = [10, 20, 50, 100] as const

// ---- shared: tabs, offline note, dates ---------------------------------------------------------

/** The tabs of الخروجات; the admin-only ones are hidden from members. */
export function OutingsTabs({ active, admin }: { active: 'list' | 'stats' | 'tags' | 'periods'; admin: boolean }) {
  const { t } = useI18n()
  const tabs = [
    { on: active === 'list', label: t('outTabList'), path: '/outings' as const },
    { on: active === 'stats', label: t('outTabStats'), path: '/outings-stats' as const },
    ...(admin
      ? [
          { on: active === 'tags', label: t('outTabPeople'), path: '/outings-tags' as const },
        ]
      : []),
  ]
  return <TabBar cols={admin ? 3 : 2} tabs={tabs} />
}

export function OfflineNote() {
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

/** A YYYY-MM-DD date in the app language (Western digits), read as UTC so the time zone never shifts it. */
export function useDateFormat() {
  const { lang } = useI18n()
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  return {
    locale,
    date: (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', ...opts }),
    full: (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    monthName: (m: number) => new Date(Date.UTC(2023, m - 1, 1)).toLocaleDateString(locale, { timeZone: 'UTC', month: 'long' }),
    month: (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' }),
    weekday: (wd: number) => new Date(Date.UTC(2023, 0, 1 + wd)).toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'long' }),
    num: (n: number) => n.toLocaleString(locale),
  }
}

export const totalOf = (d: Pick<OutingDay, 'expenses'>) => d.expenses.reduce((s, e) => s + e.amount, 0)
export const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** Text with the search matches in <mark>. */
function Hl({ text, q }: { text: string; q: string }) {
  const ranges = highlightRanges(text, q)
  if (ranges.length === 0) return <>{text}</>
  const parts: React.ReactNode[] = []
  let at = 0
  ranges.forEach(([a, b], i) => {
    if (a > at) parts.push(text.slice(at, a))
    parts.push(
      <mark key={i} className="rounded bg-yellow-200 px-0.5 text-inherit dark:bg-yellow-500/40">
        {text.slice(a, b)}
      </mark>,
    )
    at = b
  })
  if (at < text.length) parts.push(text.slice(at))
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>
}

// ---- list -------------------------------------------------------------------------------------

type Sort = 'newest' | 'oldest' | 'lines' | 'expenses'
type Filters = { q: string; period: string; month: string; year: string; weekday: string; from: string; to: string; person: string; place: string; exp: boolean; sort: Sort; page: number }
const NO_FILTERS: Filters = { q: '', period: '', month: '', year: '', weekday: '', from: '', to: '', person: '', place: '', exp: false, sort: 'newest', page: 1 }
// kept while the app is open, so coming back from a day opens the list as it was
let kept: Filters = NO_FILTERS
let keptOpen = false

/** الخروجات: the days, newest first, with search and filters. */
export function OutingsPage({ admin }: { admin: boolean }) {
  const { t } = useI18n()
  const { online } = useStore()
  const fmt = useDateFormat()
  const { periods, days, tags, loaded, error } = useOutings()
  const [f, setF] = useState<Filters>({ ...NO_FILTERS, ...kept })
  const [open, setOpenState] = useState(keptOpen)
  const setOpen = (v: boolean) => {
    keptOpen = v
    setOpenState(v)
  }
  const [size, setSize] = usePageSize('outings', PAGE_SIZES)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    loadOutings()
  }, [])

  function update(patch: Partial<Filters>) {
    const next = { ...f, page: 1, ...patch }
    kept = next
    setF(next)
  }

  const dayTags = useMemo(() => new Map(days.map(d => [d.id, tagsOf(d, tags)])), [days, tags])
  const hay = useMemo(() => new Map(days.map(d => [d.id, normalizeAr(`${d.label} ${d.lines.join(' ')}`)])), [days])
  const months = useMemo(() => [...new Set(days.map(d => Number(d.day.slice(5, 7))))].sort((a, b) => a - b), [days])
  const years = useMemo(() => [...new Set(days.map(d => d.day.slice(0, 4)))].sort().reverse(), [days])

  const shown = useMemo(() => {
    const nq = normalizeAr(f.q)
    const out = days.filter(d => {
      if (nq && !hay.get(d.id)!.includes(nq)) return false
      if (f.period && (f.period === '-' ? d.period_id : d.period_id !== f.period)) return false
      if (f.month && Number(d.day.slice(5, 7)) !== Number(f.month)) return false
      if (f.year && d.day.slice(0, 4) !== f.year) return false
      if (f.weekday && weekdayOf(d.day) !== Number(f.weekday) - 1) return false
      if (f.from && d.day < f.from) return false
      if (f.to && d.day > f.to) return false
      const mine = dayTags.get(d.id)!
      if (f.person && !mine.some(x => x.id === f.person)) return false
      if (f.place && !mine.some(x => x.id === f.place)) return false
      if (f.exp && d.expenses.length === 0) return false
      return true
    })
    const newest = (a: OutingDay, b: OutingDay) => b.day.localeCompare(a.day)
    return out.sort((a, b) =>
      f.sort === 'oldest' ? -newest(a, b) : f.sort === 'lines' ? b.lines.length - a.lines.length || newest(a, b) : f.sort === 'expenses' ? totalOf(b) - totalOf(a) || newest(a, b) : newest(a, b),
    )
  }, [days, hay, dayTags, f])

  const pages = Math.max(1, Math.ceil(shown.length / size))
  const page = Math.min(f.page, pages)
  const rows = shown.slice((page - 1) * size, page * size)
  const filtered = JSON.stringify({ ...f, sort: 'newest', page: 1 }) !== JSON.stringify(NO_FILTERS) || f.sort !== 'newest'

  const activeCount = [f.period, f.month, f.year, f.weekday, f.from, f.to, f.person, f.place].filter(Boolean).length + (f.exp ? 1 : 0)

  const today = new Date()
  const md = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const sameDay = days.filter(d => d.day.slice(5) === md).sort((a, b) => b.day.localeCompare(a.day))

  if (!loaded) return <Loading />

  const people = tags.filter(x => x.kind === 'person')
  const places = tags.filter(x => x.kind === 'place')
  const sel = 'w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="list" admin={admin} />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}

      {sameDay.length > 0 && (
        <section className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-500/30 dark:bg-indigo-500/10">
          <h2 className="font-bold text-indigo-800 dark:text-indigo-200">{t('outOnThisDay')}</h2>
          <ul className="space-y-1.5">
            {sameDay.map(d => (
              <li key={d.id}>
                <button onClick={() => go(`/outing/${d.id}`)} className="flex w-full items-baseline gap-2 text-start text-sm hover:underline">
                  <span className="shrink-0 font-semibold">{fmt.full(d.day)}</span>
                  <span dir="auto" className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                    {d.label || d.lines[0]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {admin &&
        (adding ? (
          <DayForm onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
        ) : (
          <button
            onClick={() => setAdding(true)}
            disabled={!online}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
          >
            <PlusIcon className="size-5" />
            {t('newOuting')}
          </button>
        ))}

      {days.length > 0 && (
        <div className={`${card} space-y-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
              <input dir="auto" type="search" value={f.q} onChange={e => update({ q: e.target.value })} placeholder={t('outSearch')} className={input} />
            </div>
            <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:contents">
            <span className="min-w-0 truncate text-sm text-slate-500">{t('outResults').replace('{n}', String(shown.length))}</span>
            <select
              value={size}
              onChange={e => (setSize(Number(e.target.value)), update({}))}
              aria-label={t('rowsPerPage')}
              className="ms-auto shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-semibold outline-none focus:border-indigo-500 sm:ms-0 dark:border-slate-700 dark:bg-slate-800"
            >
              {PAGE_SIZES.map(n => (
                <option key={n} value={n}>
                  {n} / {t('outPerPage')}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className={`relative flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold ${open ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300' : 'border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}
            >
              <FilterIcon className="size-4" />
              {t('outFilter')}
              {activeCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-indigo-600 px-1 text-xs text-white">{activeCount}</span>}
            </button>
            </div>
          </div>
          {open && (
            <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <select value={f.month} onChange={e => update({ month: e.target.value })} className={sel} aria-label={t('outMonth')}>
              <option value="">{t('outMonth')}: {t('all')}</option>
              {months.map(m => (
                <option key={m} value={m}>
                  {fmt.monthName(m)}
                </option>
              ))}
            </select>
            <select value={f.year} onChange={e => update({ year: e.target.value })} className={sel} aria-label={t('outYear')}>
              <option value="">{t('outYear')}: {t('all')}</option>
              {years.map(y => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select value={f.weekday} onChange={e => update({ weekday: e.target.value })} className={sel} aria-label={t('outWeekday')}>
              <option value="">{t('outWeekday')}: {t('all')}</option>
              {[0, 1, 2, 3, 4, 5, 6].map(wd => (
                <option key={wd} value={wd + 1}>
                  {fmt.weekday(wd)}
                </option>
              ))}
            </select>
            {people.length > 0 && (
              <select value={f.person} onChange={e => update({ person: e.target.value })} className={sel} aria-label={t('outPerson')}>
                <option value="">{t('outPerson')}: {t('all')}</option>
                {people.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
            {places.length > 0 && (
              <select value={f.place} onChange={e => update({ place: e.target.value })} className={sel} aria-label={t('outPlace')}>
                <option value="">{t('outPlace')}: {t('all')}</option>
                {places.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
            <label className="flex min-w-0 items-center gap-2 text-sm text-slate-500">
              <span className="shrink-0">{t('outFrom')}</span>
              <input type="date" dir="ltr" value={f.from} onChange={e => update({ from: e.target.value })} onClick={openPicker} className={`${sel} min-w-0`} />
            </label>
            <label className="flex min-w-0 items-center gap-2 text-sm text-slate-500">
              <span className="shrink-0">{t('outTo')}</span>
              <input type="date" dir="ltr" value={f.to} onChange={e => update({ to: e.target.value })} onClick={openPicker} className={`${sel} min-w-0`} />
            </label>
          </div>
          <label className="flex min-w-0 items-center gap-2 text-sm text-slate-500">
            <span className="shrink-0">{t('outSortBy')}</span>
            <select value={f.sort} onChange={e => update({ sort: e.target.value as Sort })} className={sel} aria-label={t('outSort')}>
              <option value="newest">{t('outSortNewest')}</option>
              <option value="oldest">{t('outSortOldest')}</option>
              <option value="lines">{t('outSortLines')}</option>
              <option value="expenses">{t('outSortExpenses')}</option>
            </select>
          </label>
            </div>
          )}
          {open && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.exp} onChange={e => update({ exp: e.target.checked })} className="size-4 accent-indigo-600" />
              {t('outHasExpenses')}
            </label>
          )}
          {filtered && (
            <button onClick={() => update({ ...NO_FILTERS })} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-300">
              {t('outClearFilters')}
            </button>
          )}
        </div>
      )}

      {days.length === 0 && !adding && (
        <div className="flex flex-col items-center gap-2 py-10 text-center text-slate-500">
          <MapPinIcon className="size-10 text-slate-300 dark:text-slate-600" />
          <p className="font-semibold">{t('noOutings')}</p>
        </div>
      )}
      {days.length > 0 && shown.length === 0 && <p className="py-6 text-center font-semibold text-slate-500">{t('noOutingsMatch')}</p>}

      {rows.map(d => (
        <DayCard
          key={d.id}
          day={d}
          period={periods.find(p => p.id === d.period_id)}
          tags={dayTags.get(d.id) ?? []}
          q={f.q}
          admin={admin}
          onTag={x => update(x.kind === 'person' ? { person: x.id } : { place: x.id })}
        />
      ))}

      {shown.length > 0 && <Pagination page={page} size={size} total={shown.length} onPage={p => update({ page: p })} onSize={n => (setSize(n), update({}))} sizes={PAGE_SIZES} hideSize />}
    </div>
  )
}

// ---- one day card -----------------------------------------------------------------------------

function DayCard({
  day,
  period,
  tags,
  q = '',
  admin,
  full = false,
  onTag,
  onDeleted,
}: {
  day: OutingDay
  period?: OutingPeriod
  tags: OutingTag[]
  q?: string
  admin: boolean
  /** The day view: all lines, the expenses itemised. */
  full?: boolean
  onTag?: (tag: OutingTag) => void
  onDeleted?: () => void
}) {
  const { t } = useI18n()
  const { online } = useStore()
  const fmt = useDateFormat()
  const [editing, setEditing] = useState(false)

  if (editing) return <DayForm initial={day} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />

  async function remove() {
    const ok = await confirmDialog({ title: t('deleteOuting'), message: t('deleteOutingConfirm').replace('{name}', fmt.full(day.day)), confirmLabel: t('deleteOuting'), danger: true })
    if (!ok) return
    const err = await deleteDay(day.id)
    if (err) toast(err)
    else onDeleted?.()
  }

  const lines = day.lines
  const total = totalOf(day)

  return (
    <article className={`${card} space-y-3`}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1 space-y-1.5">
          {full ? (
            <h2 className="font-bold">{fmt.full(day.day)}</h2>
          ) : (
            <button onClick={() => go(`/outing/${day.id}`)} title={t('outOpenDay')} className="text-start font-bold hover:underline">
              {fmt.full(day.day)}
            </button>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            {day.label && (
              <span dir="auto" className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                <Hl text={day.label} q={q} />
              </span>
            )}
          </div>
        </div>
        {admin && (
          <>
            <button onClick={() => setEditing(true)} disabled={!online} title={t('edit')} aria-label={t('edit')} className={`${iconBtn} text-slate-500`}>
              <PencilIcon />
            </button>
            <button onClick={remove} disabled={!online} title={t('deleteOuting')} aria-label={t('deleteOuting')} className={`${iconBtn} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10`}>
              <TrashIcon />
            </button>
          </>
        )}
      </div>

      {lines.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 leading-relaxed marker:text-slate-400">
          {lines.map((l, i) => (
            // the bullet stays on the page's side; an English line only reads left-to-right inside it
            <li key={i} className="break-words">
              <bdi>
                <Hl text={l} q={q} />
              </bdi>
            </li>
          ))}
        </ul>
      )}

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map(x => (
            <button
              key={x.id}
              onClick={() => onTag?.(x)}
              disabled={!onTag}
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${x.kind === 'person' ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'}`}
            >
              {x.name}
            </button>
          ))}
        </div>
      )}

      {full && day.expenses.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
          {day.expenses.map((e, i) => (
            <li key={i} className="flex items-baseline gap-3 px-3 py-1.5">
              <span className="shrink-0 font-semibold tabular-nums">{fmt.num(e.amount)}</span>
              <span dir="auto" className="min-w-0 flex-1 break-words text-slate-600 dark:text-slate-300">
                {e.note}
              </span>
            </li>
          ))}
        </ul>
      )}
      {total > 0 && (
        <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          {t('outTotal')}: {fmt.num(total)} {t('outEgp')}
        </p>
      )}
    </article>
  )
}

// ---- one day ----------------------------------------------------------------------------------

/** #/outing/<id>: one day, with the buttons to the day before and after. */
export function OutingDayPage({ id, admin }: { id: string; admin: boolean }) {
  const { t } = useI18n()
  const fmt = useDateFormat()
  const { periods, days, tags, loaded } = useOutings()

  useEffect(() => {
    loadOutings()
  }, [])

  const sorted = useMemo(() => [...days].sort((a, b) => a.day.localeCompare(b.day)), [days])
  if (!loaded) return <Loading />
  const at = sorted.findIndex(d => d.id === id)
  const day = sorted[at]
  const prev = sorted[at - 1]
  const next = sorted[at + 1]

  const nav = 'flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="list" admin={admin} />
      <OfflineNote />
      <button onClick={() => go('/outings')} className="flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
        <ArrowBackIcon className="size-4" />
        {t('outBackToList')}
      </button>
      {!day ? (
        <p className="py-10 text-center font-semibold text-slate-500">{t('outDayNotFound')}</p>
      ) : (
        <>
          <DayCard day={day} period={periods.find(p => p.id === day.period_id)} tags={tagsOf(day, tags)} admin={admin} full onDeleted={() => go('/outings')} />
          <div className="flex gap-2">
            <button disabled={!prev} onClick={() => prev && go(`/outing/${prev.id}`)} className={nav} title={t('outPrevDay')}>
              <ChevronDownIcon className="size-4 shrink-0 rotate-90 rtl:-rotate-90" />
              <span className="min-w-0 truncate">{prev ? fmt.date(prev.day, { day: 'numeric', month: 'long' }) : t('outPrevDay')}</span>
            </button>
            <button disabled={!next} onClick={() => next && go(`/outing/${next.id}`)} className={`${nav} justify-end`} title={t('outNextDay')}>
              <span className="min-w-0 truncate">{next ? fmt.date(next.day, { day: 'numeric', month: 'long' }) : t('outNextDay')}</span>
              <ChevronDownIcon className="size-4 shrink-0 -rotate-90 rtl:rotate-90" />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ---- add / edit a day -------------------------------------------------------------------------

type Row = { amount: string; note: string }

function DayForm({ initial, onDone, onCancel }: { initial?: OutingDay; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const { periods, days } = useOutings()
  const [date, setDate] = useState(initial?.day ?? '')
  const [label, setLabel] = useState(initial?.label ?? '')
  const [periodId, setPeriodId] = useState(initial?.period_id ?? '')
  const [newPeriod, setNewPeriod] = useState('')
  const [text, setText] = useState(initial?.lines.join('\n') ?? '')
  const [rows, setRows] = useState<Row[]>(initial?.expenses.map(e => ({ amount: String(e.amount), note: e.note })) ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dup, setDup] = useState<OutingDay | null>(null)

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  function suggest() {
    const found = detectExpenses(text.split('\n')).filter(e => !rows.some(r => Number(r.amount) === e.amount && r.note === e.note))
    if (found.length === 0) return toast(t('outNoSuggestions'))
    setRows([...rows, ...found.map(e => ({ amount: String(e.amount), note: e.note }))])
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!date) return
    setError('')
    const other = days.find(d => d.day === date && d.id !== initial?.id)
    setDup(other ?? null)
    if (other) return setError(t('outDuplicateDay'))
    setBusy(true)
    let period: string | null = periodId === '' ? null : periodId
    if (periodId === '__new') {
      if (newPeriod.trim()) {
        const r = await createPeriod(newPeriod, '')
        if ('error' in r) {
          setBusy(false)
          return setError(r.error)
        }
        period = r.id
      } else period = null
    }
    const expenses: Expense[] = rows.map(r => ({ amount: Number(r.amount), note: r.note.trim() })).filter(r => r.amount > 0)
    const input = { period_id: period, day: date, label, lines: text.split('\n'), expenses }
    const err = initial ? await updateDay(initial.id, input) : 'error' in (await createDay(input)) ? t('outDuplicateDay') : null
    setBusy(false)
    if (err) setError(err)
    else onDone()
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-3`}>
      <h2 className="font-bold">{initial ? t('editOuting') : t('newOuting')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('outDate')}</span>
          <input type="date" required dir="ltr" value={date} onChange={e => setDate(e.target.value)} onClick={openPicker} disabled={busy} className={input} />
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('outLabel')}</span>
        <input dir="auto" value={label} onChange={e => setLabel(e.target.value)} disabled={busy} className={input} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('outLinesField')}</span>
        <textarea dir="auto" value={text} onChange={e => setText(e.target.value)} rows={10} disabled={busy} className={`${input} resize-y leading-relaxed`} />
      </label>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-sm font-semibold">{t('outExpenses')}</span>
          <button type="button" onClick={suggest} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-300">
            {t('outSuggestExpenses')}
          </button>
        </div>
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <input type="number" min="0" step="any" dir="ltr" value={r.amount} onChange={e => setRow(i, { amount: e.target.value })} placeholder={t('outAmount')} className={`${input} !w-28 shrink-0`} />
            <input dir="auto" value={r.note} onChange={e => setRow(i, { note: e.target.value })} placeholder={t('outExpenseNote')} className={input} />
            <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t('close')} className={`${iconBtn} shrink-0 text-slate-500`}>
              <XIcon className="size-4" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { amount: '', note: '' }])} className="flex items-center gap-1 text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100">
          <PlusIcon className="size-4" />
          {t('outAddExpense')}
        </button>
      </div>

      {error && (
        <div className={`${errorBox} space-y-1`} dir="auto">
          <p>{error}</p>
          {dup && (
            <button type="button" onClick={() => go(`/outing/${dup.id}`)} className="font-semibold underline">
              {t('outOpenExisting')}
            </button>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!online || busy || !date} className={`${primary} flex-1`}>
          {t('save')}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={secondary}>
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}

