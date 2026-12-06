/*
 * The pure part of الخروجات (no Supabase, no React): Arabic text normalising, reading the journal
 * text format, guessing expenses from the lines and matching tags. outings.ts re-exports these.
 */

export type Expense = { amount: number; note: string }
export type ParsedDay = { day: string; label: string; lines: string[] }
export type ParsedPeriod = { name: string; note: string; days: ParsedDay[] }
export type ParsedJournal = { periods: ParsedPeriod[]; skipped: string[]; inferred: string[] }

// ---- Arabic text ---------------------------------------------------------------------------------

const MAP: Record<string, string> = { أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ة: 'ه', ؤ: 'و', ئ: 'ي', چ: 'ج', ڤ: 'ف' }
const DROP = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/ // tashkeel and tatweel

/** One character, normalised; '' when it is dropped (tashkeel, tatweel). */
function normChar(c: string): string {
  if (DROP.test(c)) return ''
  return MAP[c] ?? c.toLowerCase()
}

/** Lowercase, no tashkeel / tatweel, أإآٱ→ا ى→ي ة→ه ؤ→و ئ→ي چ→ج ڤ→ف, spaces collapsed. For search and tags. */
export function normalizeAr(s: string): string {
  let out = ''
  for (const c of s) out += normChar(c)
  return out.replace(/\s+/g, ' ').trim()
}

/** Ranges [start, end) of `text` where the normalised `query` occurs (for <mark>). */
export function highlightRanges(text: string, query: string): [number, number][] {
  const q = normalizeAr(query)
  if (!q) return []
  let norm = ''
  const at: number[] = [] // normalised index → index in text
  for (let i = 0; i < text.length; i++) {
    const n = normChar(text[i]).replace(/\s/g, ' ')
    for (const ch of n) {
      norm += ch
      at.push(i)
    }
  }
  const out: [number, number][] = []
  let from = 0
  for (;;) {
    const i = norm.indexOf(q, from)
    if (i < 0) break
    out.push([at[i], at[i + q.length - 1] + 1])
    from = i + q.length
  }
  return out
}

const toWestern = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x6f0))

// ---- dates ---------------------------------------------------------------------------------------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const WEEKDAY_RE = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)'
const DATE_RE = /(\d{1,2})-(\d{1,2})-(\d{4})/

const pad = (n: number) => String(n).padStart(2, '0')

/** 'YYYY-MM-DD' for a real calendar date, else null. */
function isoOf(d: number, m: number, y: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

function addDays(iso: string, n: number): string {
  const t = new Date(`${iso}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** A line that only separates ("=====", "-----", "_____"): never kept. */
export const isSeparator = (line: string) => /^[\s=_\-ـ–—*~#.•]*$/.test(line) && /[=_\-ـ–—*~#]{3,}/.test(line.replace(/\s/g, ''))

// ---- journal text --------------------------------------------------------------------------------

/**
 * The header's text minus the date and the weekday name (only the plain one beside the date, so
 * "Good Friday" stays), minus the colons and wrapping parens.
 */
function labelOf(header: string): string {
  let s = header.replace(DATE_RE, ' ').replace(/\s+/g, ' ').replace(/^[\s:]+|[\s:]+$/g, '')
  s = s.replace(new RegExp(`^${WEEKDAY_RE}(?![A-Za-z])`, 'i'), '').replace(/^[\s:]+/, '')
  const wrapped = s.match(/^\((.*)\)$/)
  if (wrapped) s = wrapped[1]
  return s.replace(/^[\s:()]+|[\s:()]+$/g, '').trim()
}

/**
 * Reads the journal text: "Matrix Car 1 - from … to … (note)" period headers, a header line per day
 * (the date as D-M-YYYY, around a weekday name and an optional label) and the lines under it.
 * Period ranges in the headers are ignored (they are wrong sometimes). A day header with only a
 * weekday ("Friday:") takes the next such weekday after the previous day.
 */
export function parseJournal(text: string): ParsedJournal {
  const periods: ParsedPeriod[] = []
  const skipped: string[] = []
  const inferred: string[] = []
  let period: ParsedPeriod | null = null
  let day: ParsedDay | null = null
  let last: string | null = null // the last day header seen, for weekday-only headers

  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const t = toWestern(raw).trim()
    if (!t || isSeparator(t)) continue

    const head = t.match(/^(.*?)\s+-\s+from\b(.*)$/i)
    if (head) {
      const note = head[2].match(/\(([^)]*)\)\s*$/)
      period = { name: head[1].trim(), note: note ? note[1].trim() : '', days: [] }
      periods.push(period)
      day = null
      continue
    }

    if (!/^[-ـ–•]/.test(t) && t.length <= 120) {
      let iso: string | null = null
      const dated = t.match(DATE_RE)
      if (dated && (t.search(DATE_RE) === 0 || new RegExp(`^${WEEKDAY_RE}\\s*:?\\s*${DATE_RE.source}`, 'i').test(t))) {
        iso = isoOf(Number(dated[1]), Number(dated[2]), Number(dated[3]))
      } else if (!dated) {
        const only = t.match(new RegExp(`^(${WEEKDAY_RE})\\s*:?\\s*(\\(.*\\))?$`, 'i'))
        if (only && last) {
          const wd = WEEKDAYS.indexOf(only[1].toLowerCase())
          for (let n = 1; n <= 7; n++)
            if (weekdayOf(addDays(last, n)) === wd) {
              iso = addDays(last, n)
              inferred.push(`${t} → ${iso}`)
              break
            }
        }
      }
      if (iso) {
        // a day pasted with no period header above it: a period with no name (saved with no period)
        if (!period) {
          period = { name: '', note: '', days: [] }
          periods.push(period)
        }
        day ={ day: iso, label: labelOf(t), lines: [] }
        period.days.push(day)
        last = iso
        continue
      }
    }

    const line = t.replace(/^[-ـ–•]+\s*/, '').trim()
    if (!line) continue
    if (day) day.lines.push(line)
    else skipped.push(t)
  }
  return { periods, skipped, inferred }
}

// ---- expenses ------------------------------------------------------------------------------------

const NUM = '(\\d+(?:[.,]\\d+)?)'
const NOT_LETTER = '(?![\\u0600-\\u06FF\\w])'
// "50 جنيه", "10 ج", "100 EGP" — or "ب 1100" (Arabic "for 1100")
const EXPENSE_RE = new RegExp(`(?:^|[\\s(،,:])ب\\s*${NUM}${NOT_LETTER}|${NUM}\\s*(?:جنيه|جنية|جنيها|جنيهات|ج|egp)${NOT_LETTER}`, 'gi')

/** A guess at the money spent, from the lines. Only a prefill: what is stored is what counts. */
export function detectExpenses(lines: string[]): Expense[] {
  const out: Expense[] = []
  for (const line of lines) {
    const clean = toWestern(line)
      .replace(/\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/g, ' ') // dates
      .replace(/(?:الساعة|الساعه|ساعة|ساعه)\s*\d+(?::\d+)?/g, ' ') // times: الساعة 2
    for (const m of clean.matchAll(EXPENSE_RE)) {
      const amount = Number((m[1] ?? m[2]).replace(/,(?=\d{3})/g, '').replace(',', '.'))
      if (!Number.isFinite(amount) || amount <= 0) continue
      out.push({ amount, note: line.trim().slice(0, 60) })
    }
  }
  return out
}

// ---- tags ----------------------------------------------------------------------------------------

export type TagLike = { id: string; kind: 'person' | 'place'; name: string; aliases: string[] }

/** The tags whose name or an alias (normalised) occurs in the day's label and lines. */
export function tagsOf<T extends TagLike>(day: { label: string; lines: string[] }, tags: T[]): T[] {
  const hay = normalizeAr(`${day.label} ${day.lines.join(' ')}`)
  return tags.filter(tag => [tag.name, ...tag.aliases].some(n => {
    const needle = normalizeAr(n)
    return needle !== '' && hay.includes(needle)
  }))
}
