import { useEffect, useState, type FormEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { useStore } from '../lib/store'
import { GROUP_FILLS, deleteKind, loadMass, saveKind, useMass, type MassKind } from '../lib/mass'
import { Loading } from '../components/Loading'
import { toast } from '../components/Toast'
import { confirmDialog } from '../components/ConfirmDialog'
import { CheckIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../components/Icons'

const input =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800'
const iconBtn = 'grid size-9 shrink-0 place-items-center rounded-lg hover:bg-black/10 disabled:opacity-40'

/**
 * الإعدادات → أنواع العناوين (admins): each kind of group in القداس → الخدمات — its colour (every group
 * of the kind takes it) and the fields of its services: a response (المرد بالقبطى + اللينك) or a thing
 * to hold, and whether a service can be more than one.
 */
export function MassKindsPage() {
  const { t } = useI18n()
  const { online } = useStore()
  const { kinds, kindsReady, groups, loaded, error } = useMass()
  const [editing, setEditing] = useState<string | 'new' | null>(null)

  useEffect(() => {
    loadMass()
  }, [])

  if (!loaded) return <Loading />
  const off = !online || !kindsReady

  async function remove(k: MassKind) {
    const n = groups.filter(g => g.kind === k.key).length
    const ok = await confirmDialog({ title: t('massDeleteKind'), message: t('massDeleteKindConfirm').replace('{name}', k.title).replace('{n}', String(n)), confirmLabel: t('massDeleteKind'), danger: true })
    if (!ok) return
    const err = await deleteKind(k.key)
    toast(err ?? t('massSaved'))
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-16">
      <p className="text-sm text-slate-500">{t('massKindsHelp')}</p>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
      {!kindsReady && online && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{t('massKindsMissing')}</p>}

      {kinds.map(k =>
        editing === k.key ? (
          <KindForm key={k.key} kind={k} onDone={() => setEditing(null)} />
        ) : (
          <section key={k.key} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div style={{ backgroundColor: `#${k.color}` }} className="flex items-center gap-1 p-2 text-slate-900">
              <h3 className="min-w-0 flex-1 break-words px-1 font-bold">{k.title}</h3>
              <span dir="ltr" title={t('massKindGroups')} className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-xs font-bold ring-1 ring-black/10">
                {groups.filter(g => g.kind === k.key).length}
              </span>
              <button className={iconBtn} disabled={off} onClick={() => setEditing(k.key)} aria-label={`${t('edit')}: ${k.title}`}>
                <PencilIcon className="size-4" />
              </button>
              <button className={iconBtn} disabled={off} onClick={() => remove(k)} aria-label={`${t('massDeleteKind')}: ${k.title}`}>
                <TrashIcon className="size-4" />
              </button>
            </div>
            <ul className="space-y-1 p-3 text-sm">
              <Flag on={k.hasResponse} label={t('massKindHasResponse')} />
              <Flag on={k.hasMany} label={t('massKindHasMany')} />
            </ul>
          </section>
        ),
      )}

      {editing === 'new' ? (
        <KindForm kind={null} onDone={() => setEditing(null)} />
      ) : (
        <button
          onClick={() => setEditing('new')}
          disabled={off}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-indigo-300 py-3 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          <PlusIcon className="size-5" />
          {t('massAddKind')}
        </button>
      )}
    </div>
  )
}

/** ✓ or ✗ before what a kind's services have. */
function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <li className={`flex items-center gap-2 ${on ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 line-through'}`}>
      {on ? <CheckIcon className="size-4 shrink-0 text-emerald-600" /> : <XIcon className="size-4 shrink-0" />}
      {label}
    </li>
  )
}

/** Add or change a kind: its name, its colour (the sheet's, or any), and what its services have. */
function KindForm({ kind, onDone }: { kind: MassKind | null; onDone: () => void }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [d, setD] = useState<Omit<MassKind, 'key'>>(kind ?? { title: '', color: GROUP_FILLS[0].hex, hasResponse: true, hasMany: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const err = await saveKind(kind?.key ?? null, d)
    setBusy(false)
    if (err) return setError(err)
    toast(t('massSaved'))
    onDone()
  }

  const check = (on: boolean, set: (v: boolean) => void, label: string) => (
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" className="size-4" checked={on} onChange={e => set(e.target.checked)} disabled={busy} />
      {label}
    </label>
  )

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-indigo-200 bg-slate-50 p-3 dark:border-indigo-500/30 dark:bg-slate-800/40">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">{t('massKindName')}</span>
        <input required className={input} value={d.title} onChange={e => setD({ ...d, title: e.target.value })} disabled={busy} autoFocus />
      </label>
      <div className="space-y-1.5">
        <span className="text-sm font-semibold">{t('massGroupColor')}</span>
        <div className="flex flex-wrap items-center gap-2">
          {GROUP_FILLS.map(f => (
            <button
              key={f.hex}
              type="button"
              onClick={() => setD({ ...d, color: f.hex })}
              aria-label={f.name}
              aria-pressed={d.color === f.hex}
              title={f.name}
              style={{ backgroundColor: `#${f.hex}` }}
              className={`size-9 rounded-full ring-1 ring-black/20 ${d.color === f.hex ? 'outline outline-2 outline-offset-2 outline-indigo-600 dark:outline-indigo-300' : ''}`}
            />
          ))}
          {/* any other colour */}
          <input type="color" value={`#${d.color}`} onChange={e => setD({ ...d, color: e.target.value.slice(1).toUpperCase() })} disabled={busy} aria-label={t('massOtherColor')} title={t('massOtherColor')} className="size-9 cursor-pointer rounded-full border border-slate-300 bg-transparent p-0.5 dark:border-slate-600" />
        </div>
      </div>
      {check(d.hasResponse, v => setD({ ...d, hasResponse: v }), t('massKindHasResponse'))}
      {check(d.hasMany, v => setD({ ...d, hasMany: v }), t('massKindHasMany'))}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
      <div className="flex gap-2">
        <button disabled={!online || busy || !d.title.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {t('save')}
        </button>
        <button type="button" onClick={onDone} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          {t('cancel')}
        </button>
      </div>
    </form>
  )
}
