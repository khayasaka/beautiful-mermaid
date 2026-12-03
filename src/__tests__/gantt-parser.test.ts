import { describe, it, expect } from 'bun:test'
import { parseGanttDiagram } from '../gantt/parser.ts'
import { addDuration, formatAxis, parseDate, parseDuration, parseExcludes, skipExcluded } from '../gantt/dates.ts'

const preprocess = (text: string): string[] =>
  text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))

const utc = (text: string): number => Date.parse(`${text}Z`)
const iso = (ms: number): string => new Date(ms).toISOString().replace('.000Z', '')

/** Each task as [id, start, end, renderEnd] in ISO form, for short expectations. */
const spans = (text: string): [string, string, string, string][] =>
  parseGanttDiagram(preprocess(text)).sections.flatMap(s =>
    s.tasks.map(t => [t.id, iso(t.start), iso(t.end), iso(t.renderEnd)] as [string, string, string, string]),
  )

describe('parseDate', () => {
  it('reads the default format strictly', () => {
    expect(parseDate('2014-01-06', 'YYYY-MM-DD')).toBe(utc('2014-01-06T00:00:00'))
    expect(parseDate('2014-1-6', 'YYYY-MM-DD')).toBeUndefined()
    expect(parseDate('2014-02-30', 'YYYY-MM-DD')).toBeUndefined()
    expect(parseDate('2014-13-01', 'YYYY-MM-DD')).toBeUndefined()
  })

  it('reads other orders, times and timestamps', () => {
    expect(parseDate('10-02-2025', 'DD-MM-YYYY')).toBe(utc('2025-02-10T00:00:00'))
    expect(parseDate('2025-02-10 09:30', 'YYYY-MM-DD HH:mm')).toBe(utc('2025-02-10T09:30:00'))
    expect(parseDate('1410715640', 'X')).toBe(1410715640000)
    expect(parseDate('1410715640579', 'x')).toBe(1410715640579)
    expect(parseDate('99', 'YY')).toBe(utc('1999-01-01T00:00:00'))
    // A bracketed run is literal text
    expect(parseDate('[2020] 3', '[[]YYYY] M')).toBe(utc('2020-03-01T00:00:00'))
  })

  it('takes 1970-01-01 for the parts a time-only format leaves out', () => {
    expect(parseDate('17:49', 'HH:mm')).toBe(utc('1970-01-01T17:49:00'))
  })

  it('refuses formats with tokens it does not read', () => {
    expect(parseDate('January 2020', 'MMMM YYYY')).toBeUndefined()
    expect(parseDate('2020 Q1', 'YYYY [Q]Q')).toBeUndefined()
  })
})

describe('durations', () => {
  it('reads Mermaid duration tokens and nothing else', () => {
    expect(parseDuration('3d')).toEqual({ value: 3, unit: 'd' })
    expect(parseDuration('500ms')).toEqual({ value: 500, unit: 'ms' })
    expect(parseDuration('1.5w')).toEqual({ value: 1.5, unit: 'w' })
    expect(parseDuration('1M')).toEqual({ value: 1, unit: 'M' })
    expect(parseDuration('3dX')).toBeUndefined()
    expect(parseDuration('d')).toBeUndefined()
  })

  it('adds them as dayjs does', () => {
    const start = utc('2024-01-31T00:00:00')
    expect(iso(addDuration(start, { value: 20, unit: 'h' }))).toBe('2024-01-31T20:00:00')
    // Days and weeks round to whole days
    expect(iso(addDuration(start, { value: 1.5, unit: 'd' }))).toBe('2024-02-02T00:00:00')
    expect(iso(addDuration(start, { value: 1.5, unit: 'w' }))).toBe('2024-02-11T00:00:00')
    // A month keeps the day, or the month's last day
    expect(iso(addDuration(start, { value: 1, unit: 'M' }))).toBe('2024-02-29T00:00:00')
    expect(iso(addDuration(utc('2024-02-29T00:00:00'), { value: 1, unit: 'y' }))).toBe('2025-02-28T00:00:00')
  })
})

describe('excludes', () => {
  it('reads weekends, weekday names and dates in the dateFormat', () => {
    const excludes = parseExcludes(['weekends', 'Wednesday', '10-02-2025', 'nonsense'], 'DD-MM-YYYY')
    expect(excludes.weekdays).toEqual([0, 3, 6])
    expect(excludes.dates).toEqual([utc('2025-02-10T00:00:00')])
  })

  it('stretches a task over excluded days and stops the bar before the last ones', () => {
    const weekends = parseExcludes(['weekends'], 'YYYY-MM-DD')
    // Friday + 1d ends on Saturday: pushed to Monday, drawn to Saturday
    const friday = utc('2024-01-05T00:00:00')
    const one = skipExcluded(friday, friday + 86_400_000, weekends)
    expect([iso(one.end), iso(one.renderEnd)]).toEqual(['2024-01-08T00:00:00', '2024-01-06T00:00:00'])
    // Friday + 3d spans a weekend: three working days end on Wednesday
    const three = skipExcluded(friday, friday + 3 * 86_400_000, weekends)
    expect([iso(three.end), iso(three.renderEnd)]).toEqual(['2024-01-10T00:00:00', '2024-01-10T00:00:00'])
  })
})

describe('formatAxis', () => {
  const ms = utc('2024-03-05T07:08:09')
  it('writes d3 directives', () => {
    expect(formatAxis(ms, '%Y-%m-%d')).toBe('2024-03-05')
    expect(formatAxis(ms, '%b %e, %y')).toBe('Mar  5, 24')
    expect(formatAxis(ms, '%A %B %-d')).toBe('Tuesday March 5')
    expect(formatAxis(ms, '%H:%M:%S %j %%')).toBe('07:08:09 065 %')
    expect(formatAxis(ms, '%Q')).toBe('%Q')
  })
})

describe('parseGanttDiagram', () => {
  it('reads the title, formats and sections', () => {
    const d = parseGanttDiagram(preprocess(`
      gantt
        title A Gantt Diagram
        dateFormat YYYY-MM-DD
        axisFormat %m/%d
        section Section
          A task :a1, 2014-01-01, 30d
        section Another
          Task in Another :2014-01-12, 12d
    `))
    expect(d.title).toBe('A Gantt Diagram')
    expect(d.axisFormat).toBe('%m/%d')
    expect(d.sections.map(s => [s.name, s.tasks.map(t => t.name)])).toEqual([
      ['Section', ['A task']],
      ['Another', ['Task in Another']],
    ])
  })

  it('works out after and until as in the Mermaid docs', () => {
    expect(spans(`
      gantt
        apple :a, 2017-07-20, 1w
        banana :crit, b, 2017-07-23, 1d
        cherry :active, c, after b a, 1d
        kiwi   :d, 2017-07-20, until b c
    `)).toEqual([
      ['a', '2017-07-20T00:00:00', '2017-07-27T00:00:00', '2017-07-27T00:00:00'],
      ['b', '2017-07-23T00:00:00', '2017-07-24T00:00:00', '2017-07-24T00:00:00'],
      ['c', '2017-07-27T00:00:00', '2017-07-28T00:00:00', '2017-07-28T00:00:00'],
      ['d', '2017-07-20T00:00:00', '2017-07-23T00:00:00', '2017-07-23T00:00:00'],
    ])
  })

  it('reads tags, ids and the three metadata shapes', () => {
    const d = parseGanttDiagram(preprocess(`
      gantt
        Completed task :done, des1, 2014-01-06, 2014-01-08
        Active task :active, des2, 2014-01-09, 3d
        Future task :des3, after des2, 5d
        Crit milestone :crit, milestone, 2014-01-25, 0d
        Next :2d
    `))
    const tasks = d.sections[0]!.tasks
    expect(tasks.map(t => [t.id, t.tags])).toEqual([
      ['des1', ['done']],
      ['des2', ['active']],
      ['des3', []],
      ['task4', ['crit', 'milestone']],
      ['task5', []],
    ])
    expect(iso(tasks[2]!.start)).toBe('2014-01-12T00:00:00')
    // A task with only a length starts where the one before ends
    expect(iso(tasks[4]!.start)).toBe('2014-01-25T00:00:00')
    expect(iso(tasks[4]!.end)).toBe('2014-01-27T00:00:00')
    // Tasks before any section go in one with no name
    expect(d.sections[0]!.name).toBe('')
  })

  it('refers to tasks written later', () => {
    expect(spans(`
      gantt
        second :b, after a, 1d
        first  :a, 2024-01-01, 2d
    `).map(([id, start]) => [id, start])).toEqual([
      ['b', '2024-01-03T00:00:00'],
      ['a', '2024-01-01T00:00:00'],
    ])
  })

  it('stretches lengths over excluded days, but not end dates', () => {
    expect(spans(`
      gantt
        excludes weekends
        friday task :a, 2024-01-05, 1d
        next        :2d
        fixed       :2024-01-05, 2024-01-08
    `)).toEqual([
      ['a', '2024-01-05T00:00:00', '2024-01-08T00:00:00', '2024-01-06T00:00:00'],
      ['task2', '2024-01-08T00:00:00', '2024-01-10T00:00:00', '2024-01-10T00:00:00'],
      ['task3', '2024-01-05T00:00:00', '2024-01-08T00:00:00', '2024-01-08T00:00:00'],
    ])
  })

  it('adds up excludes lines and reads dates in the dateFormat', () => {
    const d = parseGanttDiagram(preprocess(`
      gantt
        dateFormat DD-MM-YYYY
        excludes weekends
        %% holidays
        excludes 10-02-2025 11-02-2025
        task :01-02-2025, 1d
    `))
    expect(d.excludes.weekdays).toEqual([0, 6])
    expect(d.excludes.dates.map(iso)).toEqual(['2025-02-10T00:00:00', '2025-02-11T00:00:00'])
  })

  it('reads time-only charts', () => {
    expect(spans(`
      gantt
        dateFormat HH:mm
        axisFormat %H:%M
        Initial milestone : milestone, m1, 17:49, 2m
        Task A : 10m
    `)).toEqual([
      ['m1', '1970-01-01T17:49:00', '1970-01-01T17:51:00', '1970-01-01T17:51:00'],
      ['task2', '1970-01-01T17:51:00', '1970-01-01T18:01:00', '1970-01-01T18:01:00'],
    ])
  })

  it('gives a duration it cannot read no length', () => {
    expect(spans('gantt\n  odd :2024-01-01, 3dX')[0]!.slice(1, 3)).toEqual([
      '2024-01-01T00:00:00',
      '2024-01-01T00:00:00',
    ])
  })

  it('leaves out what it does not draw', () => {
    const d = parseGanttDiagram(preprocess(`
      gantt
        accTitle: Title: with a colon
        accDescr {
          A description : that looks like a task
        }
        todayMarker off
        tickInterval 1week
        weekday monday
        click a href "https://example.com"
        Weekday review :a, 2024-01-01, 1d
        Deadline :vert, v1, 2024-01-03, 0d
    `))
    expect(d.sections.flatMap(s => s.tasks.map(t => t.name))).toEqual(['Weekday review'])
  })

  it('reads keywords in any case', () => {
    const d = parseGanttDiagram(preprocess('gantt\n  DATEFORMAT DD/MM/YYYY\n  Section S\n  t :01/02/2024, 1d'))
    expect(d.dateFormat).toBe('DD/MM/YYYY')
    expect(d.sections[0]!.name).toBe('S')
  })

  it('throws where Mermaid would fall back on today, or on a date it cannot read', () => {
    expect(() => parseGanttDiagram(preprocess('gantt\n  t :a, after nowhere, 1d'))).toThrow('refers to no task "nowhere"')
    expect(() => parseGanttDiagram(preprocess('gantt\n  t :3d'))).toThrow('needs a start')
    expect(() => parseGanttDiagram(preprocess('gantt\n  t :2024-13-01, 1d'))).toThrow('cannot read the date')
    expect(() => parseGanttDiagram(preprocess('gantt\n  a :a, after b, 1d\n  b :b, after a, 1d'))).toThrow('depends on itself')
  })
})

describe('parseGanttDiagram – ticks and markers', () => {
  it('reads tickInterval and weekday, and leaves out a tickInterval Mermaid does not take', () => {
    const d = parseGanttDiagram(preprocess('gantt\n  tickInterval 2week\n  weekday wednesday\n  t :2024-01-01, 1d'))
    expect(d.tickInterval).toEqual({ count: 2, unit: 'week' })
    expect(d.weekStart).toBe(3)
    const odd = parseGanttDiagram(preprocess('gantt\n  tickInterval 1decade\n  t :2024-01-01, 1d'))
    expect(odd.tickInterval).toBeUndefined()
    // Weeks start on Mondays when weekday is left out
    expect(odd.weekStart).toBe(1)
  })

  it('reads a task whose name starts with weekday or tickInterval as a task', () => {
    const d = parseGanttDiagram(preprocess('gantt\n  weekday review :2024-01-01, 1d\n  tickInterval check :1d'))
    expect(d.sections[0]!.tasks.map(t => t.name)).toEqual(['weekday review', 'tickInterval check'])
  })

  it('turns vert tasks into markers that stay in the order of tasks, as in the Mermaid docs', () => {
    const d = parseGanttDiagram(preprocess(`
      gantt
        dateFormat HH:mm
        axisFormat %H:%M
        Initial vert : vert, v1, 17:30, 2m
        Task A : 3m
        Task B : 8m
        Final vert : vert, v2, 17:58, 4m
    `))
    expect(d.markers.map(m => [m.id, m.name, iso(m.at)])).toEqual([
      ['v1', 'Initial vert', '1970-01-01T17:30:00'],
      ['v2', 'Final vert', '1970-01-01T17:58:00'],
    ])
    // Task A starts where the marker before it ends
    const tasks = d.sections[0]!.tasks
    expect(tasks.map(t => [t.name, iso(t.start), iso(t.end)])).toEqual([
      ['Task A', '1970-01-01T17:32:00', '1970-01-01T17:35:00'],
      ['Task B', '1970-01-01T17:35:00', '1970-01-01T17:43:00'],
    ])
    expect(d.sections).toHaveLength(1)
  })

  it('lets a task refer to a marker', () => {
    const d = parseGanttDiagram(preprocess('gantt\n  section S\n  Kickoff :vert, k, 2024-01-03, 0d\n  Work :after k, 2d'))
    expect(iso(d.sections[0]!.tasks[0]!.start)).toBe('2024-01-03T00:00:00')
  })
})

describe('formatAxis – the rest of the directives', () => {
  // Tuesday, the 65th day of 2024 (a year that began on a Monday)
  const ms = utc('2024-03-05T07:08:09')
  it('writes weeks of the year, weekday numbers and 12-hour times', () => {
    expect(formatAxis(ms, '%U %W %w')).toBe('09 10 2')
    expect(formatAxis(ms, '%I %p')).toBe('07 AM')
    expect(formatAxis(utc('2024-03-05T00:30:00'), '%I %p')).toBe('12 AM')
    expect(formatAxis(utc('2024-03-05T15:00:00'), '%-I %p')).toBe('3 PM')
    // A Sunday before the year's first Monday is in week 00 of %W, week 01 of %U
    expect(formatAxis(utc('2023-01-01T00:00:00'), '%U %W')).toBe('01 00')
  })

  it('writes %c, %x, %X and %Z as the Mermaid docs give them', () => {
    expect(formatAxis(ms, '%c')).toBe('Tue Mar  5 07:08:09 2024')
    expect(formatAxis(ms, '%x')).toBe('03/05/2024')
    expect(formatAxis(ms, '%X')).toBe('07:08:09')
    expect(formatAxis(ms, '%Z')).toBe('+0000')
  })
})
