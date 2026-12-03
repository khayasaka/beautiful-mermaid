import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseGanttDiagram } from '../gantt/parser.ts'
import { layoutGanttDiagram } from '../gantt/layout.ts'

const PLAN = `gantt
  title Release plan
  dateFormat YYYY-MM-DD
  axisFormat %m/%d
  excludes weekends
  section Design
    Requirements :done, req, 2026-12-01, 3d
    Screens      :active, ui, after req, 4d
  section Build
    API          :crit, api, after ui, 5d
    Tests        :crit, active, test, after api, 3d
  section Release
    Go/no-go     :milestone, rel, after test, 0d`

const preprocess = (text: string): string[] =>
  text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))

const layout = (text: string) => layoutGanttDiagram(parseGanttDiagram(preprocess(text)))

describe('gantt – SVG rendering', () => {
  it('renders the title, sections and task names', async () => {
    const svg = await renderMermaid(PLAN)
    expect(svg).toContain('<svg')
    expect(svg).toContain('Release plan')
    for (const text of ['Design', 'Build', 'Release', 'Requirements', 'Screens', 'API', 'Tests', 'Go/no-go']) {
      expect(svg).toContain(text)
    }
  })

  it('gives each bar the class of its tags', async () => {
    const svg = await renderMermaid(PLAN)
    expect(svg).toContain('class="gantt-bar-done"')
    expect(svg).toContain('class="gantt-bar-active"')
    expect(svg).toContain('class="gantt-bar-crit"')
    expect(svg).toContain('class="gantt-bar-crit-active"')
  })

  it('groups each task by its section, with its own id', async () => {
    const svg = await renderMermaid(PLAN)
    expect(svg).toContain('<g class="gantt-task" data-id="section-0" data-task="req">')
    expect(svg).toContain('<g class="gantt-task" data-id="section-2" data-task="rel">')
  })

  it('writes a plain bar\'s colors as attributes, and only a plain bar\'s', async () => {
    const svg = await renderMermaid(PLAN)
    const plain = svg.split('data-task="rel"')[1]!.split('</g>')[0]!
    expect(plain).toContain('fill="var(--_node-fill)" stroke="var(--_node-stroke)"')
    const active = svg.split('data-task="ui"')[1]!.split('</g>')[0]!
    expect(active).not.toContain('var(--_node-fill)')
  })

  it('draws a milestone as a diamond', async () => {
    const svg = await renderMermaid(PLAN)
    const milestone = svg.split('data-task="rel"')[1]!.split('</g>')[0]!
    expect(milestone).toContain('<path d="M')
    expect(milestone).not.toContain('<rect')
  })

  it('shades excluded days and writes ticks in the axisFormat', async () => {
    const svg = await renderMermaid(PLAN)
    expect(svg).toContain('class="gantt-excluded"')
    expect(svg).toMatch(/class="gantt-tick-label">12\/\d\d</)
  })

  it('escapes text', async () => {
    const svg = await renderMermaid('gantt\n  A <b> & "c" :2024-01-01, 1d')
    expect(svg).toContain('A &lt;b&gt; &amp; &quot;c&quot;')
  })

  it('throws on a chart it cannot read, so the caller can show the code', async () => {
    await expect(renderMermaid('gantt\n  t :a, after nowhere, 1d')).rejects.toThrow('refers to no task')
  })
})

describe('gantt – layout', () => {
  it('places bars by time and rows by order', () => {
    const p = layout(`gantt
      first  :a, 2024-01-01, 2d
      second :b, after a, 2d`)
    const [a, b] = p.tasks
    expect(b!.y).toBeGreaterThan(a!.y)
    expect(b!.x).toBeCloseTo(a!.x + a!.width, 5)
    expect(b!.width).toBeCloseTo(a!.width, 5)
  })

  it('adds a heading row for a named section only', () => {
    const unnamed = layout('gantt\n  t :2024-01-01, 1d')
    const named = layout('gantt\n  section S\n  t :2024-01-01, 1d')
    expect(named.tasks[0]!.y - unnamed.tasks[0]!.y).toBe(26)
  })

  it('starts week ticks on Mondays', () => {
    const p = layout('gantt\n  axisFormat %a %d\n  t :2024-01-01, 8w')
    expect(p.ticks.length).toBeGreaterThan(1)
    expect(p.ticks.every(tick => tick.label.startsWith('Mon'))).toBe(true)
  })

  it('picks a finer interval for a shorter chart', () => {
    const p = layout('gantt\n  dateFormat HH:mm\n  axisFormat %H:%M\n  t :09:00, 30m')
    expect(p.ticks.map(tick => tick.label)).toEqual(['09:00', '09:05', '09:10', '09:15', '09:20', '09:25', '09:30'])
  })

  it('merges excluded days that touch', () => {
    const p = layout('gantt\n  excludes weekends\n  t :2024-01-01, 14d')
    // Two weekends inside two weeks, each one run of two days
    expect(p.excluded).toHaveLength(2)
  })

  it('gives a chart with no length a width', () => {
    const p = layout('gantt\n  m :milestone, 2024-01-01, 0d')
    expect(Number.isFinite(p.tasks[0]!.x)).toBe(true)
    expect(p.width).toBeGreaterThan(0)
  })

  it('places ticks at the tickInterval, leaving out labels that would run together', () => {
    const p = layout('gantt\n  tickInterval 1day\n  t :2024-01-01, 20d')
    expect(p.ticks).toHaveLength(21)
    const shown = p.ticks.filter(tick => tick.label)
    expect(shown.length).toBeGreaterThan(1)
    expect(shown.length).toBeLessThan(21)
    expect(shown[0]!.label).toBe('2024-01-01')
  })

  it('starts week ticks on the weekday given', () => {
    const p = layout('gantt\n  tickInterval 1week\n  weekday wednesday\n  axisFormat %a\n  t :2024-01-01, 6w')
    expect(p.ticks.length).toBeGreaterThan(1)
    expect(p.ticks.every(tick => tick.label === 'Wed')).toBe(true)
    const auto = layout('gantt\n  weekday sunday\n  axisFormat %a %d\n  t :2024-01-01, 8w')
    expect(auto.ticks.every(tick => tick.label.startsWith('Sun'))).toBe(true)
  })

  it('picks ticks to fit when the tickInterval gives far too many', () => {
    const p = layout('gantt\n  tickInterval 1millisecond\n  t :2024-01-01, 1y')
    expect(p.ticks.length).toBeLessThan(20)
    expect(p.ticks.every(tick => tick.label)).toBe(true)
  })

  it('places markers by time, with a row for their names above the chart', () => {
    const plain = layout('gantt\n  t :2024-01-01, 4d')
    const marked = layout('gantt\n  t :2024-01-01, 4d\n  Mid :vert, 2024-01-03, 0d')
    expect(marked.markers).toHaveLength(1)
    expect(marked.markers[0]!.x).toBeCloseTo((marked.tasks[0]!.x * 2 + marked.tasks[0]!.width) / 2, 5)
    expect(marked.chart.y - plain.chart.y).toBe(22)
    expect(marked.markerLabelY).toBeLessThan(marked.chart.y)
  })

  it('widens the chart for a label centered near its right end', () => {
    const narrow = layout('gantt\n  axisFormat %d\n  tickInterval 1day\n  t :2024-01-01, 4d')
    const wide = layout('gantt\n  axisFormat %Y-%m-%d %A\n  tickInterval 1day\n  t :2024-01-01, 4d')
    expect(wide.width).toBeGreaterThan(narrow.width)
    expect(narrow.width).toBe(narrow.chart.x + narrow.chart.width + 24)
  })
})

describe('gantt – vertical markers in SVG', () => {
  it('draws a line and the name, after the bars', async () => {
    const svg = await renderMermaid('gantt\n  t :2024-01-01, 4d\n  Deadline :vert, 2024-01-03, 0d')
    expect(svg).toContain('class="gantt-marker"')
    expect(svg).toContain('class="gantt-marker-label">Deadline<')
    expect(svg.indexOf('class="gantt-marker"')).toBeGreaterThan(svg.lastIndexOf('class="gantt-task"'))
  })
})
