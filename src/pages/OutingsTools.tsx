import { useEffect, useState, type FormEvent } from 'react'
import { useI18n } from '../lib/i18n'
import { useStore } from '../lib/store'
import { createTag, deleteTag, loadOutings, updateTag, useOutings, type OutingTag } from '../lib/outings'
import { Loading } from '../components/Loading'
import { confirmDialog } from '../components/ConfirmDialog'
import { toast } from '../components/Toast'
import { CheckIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../components/Icons'
import { OfflineNote, OutingsTabs, card, errorBox, input, primary } from './OutingsPage'

const iconBtn = 'grid size-9 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800'

/** People: the names the journal searches and counts, with their other spellings. */
export function OutingsTagsPage() {
  const { tags, loaded, error } = useOutings()

  useEffect(() => {
    loadOutings()
  }, [])

  if (!loaded) return <Loading />

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="tags" admin />
      <OfflineNote />
      {error && <p className={errorBox}>{error}</p>}
      <TagSection kind="person" tags={tags.filter(x => x.kind === 'person')} />
      <TagSection kind="place" tags={tags.filter(x => x.kind === 'place')} />
    </div>
  )
}

const split = (s: string) => s.split(/[,،]/).map(x => x.trim()).filter(Boolean)

function TagSection({ kind, tags }: { kind: 'person' | 'place'; tags: OutingTag[] }) {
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
      <h2 className="font-bold">{t(kind === 'person' ? 'outPeople' : 'outPlaces')}</h2>
      {tags.length === 0 && <p className="text-sm text-slate-500">{t(kind === 'person' ? 'outNoPeople' : 'outNoPlaces')}</p>}
      <ul className="space-y-2">
        {tags.map(x => (
          <TagRow key={x.id} tag={x} />
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input dir="auto" value={name} onChange={e => setName(e.target.value)} placeholder={t('outTagName')} className={`${input} min-w-32 flex-1`} />
        <input dir="auto" value={aliases} onChange={e => setAliases(e.target.value)} placeholder={t(kind === 'person' ? 'outAliasesPerson' : 'outAliasesPlace')} className={`${input} min-w-40 flex-[2]`} />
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
