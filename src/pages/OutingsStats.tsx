import { useEffect, useMemo, type ReactNode } from 'react'
import { useI18n } from '../lib/i18n'
import { go } from '../lib/router'
import { loadOutings, tagsOf, useOutings } from '../lib/outings'
import { Loading } from '../components/Loading'
import { OfflineNote, OutingsTabs, card, totalOf, useDateFormat, weekdayOf } from './OutingsPage'

/** A label, a bar (plain div) and its value. */
function Bar({ label, value, max, text, onClick }: { label: ReactNode; value: number; max: number; text?: string; onClick?: () => void }) {
  const row = (
    <>
      <span dir="auto" className="w-28 shrink-0 truncate text-start text-sm sm:w-40">
        {label}
      </span>
      <span className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%` }} />
      </span>
      <span className="w-20 shrink-0 text-end text-sm font-semibold tabular-nums">{text ?? value}</span>
    </>
  )
  return onClick ? (
    <button onClick={onClick} className="flex w-full items-center gap-2 hover:opacity-80">
      {row}
    </button>
  ) : (
    <div className="flex items-center gap-2">{row}</div>
  )
}

const top = (m: Map<string, number>, n = 10) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)

/** Totals and breakdowns of the whole journal, all worked out here from the loaded days. */
export function OutingsStatsPage({ admin }: { admin: boolean }) {
  const { t } = useI18n()
  const fmt = useDateFormat()
  const { periods, days, tags, loaded } = useOutings()

  useEffect(() => {
    loadOutings()
  }, [])

  const s = useMemo(() => {
    const byPeriod = periods.map(p => {
      const mine = days.filter(d => d.period_id === p.id)
      const dates = mine.map(d => d.day).sort()
      return { p, count: mine.length, from: dates[0], to: dates[dates.length - 1], spent: mine.reduce((a, d) => a + totalOf(d), 0) }
    })
    const month = new Map<string, number>()
    const weekday = new Array<number>(7).fill(0)
    const people = new Map<string, number>()
    const places = new Map<string, number>()
    for (const d of days) {
      month.set(d.day.slice(0, 7), (month.get(d.day.slice(0, 7)) ?? 0) + 1)
      weekday[weekdayOf(d.day)]++
      for (const x of tagsOf(d, tags)) {
        const m = x.kind === 'person' ? people : places
        m.set(x.name, (m.get(x.name) ?? 0) + 1)
      }
    }
    const lines = days.flatMap(d => d.expenses.map(e => ({ day: d.day, id: d.id, ...e }))).sort((a, b) => b.amount - a.amount).slice(0, 10)
    return {
      byPeriod,
      months: [...month].sort((a, b) => a[0].localeCompare(b[0])),
      weekday,
      people: top(people),
      places: top(places),
      lines,
      lineCount: days.reduce((a, d) => a + d.lines.length, 0),
      spent: days.reduce((a, d) => a + totalOf(d), 0),
    }
  }, [periods, days, tags])

  if (!loaded) return <Loading />

  const section = (title: string, body: ReactNode) => (
    <section className={`${card} space-y-2`}>
      <h2 className="font-bold">{title}</h2>
      {body}
    </section>
  )
  const tile = (label: string, value: string) => (
    <div className="rounded-lg bg-slate-50 p-3 text-center dark:bg-slate-800">
      <p className="text-xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  )
  const none = <p className="text-sm text-slate-500">{t('outNoData')}</p>
  const maxOf = (v: number[]) => Math.max(0, ...v)

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <OutingsTabs active="stats" admin={admin} />
      <OfflineNote />
      {days.length === 0 ? (
        <p className="py-10 text-center font-semibold text-slate-500">{t('noOutings')}</p>
      ) : (
        <>
          {section(
            t('outStatsTotals'),
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {tile(t('outStatDays'), fmt.num(days.length))}
              {tile(t('outStatLines'), fmt.num(s.lineCount))}
              {tile(t('outStatPeriods'), fmt.num(periods.length))}
              {tile(`${t('outStatExpenses')} (${t('outEgp')})`, fmt.num(s.spent))}
            </div>,
          )}
          {section(
            t('outByPeriod'),
            periods.length === 0 ? (
              none
            ) : (
              <div className="space-y-3">
                {s.byPeriod.map(x => (
                  <div key={x.p.id} className="space-y-0.5">
                    <Bar label={x.p.name} value={x.count} max={maxOf(s.byPeriod.map(y => y.count))} />
                    <p className="text-xs text-slate-500">
                      {x.from ? `${fmt.date(x.from, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt.date(x.to, { day: 'numeric', month: 'short', year: 'numeric' })} · ` : ''}
                      {fmt.num(x.spent)} {t('outEgp')}
                    </p>
                  </div>
                ))}
              </div>
            ),
          )}
          {section(
            t('outByMonth'),
            <div className="space-y-1.5">
              {s.months.map(([m, n]) => (
                <Bar key={m} label={fmt.month(m)} value={n} max={maxOf(s.months.map(x => x[1]))} />
              ))}
            </div>,
          )}
          {section(
            t('outByWeekday'),
            <div className="space-y-1.5">
              {s.weekday.map((n, wd) => (
                <Bar key={wd} label={fmt.weekday(wd)} value={n} max={maxOf(s.weekday)} />
              ))}
            </div>,
          )}
          {section(
            t('outTopPeople'),
            s.people.length === 0 ? none : (
              <div className="space-y-1.5">
                {s.people.map(([n, c]) => (
                  <Bar key={n} label={n} value={c} max={s.people[0][1]} />
                ))}
              </div>
            ),
          )}
          {section(
            t('outTopPlaces'),
            s.places.length === 0 ? none : (
              <div className="space-y-1.5">
                {s.places.map(([n, c]) => (
                  <Bar key={n} label={n} value={c} max={s.places[0][1]} />
                ))}
              </div>
            ),
          )}
          {section(
            t('outBiggestExpenses'),
            s.lines.length === 0 ? none : (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {s.lines.map((e, i) => (
                  <li key={i}>
                    <button onClick={() => go(`/outing/${e.id}`)} className="flex w-full items-baseline gap-3 py-1.5 text-start hover:opacity-80">
                      <span className="w-16 shrink-0 font-semibold tabular-nums">{fmt.num(e.amount)}</span>
                      <span dir="auto" className="min-w-0 flex-1 break-words text-slate-600 dark:text-slate-300">
                        {e.note}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">{fmt.date(e.day, { day: 'numeric', month: 'short' })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ),
          )}
        </>
      )}
    </div>
  )
}
