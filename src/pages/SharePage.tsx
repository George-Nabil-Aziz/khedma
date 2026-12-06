import { useEffect, useState, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { go } from '../lib/router'
import { createInvite, getState, joinClass, useStore } from '../lib/store'
import { createMassInvite, leaveMass, listMassMembers, removeMassMember, useMassAccess } from '../lib/mass'
import { createOutingsInvite, leaveOutings, listOutingsMembers, removeOutingsMember, useOutingsAccess } from '../lib/outings'
import { CloudOffIcon, CopyIcon, PlusIcon, ShareIcon, TrashIcon } from '../components/Icons'
import { CodeInput } from '../components/CodeInput'
import { toast } from '../components/Toast'
import { confirmDialog } from '../components/ConfirmDialog'

const primary = 'flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50'

/**
 * The one place to share: the app's link, a code for the class on screen, for القداس and for
 * الخروجات (each only for who has it), who has access, and the box to type a code you were given.
 */
export function SharePage({ admin }: { admin: boolean }) {
  const { t } = useI18n()
  const { online, classes, currentClass } = useStore()
  const current = classes.find(c => c.id === currentClass)
  const massAccess = useMassAccess()
  const outingsAccess = useOutingsAccess()
  const mass = admin || massAccess
  const outings = admin || outingsAccess

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {!online && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <CloudOffIcon className="size-4 shrink-0" />
          {t('needsOnline')}
        </div>
      )}

      <PageLink />

      {/* key: another class starts with its own busy / error / copied state */}
      {current && <Invite key={current.id} id={`class:${current.id}`} title={`${t('inviteTitle')}: ${current.name}`} help={t('inviteHelp')} make={() => createInvite(current.id)} />}

      {mass && (
        <>
          <Invite id="mass" title={t('massInviteTitle')} help={t('massInviteHelp')} make={createMassInvite} />
          {admin ? (
            <Members title={t('massMembers')} empty={t('noMassMembers')} removeLabel={t('removeMassMember')} removeConfirm={t('removeMassMemberConfirm')} list={listMassMembers} remove={removeMassMember} />
          ) : (
            <Leave label={t('leaveMass')} confirm={t('leaveMassConfirm')} leave={leaveMass} />
          )}
        </>
      )}

      {outings && (
        <>
          <Invite id="outings" title={t('outingsInviteTitle')} help={t('outingsInviteHelp')} make={createOutingsInvite} />
          {admin ? (
            <Members title={t('outingsMembers')} empty={t('noOutingsMembers')} removeLabel={t('removeOutingsMember')} removeConfirm={t('removeOutingsMemberConfirm')} list={listOutingsMembers} remove={removeOutingsMember} />
          ) : (
            <Leave label={t('leaveOutings')} confirm={t('leaveOutingsConfirm')} leave={leaveOutings} />
          )}
        </>
      )}

      <Join />
    </div>
  )
}

/** The app's address (the home page, not the page on screen) to copy and send to anyone. */
function PageLink() {
  const { t } = useI18n()
  const url = location.origin + location.pathname

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast(t('copied'))
    } catch {
      /* clipboard blocked — the link is on screen anyway */
    }
  }

  return (
    <Card title={t('pageLinkTitle')} icon={<ShareIcon className="size-5" />}>
      <p className="text-sm text-slate-500">{t('pageLinkHelp')}</p>
      <div dir="ltr" className="rounded-lg bg-slate-100 px-3 py-2 text-sm break-all select-all dark:bg-slate-800">
        {url}
      </div>
      <button onClick={copy} className={primary}>
        <CopyIcon />
        {t('copyLink')}
      </button>
    </Card>
  )
}

/** Shown instead of the class pages when the user has no class yet. */
export function NoClass() {
  const { t } = useI18n()
  return (
    <div className="mx-auto max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
      <div className="space-y-1">
        <h2 className="text-xl font-bold">{t('noClassTitle')}</h2>
        <p className="text-slate-500">{t('noClassHelp')}</p>
      </div>
      <button onClick={() => go('/classes')} className={`${primary} w-full py-3`}>
        <PlusIcon className="size-5" />
        {t('createClass')}
      </button>
      <button
        onClick={() => go('/share')}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-3 font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
      >
        <ShareIcon className="size-5" />
        {t('joinWithCode')}
      </button>
    </div>
  )
}

type Code = { code: string; expires_at: string }

/**
 * The last code made for each thing (class:<id>, mass, outings), kept while the app is open:
 * switching to another class shows that class's own code (or none), and coming back shows this
 * one again while it is still valid.
 */
const codes = new Map<string, Code>()

function Invite({ id, title, help, make }: { id: string; title: string; help: string; make: () => Promise<{ ok: true; value: Code } | { ok: false; error: string }> }) {
  const { t } = useI18n()
  const { online } = useStore()
  const [, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const kept = codes.get(id)
  const left = kept ? Math.max(0, Math.ceil((Date.parse(kept.expires_at) - Date.now()) / 1000)) : 0
  // gone at 0
  const invite = kept && left > 0 ? kept : null

  // count down every second while a code is up; at 0 it disappears
  useEffect(() => {
    if (!invite) return
    const timer = setInterval(() => refresh(n => n + 1), 1000)
    return () => clearInterval(timer)
  }, [invite])

  async function generate() {
    setBusy(true)
    setError('')
    setCopied(false)
    const r = await make()
    if (r.ok) codes.set(id, r.value)
    else setError(r.error)
    setBusy(false)
    refresh(n => n + 1)
  }

  async function copy() {
    if (!invite) return
    try {
      await navigator.clipboard.writeText(invite.code)
      setCopied(true)
      toast(t('copied'))
    } catch {
      /* clipboard blocked — the code is on screen anyway */
    }
  }

  return (
    <Card title={title} icon={<ShareIcon className="size-5" />}>
      <p className="text-sm text-slate-500">{help}</p>
      {invite && (
        <div className="space-y-2 rounded-xl bg-indigo-50 p-4 text-center dark:bg-indigo-500/10">
          <div dir="ltr" className="font-mono text-4xl font-bold tracking-[0.3em] text-indigo-700 select-all dark:text-indigo-300">
            {invite.code}
          </div>
          <div className="text-xs text-slate-500">
            {t('codeExpiresIn')} <span dir="ltr" className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
          </div>
          <button onClick={copy} className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 px-3 py-1.5 text-sm font-semibold dark:border-indigo-500/30">
            <CopyIcon />
            {copied ? t('copied') : t('copy')}
          </button>
        </div>
      )}
      <button onClick={generate} disabled={!online || busy} className={primary}>
        {invite ? t('newCode') : t('generateCode')}
      </button>
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}

type Member = { user_id: string; email: string; display_name: string | null; joined_at: string }

/** Admins: everyone who joined a section with a code, each removable. */
function Members({ title, empty, removeLabel, removeConfirm, list, remove }: { title: string; empty: string; removeLabel: string; removeConfirm: string; list: () => Promise<Member[] | string>; remove: (userId: string) => Promise<string | null> }) {
  const { online } = useStore()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [error, setError] = useState('')

  async function load() {
    const r = await list()
    if (typeof r === 'string') {
      setError(r)
      setMembers([])
    } else {
      setError('')
      setMembers(r)
    }
  }
  useEffect(() => {
    load()
  }, [])

  async function drop(m: Member) {
    const name = m.display_name || m.email
    const ok = await confirmDialog({ title: removeLabel, message: removeConfirm.replace('{name}', name), confirmLabel: removeLabel, danger: true })
    if (!ok) return
    const err = await remove(m.user_id)
    if (err) toast(err)
    else load()
  }

  return (
    <Card title={title}>
      <ErrorText>{error}</ErrorText>
      {members && members.length === 0 && !error && <p className="text-sm text-slate-500">{empty}</p>}
      {members?.map(m => (
        <div key={m.user_id} className="flex items-center gap-1 border-t border-slate-100 first:border-t-0 dark:border-slate-800">
          <div className="min-w-0 flex-1 py-2">
            <div className="truncate font-semibold">{m.display_name || m.email}</div>
            {m.display_name && (
              <div dir="ltr" className="truncate text-start text-sm text-slate-500">
                {m.email}
              </div>
            )}
          </div>
          <button onClick={() => drop(m)} disabled={!online} title={removeLabel} aria-label={removeLabel} className="grid size-9 place-items-center rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-40 dark:hover:bg-red-500/10">
            <TrashIcon />
          </button>
        </div>
      ))}
    </Card>
  )
}

/** A member (not an admin) can leave a section. */
function Leave({ label, confirm, leave }: { label: string; confirm: string; leave: () => Promise<string | null> }) {
  const { online } = useStore()

  async function run() {
    const ok = await confirmDialog({ title: label, message: confirm, confirmLabel: label, danger: true })
    if (!ok) return
    const err = await leave()
    if (err) toast(err)
    else go('/')
  }

  return (
    <button onClick={run} disabled={!online} className="w-full rounded-lg border border-slate-200 px-4 py-2 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-red-500/10">
      {label}
    </button>
  )
}

/** Says it in the app, and as a notification too when the phone allows them. */
async function announce(text: string) {
  toast(text, 4000)
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.showNotification(text)
  } catch {
    /* the toast said it already */
  }
}

function Join() {
  const { t } = useI18n()
  const { online } = useStore()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Sends as soon as the sixth digit is typed — no button.
  async function submit(full: string) {
    setBusy(true)
    setError('')
    const r = await joinClass(full)
    setBusy(false)
    setCode('')
    if (r.ok) {
      if (r.value === 'mass') {
        announce(t('joinedMass'))
        go('/masses')
      } else if (r.value === 'outings') {
        announce(t('joinedOutings'))
        go('/outings')
      } else {
        announce(t('joinedClass').replace('{name}', getState().classes.find(c => c.id === r.value)?.name ?? ''))
        go('/')
      }
    } else setError(r.error === 'too_many' ? t('codeTooMany') : r.error === 'invalid' ? t('codeInvalid') : r.error)
  }

  return (
    <Card title={t('joinTitle')}>
      <CodeInput
        value={code}
        onChange={v => {
          setCode(v)
          if (v) setError('')
        }}
        onComplete={submit}
        disabled={!online || busy}
      />
      <ErrorText>{error}</ErrorText>
    </Card>
  )
}

function Card({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="flex items-center gap-2 font-bold">
        {icon && <span className="text-indigo-600 dark:text-indigo-300">{icon}</span>}
        {title}
      </h2>
      {children}
    </section>
  )
}

function ErrorText({ children }: { children: string }) {
  if (!children) return null
  return (
    <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300" dir="auto">
      {children}
    </p>
  )
}
