import type { GanttExcludes } from './types.ts'

// ============================================================================
// Gantt dates
//
// A small stand-in for the parts of dayjs and d3-time-format that Mermaid's
// gantt uses, so the renderer needs no date library. Every value is UTC
// milliseconds: a chart draws the same wherever it is drawn. Mermaid reads
// dates in local time; the times between dates come out the same, except
// across a change of daylight saving time.
// ============================================================================

export const DAY_MS = 86_400_000

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** The UTC midnight that starts the day holding `ms`. */
export function startOfDay(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS
}

// ----------------------------------------------------------------------------
// dateFormat (dayjs tokens)
// ----------------------------------------------------------------------------

// Every dayjs token, longest first, so `MMM` is not read as `MM` and `M`.
// A bracketed run is literal text.
const DAYJS_TOKEN = /\[[^\]]*\]|YYYY|MMMM|MMM|DDDD|DDD|SSS|SS|Do|YY|MM|DD|HH|hh|mm|ss|ZZ|M|D|H|h|m|s|S|Q|X|x|A|a|Z|./g

// The tokens read here and the digits each takes. The others (month names,
// quarters, day of year, 12-hour times, fractions, offsets) make the format
// unsupported.
const NUMBER_TOKENS: Record<string, string> = {
  YYYY: '(\\d{4})',
  YY: '(\\d{2})',
  MM: '(\\d{2})',
  M: '(\\d{1,2})',
  DD: '(\\d{2})',
  D: '(\\d{1,2})',
  HH: '(\\d{2})',
  H: '(\\d{1,2})',
  mm: '(\\d{2})',
  m: '(\\d{1,2})',
  ss: '(\\d{2})',
  s: '(\\d{1,2})',
  X: '(-?\\d+(?:\\.\\d+)?)',
  x: '(-?\\d+)',
}
const UNSUPPORTED = new Set(['MMMM', 'MMM', 'DDDD', 'DDD', 'SSS', 'SS', 'S', 'Do', 'hh', 'h', 'ZZ', 'Z', 'Q', 'A', 'a'])

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Reads `text` written in the dayjs `format`, strictly: the whole text, with
 * the digits each token takes and a real date. Parts the format leaves out
 * default to 1970-01-01 00:00:00, where dayjs takes today: a chart then draws
 * the same on any day. Undefined when the text doesn't match or the format
 * uses a token this doesn't read.
 */
export function parseDate(text: string, format: string): number | undefined {
  const tokens = format.trim().match(DAYJS_TOKEN) ?? []
  const fields: string[] = []
  let pattern = ''
  for (const token of tokens) {
    if (token.startsWith('[')) {
      pattern += escapeRegExp(token.slice(1, -1))
    } else if (token in NUMBER_TOKENS) {
      pattern += NUMBER_TOKENS[token]
      fields.push(token)
    } else if (UNSUPPORTED.has(token)) {
      return undefined
    } else {
      pattern += escapeRegExp(token)
    }
  }
  const match = new RegExp(`^${pattern}$`).exec(text.trim())
  if (!match) return undefined

  let year = 1970
  let month = 1
  let day = 1
  let hour = 0
  let minute = 0
  let second = 0
  for (const [i, token] of fields.entries()) {
    const value = match[i + 1]!
    switch (token) {
      case 'X': return Math.round(Number(value) * 1000)
      case 'x': return Number(value)
      case 'YYYY': year = Number(value); break
      // As dayjs reads a two-digit year
      case 'YY': year = Number(value) + (Number(value) > 68 ? 1900 : 2000); break
      case 'MM': case 'M': month = Number(value); break
      case 'DD': case 'D': day = Number(value); break
      case 'HH': case 'H': hour = Number(value); break
      case 'mm': case 'm': minute = Number(value); break
      case 'ss': case 's': second = Number(value); break
    }
  }
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return undefined
  const ms = Date.UTC(year, month - 1, day, hour, minute, second)
  // A day past the month's end (2023-02-30) rolls into the next month: refuse it
  if (new Date(ms).getUTCDate() !== day) return undefined
  return ms
}

// ----------------------------------------------------------------------------
// Durations
// ----------------------------------------------------------------------------

export type DurationUnit = 'ms' | 's' | 'm' | 'h' | 'd' | 'w' | 'M' | 'y'

export interface Duration {
  value: number
  unit: DurationUnit
}

/** Reads a duration such as `3d`, `1.5w` or `500ms`; undefined for anything else, `3dX` included. */
export function parseDuration(text: string): Duration | undefined {
  const match = /^(\d+(?:\.\d+)?)(ms|[smhdwMy])$/.exec(text.trim())
  if (!match) return undefined
  return { value: Number(match[1]), unit: match[2] as DurationUnit }
}

const EXACT_MS: Partial<Record<DurationUnit, number>> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

/**
 * Adds a duration as dayjs's `add(value, unit)` does: times exactly, days and
 * weeks rounded to whole days, months and years cut to whole ones, a day past
 * the new month's end moved back to its last day (Jan 31 + 1M is Feb 28 or 29).
 */
export function addDuration(ms: number, { value, unit }: Duration): number {
  const exact = EXACT_MS[unit]
  if (exact !== undefined) return ms + value * exact
  if (unit === 'd' || unit === 'w') return ms + Math.round(value * (unit === 'w' ? 7 : 1)) * DAY_MS

  const months = Math.trunc(value) * (unit === 'y' ? 12 : 1)
  const date = new Date(ms)
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return Date.UTC(
    first.getUTCFullYear(),
    first.getUTCMonth(),
    Math.min(date.getUTCDate(), lastDay),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  )
}

// ----------------------------------------------------------------------------
// excludes
// ----------------------------------------------------------------------------

/**
 * Reads the words of `excludes` lines: `weekends` (Saturday and Sunday),
 * weekday names, and dates written in `dateFormat`. A word that is none of
 * these is left out: Mermaid compares each day against the words, so such a
 * word matches no day there either.
 */
export function parseExcludes(words: string[], dateFormat: string): GanttExcludes {
  const weekdays = new Set<number>()
  const dates = new Set<number>()
  for (const word of words) {
    const lower = word.toLowerCase()
    if (lower === 'weekends') {
      weekdays.add(0)
      weekdays.add(6)
      continue
    }
    const weekday = WEEKDAYS.findIndex(name => name.toLowerCase() === lower)
    if (weekday >= 0) {
      weekdays.add(weekday)
      continue
    }
    const date = parseDate(word, dateFormat)
    if (date !== undefined) dates.add(startOfDay(date))
  }
  return { weekdays: [...weekdays].sort(), dates: [...dates].sort((a, b) => a - b) }
}

/** Whether the day holding `ms` is one `excludes` leaves out. */
export function isExcluded(ms: number, excludes: GanttExcludes): boolean {
  return excludes.weekdays.includes(new Date(ms).getUTCDay()) || excludes.dates.includes(startOfDay(ms))
}

/**
 * Moves a task's end past the excluded days it spans, as Mermaid does for a
 * task whose end comes from a duration: each excluded day from the day after
 * the start through the end adds a day. `renderEnd` is where the bar is
 * drawn to: the end before the excluded days that came last.
 */
export function skipExcluded(start: number, end: number, excludes: GanttExcludes): { end: number; renderEnd: number } {
  if (excludes.weekdays.length === 0 && excludes.dates.length === 0) return { end, renderEnd: end }
  let renderEnd = end
  let excluded = false
  for (let day = start + DAY_MS; day <= end; day += DAY_MS) {
    if (!excluded) renderEnd = end
    excluded = isExcluded(day, excludes)
    if (excluded) end += DAY_MS
  }
  return { end, renderEnd }
}

// ----------------------------------------------------------------------------
// axisFormat (d3-time-format directives)
// ----------------------------------------------------------------------------

const pad = (n: number, width: number, fill: string): string => String(n).padStart(width, fill)

/**
 * Writes `ms` in the d3 `format`, for the directives in Mermaid's gantt docs:
 * `%a %A %b %B %c %d %e %H %I %j %L %m %M %p %S %U %w %W %x %X %y %Y %Z %%`,
 * the numbers taking d3's `-` (no padding), `_` (spaces) or `0` (zeros)
 * modifier. `%c`, `%x` and `%X` are written as the docs give them
 * (`%a %b %e %H:%M:%S %Y`, `%m/%d/%Y`, `%H:%M:%S`), and `%Z` is `+0000`, as
 * times are UTC. Any other directive is written as it stands.
 */
export function formatAxis(ms: number, format: string): string {
  const date = new Date(ms)
  const yearDay = (startOfDay(ms) - Date.UTC(date.getUTCFullYear(), 0, 1)) / DAY_MS
  const weekday = date.getUTCDay()
  return format.replace(/%([-_0]?)(.)/g, (whole, modifier: string, directive: string) => {
    const number = (n: number, width: number, fill: string): string => {
      if (modifier === '-') return String(n)
      return pad(n, width, modifier === '_' ? ' ' : modifier === '0' ? '0' : fill)
    }
    switch (directive) {
      case 'Y': return String(date.getUTCFullYear())
      case 'y': return number(date.getUTCFullYear() % 100, 2, '0')
      case 'm': return number(date.getUTCMonth() + 1, 2, '0')
      case 'd': return number(date.getUTCDate(), 2, '0')
      case 'e': return number(date.getUTCDate(), 2, ' ')
      case 'b': return MONTHS[date.getUTCMonth()]!.slice(0, 3)
      case 'B': return MONTHS[date.getUTCMonth()]!
      case 'a': return WEEKDAYS[weekday]!.slice(0, 3)
      case 'A': return WEEKDAYS[weekday]!
      case 'H': return number(date.getUTCHours(), 2, '0')
      case 'M': return number(date.getUTCMinutes(), 2, '0')
      case 'S': return number(date.getUTCSeconds(), 2, '0')
      case 'L': return number(date.getUTCMilliseconds(), 3, '0')
      case 'j': return number(yearDay + 1, 3, '0')
      case 'I': return number(date.getUTCHours() % 12 || 12, 2, '0')
      case 'p': return date.getUTCHours() < 12 ? 'AM' : 'PM'
      case 'w': return String(weekday)
      // Week of the year: the weeks begun by a Sunday (%U) or a Monday (%W) so
      // far, as d3 counts them; the days before the first one are week 00
      case 'U': return number(Math.floor((yearDay + 7 - weekday) / 7), 2, '0')
      case 'W': return number(Math.floor((yearDay + 7 - ((weekday + 6) % 7)) / 7), 2, '0')
      case 'c': return formatAxis(ms, '%a %b %e %H:%M:%S %Y')
      case 'x': return formatAxis(ms, '%m/%d/%Y')
      case 'X': return formatAxis(ms, '%H:%M:%S')
      case 'Z': return '+0000'
      case '%': return '%'
      default: return whole
    }
  })
}
