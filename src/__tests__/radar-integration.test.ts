import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseRadarDiagram } from '../radar/parser.ts'
import { layoutRadarDiagram, RADAR } from '../radar/layout.ts'
import { closedRoundCurve } from '../radar/renderer.ts'

const SCORES = `radar-beta
  title Scores
  axis a["Speed"], b["Cost"], c["Safety"], d["Ease"]
  curve x["Plan A"]{4, 1, 5, 2}
  curve y["Plan B"]{2, 3, 4, 4}
  max 5`

const layout = (text: string) => layoutRadarDiagram(parseRadarDiagram(text))
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.01)

describe('radar – SVG rendering', () => {
  it('renders the title, the axis labels, the legend and a group per curve', async () => {
    const svg = await renderMermaid(SCORES)
    for (const label of ['Scores', 'Speed', 'Cost', 'Safety', 'Ease', 'Plan A', 'Plan B']) expect(svg).toContain(`>${label}<`)
    // Each curve's fill, outline and legend swatch share its group id, so box colors give them one color
    expect((svg.match(/<g class="radar-curve" data-id="curve-0">/g) ?? []).length).toBe(3)
    expect((svg.match(/<g class="radar-curve" data-id="curve-1">/g) ?? []).length).toBe(3)
    expect(svg).toContain('fill="var(--_node-fill)" fill-opacity="0.5" stroke="none"')
    expect(svg).toContain('fill="none" stroke="var(--_node-stroke)"')
    // Five circles for the default ticks
    expect((svg.match(/class="radar-ring"/g) ?? []).length).toBe(5)
    expect(svg).not.toContain('NaN')
  })

  it('draws polygons for the rings and curves with a polygon graticule, and curves without it', async () => {
    const polygon = await renderMermaid(`${SCORES}\n  graticule polygon`)
    expect(polygon).toContain('<polygon points=')
    expect(polygon).not.toContain('<circle')
    const circle = await renderMermaid(SCORES)
    expect(circle).toMatch(/<path d="M[^"]+ C[^"]+ Z"/)
  })

  it('leaves the legend out with showLegend false, and renders an empty chart', async () => {
    const svg = await renderMermaid(`${SCORES}\n  showLegend false`)
    expect(svg).not.toContain('radar-swatch')
    expect(svg).not.toContain('>Plan A<')
    const empty = await renderMermaid('radar-beta')
    expect(empty).toContain('<svg')
    expect(empty).not.toContain('NaN')
  })

  it('leaves a chart Mermaid rejects as an error', async () => {
    await expect(renderMermaid('RADAR-BETA\n  axis a')).rejects.toThrow()
    await expect(renderMermaid('radar-beta\n  axis a, b\n  curve c{a: 1}')).rejects.toThrow()
  })
})

describe('radar – layout', () => {
  it('runs the first axis straight up and the rest clockwise, each label past the rim', () => {
    const { center, axes } = layout(SCORES)
    near(axes[0]!.end.x, center.x)
    near(axes[0]!.end.y, center.y - RADAR.radius)
    near(axes[1]!.end.x, center.x + RADAR.radius)
    near(axes[2]!.end.y, center.y + RADAR.radius)
    expect(axes.map(a => a.label.anchor)).toEqual(['middle', 'start', 'middle', 'end'])
    expect(axes[0]!.label.y).toBeLessThan(center.y - RADAR.radius)
    expect(axes[2]!.label.y).toBeGreaterThan(center.y + RADAR.radius)
  })

  it('places values in proportion between min and max, clipping those outside', () => {
    const { center, curves } = layout(`radar-beta
  axis a, b, c, d
  curve x{10, 5, 0, 20}
  min 0
  max 10`)
    const [top, right, bottom, left] = curves[0]!.points
    near(top!.y, center.y - RADAR.radius)
    near(right!.x, center.x + RADAR.radius / 2)
    near(bottom!.y, center.y)
    // 20 is clipped to the max
    near(left!.x, center.x - RADAR.radius)
  })

  it('takes the largest value as max where none is given, and draws at the center where max is not above min', () => {
    const { center, curves } = layout('radar-beta\n  axis a, b\n  curve x{4, 8}\n  curve y{2, 1}')
    near(curves[0]!.points[1]!.y, center.y + RADAR.radius)
    const flat = layout('radar-beta\n  axis a, b\n  curve x{3, 3}\n  min 3')
    near(flat.curves[0]!.points[0]!.y, flat.center.y)
  })

  it('leaves out a curve with a different number of values than axes, but keeps it in the legend', () => {
    const { curves, legend } = layout('radar-beta\n  axis a, b, c\n  curve x{1, 2, 3}\n  curve y{1, 2}')
    expect(curves.map(c => c.label)).toEqual(['x'])
    expect(legend.map(l => l.label)).toEqual(['x', 'y'])
  })

  it('grows the frame to the axis labels and puts the legend to the right of the chart', () => {
    const narrow = layout('radar-beta\n  axis a["A"], b["B"], c["C"], d["D"]')
    const wide = layout('radar-beta\n  axis a["A"], b["A rather long label"], c["C"], d["Another long label"]')
    expect(wide.width).toBeGreaterThan(narrow.width)
    const { legend, axes } = layout(SCORES)
    expect(legend[0]!.x).toBeGreaterThan(Math.max(...axes.map(a => a.end.x)))
  })

  it('draws a closed curve through every point', () => {
    const d = closedRoundCurve([{ x: 0, y: -10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])
    expect(d.startsWith('M0,-10')).toBe(true)
    expect(d.match(/ C/g)!.length).toBe(3)
    expect(d.endsWith('0,-10 Z')).toBe(true)
  })
})
