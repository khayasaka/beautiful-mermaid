import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseQuadrantDiagram } from '../quadrant/parser.ts'
import { layoutQuadrantDiagram } from '../quadrant/layout.ts'

const CHART = `quadrantChart
  title Reach and engagement
  x-axis Low Reach --> High Reach
  y-axis Low Engagement --> High Engagement
  quadrant-1 We should expand
  quadrant-2 Need to promote
  quadrant-3 Re-evaluate
  quadrant-4 May be improved
  Campaign A: [0.3, 0.6]
  Campaign B: [0.8, 0.9]`

describe('quadrant – SVG rendering', () => {
  it('renders without throwing', async () => {
    const svg = await renderMermaid(CHART)
    expect(svg).toContain('<svg')
    expect(svg).toContain('</svg>')
  })

  it('emits the title and axis labels', async () => {
    const svg = await renderMermaid(CHART)
    expect(svg).toContain('Reach and engagement')
    expect(svg).toContain('Low Reach')
    expect(svg).toContain('High Engagement')
  })

  it('emits quadrant labels', async () => {
    const svg = await renderMermaid(CHART)
    expect(svg).toContain('We should expand')
    expect(svg).toContain('Re-evaluate')
  })

  it('emits points', async () => {
    const svg = await renderMermaid(CHART)
    expect(svg).toContain('Campaign A')
    expect(svg).toContain('Campaign B')
  })

  it('uses CSS variables for colors', async () => {
    const svg = await renderMermaid(CHART)
    expect(svg).not.toContain('NaN')
    expect(svg).toContain('var(--_')
  })

  it('fills quadrant 1 most strongly, then 2, 3 and 4 more lightly', async () => {
    const svg = await renderMermaid(CHART)
    const shares = [...svg.matchAll(/var\(--accent, var\(--fg\)\) (\d+)%/g)].map(m => Number(m[1]))
    expect(shares).toHaveLength(4)
    expect([...shares].sort((a, b) => b - a)).toEqual(shares)
  })

  it('turns the y-axis labels a quarter left', async () => {
    const svg = await renderMermaid(CHART)
    const yLabel = svg.split('\n').find(line => line.includes('>High Engagement<'))!
    expect(yLabel).toMatch(/transform="rotate\(-90 /)
  })

  it("draws a point's own styles, over its class's", async () => {
    const svg = await renderMermaid(`quadrantChart
  A:::big: [0.2, 0.2] color: #ff3300
  B:::big: [0.8, 0.8]
  classDef big radius: 12, stroke-color: #310085, stroke-width: 4px`)
    const circles = [...svg.matchAll(/<circle [^>]*\/>/g)].map(m => m[0])
    expect(circles).toHaveLength(2)
    const a = circles.find(c => c.includes('#ff3300'))!
    expect(a).toContain('r="12"')
    expect(a).toContain('stroke="#310085"')
    expect(a).toContain('stroke-width="4"')
    // Without a color of its own, B takes the accent
    expect(circles.find(c => c !== a)).toContain('fill="var(--accent')
  })
})

describe('quadrant – layout', () => {
  const layout = (text: string) =>
    layoutQuadrantDiagram(parseQuadrantDiagram(text.split('\n').map(l => l.trim()).filter(Boolean)))

  it('puts quadrant names at the top with points, in the middle without', () => {
    const withPoints = layout(CHART)
    const without = layout('quadrantChart\n  quadrant-1 Plan')
    const q1 = (p: ReturnType<typeof layout>) => p.quadrants[0]!
    expect(q1(withPoints).label.y).toBeLessThan(q1(withPoints).y + q1(withPoints).height / 4)
    expect(q1(without).label.y).toBe(q1(without).y + q1(without).height / 2)
  })

  it('puts the x-axis labels below with points and above without, centered on each half', () => {
    const p = layout(CHART)
    const low = p.axisLabels.find(l => l.text === 'Low Reach')!
    expect(low.y).toBeGreaterThan(p.plot.y + p.plot.height)
    expect(low.x).toBe(p.plot.x + p.plot.width / 4)
    const empty = layout('quadrantChart\n  x-axis Urgent --> Not Urgent')
    expect(empty.axisLabels.find(l => l.text === 'Urgent')!.y).toBeLessThan(empty.plot.y)
    // A low end alone starts at the low corner
    const alone = layout('quadrantChart\n  x-axis Left\n  P: [0.5, 0.5]')
    expect(alone.axisLabels[0]).toMatchObject({ x: alone.plot.x, anchor: 'start' })
  })

  it('draws the first written point last, on top, as Mermaid does', () => {
    const p = layout('quadrantChart\n  First: [0.5, 0.5]\n  Second: [0.5, 0.5]')
    expect(p.points.map(pt => pt.label)).toEqual(['Second', 'First'])
  })

  it("keeps a point's name inside the plot, above the point at the bottom edge", () => {
    const p = layout('quadrantChart\n  A rather long name for a point at the corner: [1, 0]')
    const pt = p.points[0]!
    expect(pt.labelY).toBeLessThan(pt.y)
    expect(pt.labelX).toBeLessThan(pt.x)
  })

  it("moves a point's name off another's", () => {
    const p = layout('quadrantChart\n  Upper: [0.5, 0.52]\n  Lower: [0.5, 0.48]')
    const upper = p.points.find(pt => pt.label === 'Upper')!
    const lower = p.points.find(pt => pt.label === 'Lower')!
    // Upper keeps its place below its point, which would cover Lower's mark, so it goes elsewhere
    expect(Math.abs(upper.labelY - lower.labelY) > 10 || Math.abs(upper.labelX - lower.labelX) > 40).toBe(true)
  })

  it('widens the plot for long quadrant names', () => {
    const short = layout('quadrantChart\n  quadrant-1 Plan')
    const long = layout('quadrantChart\n  quadrant-1 A quadrant name far too long to fit in half of the usual plot width')
    expect(long.plot.width).toBeGreaterThan(short.plot.width)
  })
})
