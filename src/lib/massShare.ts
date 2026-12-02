// القداس → what leaves the app besides Excel: a picture of the schedule and a WhatsApp text.
import { download } from './exportFile'
import { ALTAR, ALTAR_FILL, altarHolders, altarLast, classColor, groupFill, slotCount, slotsOf, slotText, type MassAssignment, type MassChild, type MassClass, type MassGroup, type MassItem } from './mass'
export { slotsOf }
/** One mass, ready to be drawn or written. */
export type MassSheetData = {
  /** "04-12-2026" */
  dateText: string
  /** "25 هاتور 1743" */
  copticText: string
  groups: MassGroup[]
  rows: Record<string, MassAssignment>
  classes: MassClass[]
  children: MassChild[]
}


/** A name typed on several lines reads as one line in Excel, the picture and the WhatsApp text. */
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, ' ')
/** "دورة البولس (1) الصليب", or the plain name. */
export const serviceName = (it: MassItem, slot: number) => (slotCount(it) > 1 ? `${oneLine(it.label)} ${slotText(it, slot)}` : oneLine(it.label))

function pick(d: MassSheetData, it: Pick<MassItem, 'key'>, slot: number) {
  const a = d.rows[`${it.key}#${slot}`]
  return { cls: d.classes.find(c => c.id === a?.class_id), child: d.children.find(c => c.id === a?.child_id) }
}

/** الولاد اللى هتقف على المذبح, up to the last one picked: [servant class, child] per line. */
export function altarRows(d: MassSheetData) {
  // the three fixed rows (القارورة, ابريق المياه, الشورية) first, then the lines picked by hand
  const fixed = altarHolders(d.groups, d.rows, d.children).map(h => ({
    service: h.service,
    cls: d.classes.find(c => c.id === h.classId),
    child: d.children.find(c => c.id === h.childId),
  }))
  const own = Array.from({ length: altarLast(d.rows) }, (_, i) => ({ service: '', ...pick(d, { key: ALTAR }, i + 1) }))
  return [...fixed, ...own]
}
export { ALTAR_FILL }

/** "child (class)", the class alone, or «—». */
const whoOf = ({ cls, child }: Pick<ReturnType<typeof pick>, 'cls' | 'child'>) => (child ? `${child.name}${cls ? ` (${cls.name})` : ''}` : cls ? cls.name : '—')

// ---- WhatsApp text ----------------------------------------------------------------------------

/** WhatsApp formatting: *bold* titles, "- service: child (class)", «—» for an empty line. */
export function massText(d: MassSheetData, altarTitle: string): string {
  const out = [`*القداس*`, `*${d.dateText}*`, `*${d.copticText}*`]
  for (const g of d.groups) {
    out.push('', `*${g.title}*`)
    for (const it of g.items) {
      for (const slot of slotsOf(it)) {
        out.push(`- ${serviceName(it, slot)}: ${whoOf(pick(d, it, slot))}`)
      }
    }
  }
  out.push('', `*${altarTitle}*`, ...altarRows(d).map(p => `- ${p.service ? `${p.service}: ` : ''}${whoOf(p)}`))
  return out.join('\n')
}

// ---- picture ----------------------------------------------------------------------------------

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

const WIDTH = 760 // wide enough to read on a phone screen once shared, tall as needed

/** A PNG of the schedule, drawn from clean HTML (never the live selects), light colours always. */
export async function massImage(d: MassSheetData, labels: { servant: string; served: string; service: string; altar: string }) {
  const { default: html2canvas } = await import('html2canvas-pro')
  await document.fonts.ready
  const cell = 'border:1px solid #000;padding:7px 10px;font-size:18px;line-height:1.35;'
  const rowsHtml = d.groups
    .map(g => {
      const f = groupFill(g)
      const title = `<tr><td colspan="3" style="${cell}background:#${f.hex};text-align:center;font-weight:700;">${esc(g.title)}</td></tr>`
      const lines = g.items
        .flatMap(it =>
          slotsOf(it).map(slot => {
            const { cls, child } = pick(d, it, slot)
            const tint = classColor(d.classes, cls?.id)?.hex
            return `<tr><td style="${cell}${tint ? `background:#${tint};` : ''}">${esc(cls?.name)}</td><td style="${cell}">${esc(child?.name)}</td><td style="${cell}font-weight:600;">${esc(serviceName(it, slot))}</td></tr>`
          }),
        )
        .join('')
      return title + lines
    })
    .join('')

  // الولاد اللى هتقف على المذبح: a table of its own below, الخادم and المخدوم only
  const altarHtml = `
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:16px;">
      <colgroup><col style="width:36%"><col style="width:28%"><col style="width:36%"></colgroup>
      <thead>
        <tr><td colspan="3" style="${cell}background:#${ALTAR_FILL};text-align:center;font-weight:700;">${esc(labels.altar)}</td></tr>
        <tr>${[labels.servant, labels.served, labels.service].map(h => `<td style="${cell}background:#000;color:#fff;font-weight:700;text-align:center;">${esc(h)}</td>`).join('')}</tr>
      </thead>
      <tbody>${altarRows(d)
        .map(({ cls, child, service }) => {
          const tint = classColor(d.classes, cls?.id)?.hex
          return `<tr><td style="${cell}${tint ? `background:#${tint};` : ''}">${esc(cls?.name)}</td><td style="${cell}">${esc(child?.name)}</td><td style="${cell}font-weight:600;">${esc(service)}</td></tr>`
        })
        .join('')}</tbody>
    </table>`

  const host = document.createElement('div')
  host.setAttribute('dir', 'rtl')
  host.style.cssText = `position:fixed;top:0;left:-20000px;width:${WIDTH}px;background:#fff;color:#000;font-family:"Cairo Variable",sans-serif;padding:16px;box-sizing:border-box;`
  host.innerHTML = `
    <div style="text-align:center;font-size:24px;font-weight:700;margin-bottom:12px;">القداس - ${esc(d.dateText)} - ${esc(d.copticText)}</div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
      <colgroup><col style="width:36%"><col style="width:28%"><col style="width:36%"></colgroup>
      <thead><tr>${[labels.servant, labels.served, labels.service].map(h => `<td style="${cell}background:#000;color:#fff;font-weight:700;text-align:center;">${esc(h)}</td>`).join('')}</tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>${altarHtml}`
  document.body.appendChild(host)
  try {
    const canvas = await html2canvas(host, { scale: 2, backgroundColor: '#ffffff', logging: false })
    const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/png'))
    if (!blob) throw new Error('image')
    await download(blob, `قداس ${d.dateText}.png`)
  } finally {
    host.remove()
  }
}

// ---- who does what ----------------------------------------------------------------------------

/** One line of the schedule with someone picked: the service, its group, and who. */
export type Duty = { service: string; group: string; classId: string | null; childId: string | null; long?: boolean }

/**
 * Every line with a servant or a child picked, in the schedule's order, the altar last. A service
 * name used in more than one group carries its group's title, so the two can be told apart.
 */
export function duties(d: Pick<MassSheetData, 'groups' | 'rows' | 'children'>, altarDuty: string): Duty[] {
  const out: Duty[] = []
  const add = (service: string, group: string, key: string, long?: boolean) => {
    const a = d.rows[key]
    if (!a?.class_id && !a?.child_id) return
    const childClass = d.children.find(c => c.id === a.child_id)?.class_id ?? null
    out.push({ service, group, classId: a.class_id ?? childClass, childId: a.child_id, long })
  }
  for (const g of d.groups) for (const it of g.items) for (const slot of slotsOf(it)) add(serviceName(it, slot), g.title, `${it.key}#${slot}`, it.long)
  for (let slot = 1; slot <= altarLast(d.rows); slot++) add(altarDuty, '', `${ALTAR}#${slot}`)
  // whoever holds القارورة / ابريق المياه / الشورية also stands at the altar (once each)
  const has = new Set(out.filter(x => x.service === altarDuty).map(x => `${x.childId ?? ''}|${x.classId ?? ''}`))
  for (const h of altarHolders(d.groups, d.rows, d.children)) {
    if (!h.classId && !h.childId) continue
    const id = `${h.childId ?? ''}|${h.classId ?? ''}`
    if (has.has(id)) continue
    has.add(id)
    out.push({ service: altarDuty, group: '', classId: h.classId, childId: h.childId })
  }
  const seen = new Map<string, Set<string>>()
  for (const x of out) seen.set(x.service, (seen.get(x.service) ?? new Set()).add(x.group))
  return out.map(x => ((seen.get(x.service)?.size ?? 0) > 1 && x.group ? { ...x, service: `${x.service} (${oneLine(x.group)})` } : x))
}

/**
 * For the servant of one class: each of its children and what they do, in WhatsApp formatting,
 * then the lines of the class that have no child yet.
 */
export function servantText(d: MassSheetData, classId: string, words: { altarDuty: string; noChild: string }): string {
  const mine = duties(d, words.altarDuty).filter(x => x.classId === classId)
  const cls = d.classes.find(c => c.id === classId)
  // whoever reads (القراءات) gets the Coptic date of the mass beside the service
  const readingsTitles = new Set(d.groups.filter(g => g.key === 'readings' || g.kind === 'readings').map(g => g.title))
  const line = (x: { service: string; group: string }) => `- ${x.service}${readingsTitles.has(x.group) && !/دورة|اوشية|أوشية|انصوفيا/.test(x.service) ?` (${d.copticText})` : ''}`
  const out = [`*القداس*`, `*${d.dateText}*`, `*${d.copticText}*`, `*${cls?.name ?? ''}*`]
  for (const child of d.children.filter(c => mine.some(x => x.childId === c.id))) {
    out.push('', `*${child.name}*`, ...mine.filter(x => x.childId === child.id).map(line))
  }
  const open = mine.filter(x => !x.childId)
  if (open.length) out.push('', `*${words.noChild}*`, ...open.map(line))
  return out.join('\n')
}
