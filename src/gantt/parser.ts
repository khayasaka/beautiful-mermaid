import type { GanttDiagram, GanttMarker, GanttSection, GanttTag, GanttTask, GanttTickUnit } from './types.ts'
import { addDuration, parseDate, parseDuration, parseExcludes, skipExcluded } from './dates.ts'

// ============================================================================
// Gantt parser
//
// Supported syntax (a subset of Mermaid's):
//   gantt
//   title <text>
//   dateFormat <dayjs format>        — default YYYY-MM-DD
//   axisFormat <d3 format>           — default %Y-%m-%d
//   excludes <words>                 — weekends, weekday names, dates; lines add up
//   tickInterval <n><unit>           — 1day, 2week, 15minute…; another value is left out
//   weekday <name>                   — the day week ticks start on (Monday when left out)
//   section <name>
//   <task name> : [tags,] [id,] [start,] end
//       tags   done, active, crit, milestone, vert (first); a `vert` task is
//              a vertical marker at its start, not a row
//       start  a date, or `after <id> [<id>...]`: the latest end of those
//              tasks; left out, the end of the task before
//       end    a date, a duration (3d, 1.5w, 20h), or `until <id> [<id>...]`:
//              the earliest start of those tasks
//
// Read and left out: accTitle, accDescr, click, call, todayMarker, weekend,
// includes, inclusiveEndDates, topAxis, displayMode.
//
// Where Mermaid falls back on today (a reference to no task, a first task
// with no start), this throws instead, as it does for a date it can't read:
// a chart that drew differently each day would not match its cached picture.
// ============================================================================

const TAGS: ReadonlySet<string> = new Set(['done', 'active', 'crit', 'milestone'])

// `weekend` only as Mermaid writes it, so a task named "weekend plans" is still read
const IGNORED = /^(?:(?:accTitle|accDescr|click|call|todayMarker|includes|inclusiveEndDates|topAxis|displayMode)\b|weekend\s+(?:friday|saturday)$)/i

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

// `weekday` and `tickInterval` lines, written as Mermaid takes them. A line
// that only starts with the word, such as a task "weekday review : 1d", is a task
const WEEKDAY_LINE = /^weekday\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i
const TICK_INTERVAL_LINE = /^tickInterval\s+(\S+)$/i
// Mermaid's own pattern for a tick interval
const TICK_INTERVAL = /^([1-9][0-9]*)(millisecond|second|minute|hour|day|week|month)$/

/** A task as written, before its dates are worked out. */
interface RawTask {
  id: string
  name: string
  tags: GanttTag[]
  /** A date, `after <ids>`, or undefined for the end of the task before. */
  start: string | undefined
  /** A date, a duration, or `until <ids>`. */
  end: string
  /** The section a row goes in; none for a vertical marker. */
  section: GanttSection | undefined
  /** Index in the order written, for "the task before". */
  index: number
}

export function parseGanttDiagram(lines: string[]): GanttDiagram {
  let title: string | undefined
  let dateFormat = 'YYYY-MM-DD'
  let axisFormat = '%Y-%m-%d'
  const excludeWords: string[] = []
  let tickInterval: GanttDiagram['tickInterval']
  let weekStart = 1
  const sections: GanttSection[] = []
  const raw: RawTask[] = []
  let section: GanttSection | undefined
  let inAccDescr = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('%%')) continue

    // A multi-line accDescr { … } block
    if (inAccDescr) {
      if (line.includes('}')) inAccDescr = false
      continue
    }
    if (/^accDescr\s*\{/.test(line)) {
      inAccDescr = !line.includes('}')
      continue
    }

    if (/^gantt\b/i.test(line)) continue
    if (IGNORED.test(line)) continue

    const weekday = WEEKDAY_LINE.exec(line)
    if (weekday) {
      weekStart = WEEKDAYS.indexOf(weekday[1]!.toLowerCase())
      continue
    }
    const interval = TICK_INTERVAL_LINE.exec(line)
    if (interval) {
      // A value Mermaid doesn't take, such as 1decade, is left out, as Mermaid does
      const match = TICK_INTERVAL.exec(interval[1]!)
      if (match) tickInterval = { count: Number(match[1]), unit: match[2] as GanttTickUnit }
      continue
    }

    // Keywords are matched regardless of case, as in Mermaid's gantt lexer
    const keyword = /^(title|dateFormat|axisFormat|excludes|section)(?:\s+(.*))?$/i.exec(line)
    if (keyword) {
      const value = (keyword[2] ?? '').trim()
      switch (keyword[1]!.toLowerCase()) {
        case 'title': title = value; break
        case 'dateformat': dateFormat = value; break
        case 'axisformat': axisFormat = value; break
        case 'excludes': excludeWords.push(...value.split(/[\s,]+/).filter(Boolean)); break
        case 'section':
          section = { name: value, tasks: [] }
          sections.push(section)
          break
      }
      continue
    }

    const task = /^([^:]+?)\s*:\s*(.*)$/.exec(line)
    if (!task) throw new Error(`Gantt: cannot read line "${line}"`)
    const items = task[2]!.split(',').map(item => item.trim())
    const tags: GanttTag[] = []
    let isVert = false
    while (items.length > 0 && (TAGS.has(items[0]!) || items[0] === 'vert')) {
      const tag = items.shift()!
      if (tag === 'vert') isVert = true
      else tags.push(tag as GanttTag)
    }
    if (items.length === 0 || items.length > 3 || items.some(item => item === '')) {
      throw new Error(`Gantt: cannot read the task "${line}"`)
    }

    // A vertical marker takes no row, but stays in the order of tasks, so a
    // task after it with no start starts where it ends, as in Mermaid
    if (!section && !isVert) {
      section = { name: '', tasks: [] }
      sections.push(section)
    }
    const [id, start, end] =
      items.length === 3 ? [items[0]!, items[1], items[2]!]
      : items.length === 2 ? [undefined, items[0], items[1]!]
      : [undefined, undefined, items[0]!]
    raw.push({
      id: id ?? `task${raw.length + 1}`,
      name: task[1]!.trim(),
      tags,
      start,
      end,
      section: isVert ? undefined : section,
      index: raw.length,
    })
  }

  const excludes = parseExcludes(excludeWords, dateFormat)
  const byId = new Map(raw.map(task => [task.id, task]))
  const resolved = new Map<RawTask, GanttTask>()
  const resolving = new Set<RawTask>()

  const readDate = (text: string): number => {
    const ms = parseDate(text, dateFormat)
    if (ms === undefined) throw new Error(`Gantt: cannot read the date "${text}" as ${dateFormat}`)
    return ms
  }
  const referenced = (ids: string, from: RawTask): RawTask[] =>
    ids.split(/\s+/).filter(Boolean).map(id => {
      const task = byId.get(id)
      if (!task) throw new Error(`Gantt: the task "${from.name}" refers to no task "${id}"`)
      return task
    })

  // Works out a task's dates, and first those of the tasks it refers to:
  // `after` and `until` may name a task written later.
  const resolve = (task: RawTask): GanttTask => {
    const done = resolved.get(task)
    if (done) return done
    if (resolving.has(task)) throw new Error(`Gantt: the task "${task.name}" depends on itself`)
    resolving.add(task)

    let start: number
    if (task.start === undefined) {
      const before = raw[task.index - 1]
      if (!before) throw new Error(`Gantt: the first task "${task.name}" needs a start`)
      start = resolve(before).end
    } else {
      const after = /^after\s+(.+)$/.exec(task.start)
      start = after
        ? Math.max(...referenced(after[1]!, task).map(other => resolve(other).end))
        : readDate(task.start)
    }

    let end: number
    let renderEnd: number
    const until = /^until\s+(.+)$/.exec(task.end)
    const endDate = until ? undefined : parseDate(task.end, dateFormat)
    if (until) {
      end = renderEnd = Math.min(...referenced(until[1]!, task).map(other => resolve(other).start))
    } else if (endDate !== undefined) {
      end = renderEnd = endDate
    } else {
      // A duration Mermaid can't read gives the task no length
      const duration = parseDuration(task.end)
      const plain = duration ? addDuration(start, duration) : start
      // Only a length is stretched over excluded days, as in Mermaid
      ;({ end, renderEnd } = skipExcluded(start, plain, excludes))
    }

    const result: GanttTask = { id: task.id, name: task.name, tags: task.tags, start, end, renderEnd }
    resolving.delete(task)
    resolved.set(task, result)
    return result
  }

  const markers: GanttMarker[] = []
  for (const task of raw) {
    const done = resolve(task)
    if (task.section) task.section.tasks.push(done)
    else markers.push({ id: done.id, name: done.name, at: done.start })
  }

  return { title, dateFormat, axisFormat, excludes, tickInterval, weekStart, sections, markers }
}
