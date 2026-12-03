import { describe, it, expect } from 'bun:test'
import { renderMermaidAscii } from '../ascii/index.ts'

const CHART = `quadrantChart
  title Reach
  x-axis Low --> High
  y-axis Low --> High
  quadrant-1 Expand
  quadrant-4 Re-evaluate
  A: [0.3, 0.6]
  B: [0.8, 0.9]`

const render = (text: string, useAscii = false): string => renderMermaidAscii(text, { colorMode: 'none', useAscii })

describe('quadrant – ASCII rendering', () => {
  it('renders the title and labels', () => {
    const out = render(CHART)
    expect(out).toContain('Reach')
    expect(out).toContain('Expand')
    expect(out).toContain('Re-evaluate')
  })

  it('renders points and axis labels', () => {
    const out = render(CHART)
    expect(out).toContain('A')
    expect(out).toContain('B')
    expect(out).toContain('High')
  })

  it('uses grid divider characters', () => {
    const out = render(CHART)
    expect(out).toContain('│')
    expect(out).toContain('─')
  })

  it('draws a box with corners and joints, and writes quadrant names into the lines at the top of their quadrants', () => {
    const lines = render(CHART).split('\n')
    const top = lines.find(l => l.includes('┌'))!
    expect(top).toMatch(/┌─+┬─+ Expand ─+┐$/)
    const middle = lines.find(l => l.includes('┼'))!
    expect(middle).toMatch(/├─+┼─+ Re-evaluate ─+┤$/)
    expect(lines.find(l => l.includes('└'))).toMatch(/└─+┴─+┘$/)
  })

  it('marks points with their numbers and lists them under the chart', () => {
    const lines = render(CHART).split('\n')
    expect(lines.slice(-2)).toEqual(['1 A (0.3, 0.6)', '2 B (0.8, 0.9)'])
    // B is up and right of A
    const rowOf = (n: string): number => lines.findIndex(l => /[│ ]\d/.test(l) && l.replace(/[^\d]/g, '').includes(n) && l.includes('│'))
    expect(rowOf('2')).toBeLessThan(rowOf('1'))
    const colOf = (n: string): number => lines[rowOf(n)]!.indexOf(n)
    expect(colOf('2')).toBeGreaterThan(colOf('1'))
  })

  it('keeps a point off the cells another point took, and numbers apart', () => {
    const out = render('quadrantChart\n  P: [0.5, 0.5]\n  Q: [0.5, 0.5]')
    // The box: everything before the list of points
    const box = out.split('\n\n')[0]!
    expect(box).not.toContain('12')
    expect(box).not.toContain('21')
    expect(box.match(/1/g)).toHaveLength(1)
    expect(box.match(/2/g)).toHaveLength(1)
  })

  it("never writes a point over a quadrant's name", () => {
    const out = render('quadrantChart\n  quadrant-3 Low left\n  P: [0.25, 0.5]')
    expect(out).toContain(' Low left ')
    expect(out.split('\n').filter(l => l.includes('1') && !l.startsWith('1 '))).toHaveLength(1)
  })

  it('puts the y-axis labels left of the plot, wrapped at spaces, and centers the x-axis labels under their halves', () => {
    const lines = render(CHART.replace('y-axis Low --> High', 'y-axis Low Engagement --> High Engagement')).split('\n')
    const engagement = lines.filter(l => l.startsWith('Engagement │'))
    expect(engagement).toHaveLength(2)
    expect(lines.some(l => /^ +High │/.test(l))).toBe(true)
  })

  it('puts the x-axis labels above the plot when there are no points, as Mermaid does', () => {
    const lines = render('quadrantChart\n  x-axis Urgent --> Not Urgent\n  quadrant-1 Plan').split('\n')
    expect(lines.findIndex(l => l.includes('Urgent'))).toBeLessThan(lines.findIndex(l => l.includes('┌')))
  })

  it('fits the docs example in 80 columns', () => {
    const out = render(`quadrantChart
      title Reach and engagement of campaigns
      x-axis Low Reach --> High Reach
      y-axis Low Engagement --> High Engagement
      quadrant-1 We should expand
      quadrant-2 Need to promote
      quadrant-3 Re-evaluate
      quadrant-4 May be improved
      Campaign A: [0.3, 0.6]
      Campaign B: [0.45, 0.23]`)
    expect(Math.max(...out.split('\n').map(l => l.length))).toBeLessThanOrEqual(80)
  })

  it('reads a point named after the header as a point', () => {
    expect(render('quadrantChart\n  quadrantChart redraw: [0.5, 0.5]')).toContain('1 quadrantChart redraw (0.5, 0.5)')
  })

  it('uses plain characters with useAscii', () => {
    const out = render(CHART, true)
    expect(out).not.toMatch(/[─│┌┐└┘├┤┬┴┼]/)
    expect(out).toMatch(/\+-+\+-+ Expand -+\+/)
  })
})
