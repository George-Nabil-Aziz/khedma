import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { useStore } from '../lib/store'
import {
  createTag,
  deletePeriod,
  deleteTag,
  importJournal,
  loadOutings,
  normalizeAr,
  parseJournal,
  updatePeriod,
  updateTag,
  useOutings,
  type OutingTag,
  type ParsedJournal,
} from '../lib/outings'
import { Loading } from '../components/Loading'
import { confirmDialog } from '../components/ConfirmDialog'
import { toast } from '../components/Toast'
import { CheckIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../components/Icons'
import { OfflineNote, OutingsTabs, card, errorBox, input, primary, secondary, useDateFormat } from './OutingsPage'

const iconBtn = 'grid size-9 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800'

const STOP = new Set(
  'في من على الى عن مع ده دي دا كان كانت كنا انا احنا هو هي هم ان او ثم بس كل بعد قبل علشان عشان لما لكن حتي حاجه حاجات اللي الي اللى اللتي هذا هذه ذلك التي الذي ما لا لم لن قد كمان بردو برضو تاني اول اخر بقي بقى جدا اوي اوى شويه شوية تحت فوق جوه بره برا عند عندي عندنا قدام ورا جمب جنب وبعدين وبعد وكان وكنا وانا واحنا وروحنا روحنا رحنا مفيش فيه فى ف'.split(' ').map(normalizeAr),
)

/** People and places: the names the journal searches and counts, with their other spellings. */
export function OutingsTagsPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { days, tags, loaded, error } = useOutings()

  useEffect(() => {
    loadOutings()
  }, [])

  const words = useMemo(() => {
    const needles = tags.flatMap(x => [x.name, ...x.aliases]).map(normalizeAr).filter(Boolean)
    const count = new Map<string, number>()
    for (const d of days)
      for (const w of normalizeAr(`${d.label} ${d.lines.join(' ')}`).split(/[^ء-يa-z]+/)) {
        if (w.length < 3 || STOP.has(w)) continue
        count.set(w, (count.get(w) ?? 0) + 1)
      }
    return [...count]
      .filter(([w]) => !needles.some(n => w === n || w.includes(n) || n.includes(w)))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 40)
  }, [days, tags])

  if (!loaded) return <Loading />

  async function add(kind: 'person' | 'place', name: string) {
    const err = await createTag(kind, name, [])
    if (err) toast(err)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="tags" admin />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}
      <TagSection kind="person" title={t('outPeople')} tags={tags.filter(x => x.kind === 'person')} />
      <TagSection kind="place" title={t('outPlaces')} tags={tags.filter(x => x.kind === 'place')} />

      <section className={`${card} space-y-3`}>
        <h2 className="font-bold">{t('outSuggestions')}</h2>
        <p className="text-sm text-slate-500">{t('outSuggestionsHelp')}</p>
        {words.length === 0 ? (
          <p className="text-sm text-slate-500">{t('outNoData')}</p>
        ) : (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {words.map(([w, n]) => (
              <li key={w} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700">
                <span dir="auto" className="min-w-0 flex-1 truncate font-semibold">
                  {w}
                </span>
                <span className="text-slate-500 tabular-nums">{n}</span>
                <button disabled={!online} onClick={() => add('person', w)} className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 disabled:opacity-40 dark:bg-sky-500/20 dark:text-sky-200">
                  {t('outPerson')}
                </button>
                <button disabled={!online} onClick={() => add('place', w)} className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 disabled:opacity-40 dark:bg-emerald-500/20 dark:text-emerald-200">
                  {t('outPlace')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

const split = (s: string) => s.split(/[,،]/).map(x => x.trim()).filter(Boolean)

function TagSection({ kind, title, tags }: { kind: 'person' | 'place'; title: string; tags: OutingTag[] }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [name, setName] = useState('')
  const [aliases, setAliases] = useState('')
  const [busy, setBusy] = useState(false)

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const err = await createTag(kind, name, split(aliases))
    setBusy(false)
    if (err) return toast(err)
    setName('')
    setAliases('')
  }

  return (
    <section className={`${card} space-y-3`}>
      <h2 className="font-bold">{title}</h2>
      {tags.length === 0 && <p className="text-sm text-slate-500">{t('outNoTags')}</p>}
      <ul className="space-y-2">
        {tags.map(x => (
          <TagRow key={x.id} tag={x} />
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input dir="auto" value={name} onChange={e => setName(e.target.value)} placeholder={t('outTagName')} className={`${input} min-w-32 flex-1`} />
        <input dir="auto" value={aliases} onChange={e => setAliases(e.target.value)} placeholder={t('outAliases')} className={`${input} min-w-40 flex-[2]`} />
        <button disabled={!online || busy || !name.trim()} aria-label={t('save')} className={`${primary} px-3`}>
          <PlusIcon className="size-5" />
        </button>
      </form>
    </section>
  )
}

function TagRow({ tag }: { tag: OutingTag }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(tag.name)
  const [aliases, setAliases] = useState(tag.aliases.join(', '))
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const err = await updateTag(tag.id, name, split(aliases))
    setBusy(false)
    if (err) toast(err)
    else setEditing(false)
  }

  async function remove() {
    const ok = await confirmDialog({ title: t('outDeleteTag'), message: t('outDeleteTagConfirm').replace('{name}', tag.name), confirmLabel: t('outDeleteTag'), danger: true })
    if (!ok) return
    const err = await deleteTag(tag.id)
    if (err) toast(err)
  }

  if (editing)
    return (
      <li>
        <form onSubmit={save} className="flex flex-wrap items-center gap-2">
          <input dir="auto" value={name} onChange={e => setName(e.target.value)} className={`${input} min-w-32 flex-1`} autoFocus />
          <input dir="auto" value={aliases} onChange={e => setAliases(e.target.value)} placeholder={t('outAliases')} className={`${input} min-w-40 flex-[2]`} />
          <button disabled={!online || busy || !name.trim()} aria-label={t('save')} className={`${iconBtn} text-indigo-600`}>
            <CheckIcon />
          </button>
          <button type="button" onClick={() => setEditing(false)} aria-label={t('cancel')} className={`${iconBtn} text-slate-500`}>
            <XIcon />
          </button>
        </form>
      </li>
    )

  return (
    <li className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <p dir="auto" className="font-semibold">
          {tag.name}
        </p>
        {tag.aliases.length > 0 && (
          <p dir="auto" className="truncate text-sm text-slate-500">
            {tag.aliases.join('، ')}
          </p>
        )}
      </div>
      <button onClick={() => setEditing(true)} disabled={!online} title={t('edit')} aria-label={t('edit')} className={`${iconBtn} text-slate-500`}>
        <PencilIcon />
      </button>
      <button onClick={remove} disabled={!online} title={t('outDeleteTag')} aria-label={t('outDeleteTag')} className={`${iconBtn} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10`}>
        <TrashIcon />
      </button>
    </li>
  )
}

// ---- periods ----------------------------------------------------------------------------------

/** The periods with the range their days really cover; rename, note, delete (the days stay). */
export function OutingsPeriodsPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const fmt = useDateFormat()
  const { periods, days, loaded, error } = useOutings()
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadOutings()
  }, [])

  if (!loaded) return <Loading />

  async function save(e: FormEvent, id: string) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    const err = await updatePeriod(id, name, note)
    setBusy(false)
    if (err) toast(err)
    else setEditing(null)
  }

  async function remove(id: string, label: string) {
    const ok = await confirmDialog({ title: t('outDeletePeriod'), message: t('outDeletePeriodConfirm').replace('{name}', label), confirmLabel: t('outDeletePeriod'), danger: true })
    if (!ok) return
    const err = await deletePeriod(id)
    if (err) toast(err)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="periods" admin />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}
      {periods.length === 0 && <p className="py-10 text-center font-semibold text-slate-500">{t('outNoPeriods')}</p>}
      {periods.map(p => {
        const mine = days.filter(d => d.period_id === p.id).map(d => d.day).sort()
        return editing === p.id ? (
          <form key={p.id} onSubmit={e => save(e, p.id)} className={`${card} space-y-2`}>
            <input dir="auto" value={name} onChange={e => setName(e.target.value)} placeholder={t('outPeriodName')} className={input} autoFocus />
            <input dir="auto" value={note} onChange={e => setNote(e.target.value)} placeholder={t('outPeriodNote')} className={input} />
            <div className="flex gap-2">
              <button disabled={!online || busy || !name.trim()} className={`${primary} flex-1`}>
                {t('save')}
              </button>
              <button type="button" onClick={() => setEditing(null)} className={secondary}>
                {t('cancel')}
              </button>
            </div>
          </form>
        ) : (
          <div key={p.id} className={`${card} flex items-start gap-1`}>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p dir="auto" className="font-bold">
                {p.name}
              </p>
              <p className="text-sm text-slate-500">
                {mine.length > 0 ? `${t('outPeriodRange').replace('{from}', fmt.date(mine[0], { day: 'numeric', month: 'long', year: 'numeric' })).replace('{to}', fmt.date(mine[mine.length - 1], { day: 'numeric', month: 'long', year: 'numeric' }))} · ` : ''}
                {t('outDaysCount').replace('{n}', String(mine.length))}
              </p>
              {p.note && (
                <p dir="auto" className="text-sm">
                  {p.note}
                </p>
              )}
            </div>
            <button
              onClick={() => (setEditing(p.id), setName(p.name), setNote(p.note ?? ''))}
              disabled={!online}
              title={t('edit')}
              aria-label={t('edit')}
              className={`${iconBtn} text-slate-500`}
            >
              <PencilIcon />
            </button>
            <button onClick={() => remove(p.id, p.name)} disabled={!online} title={t('outDeletePeriod')} aria-label={t('outDeletePeriod')} className={`${iconBtn} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10`}>
              <TrashIcon />
            </button>
          </div>
        )
      })}
    </div>
  )
}
