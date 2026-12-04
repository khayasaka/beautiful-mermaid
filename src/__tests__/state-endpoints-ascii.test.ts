/**
 * Tests for the start and end points of state diagrams in box drawing: drawn as one mark each
 * (● and ◎, as Mermaid's pictures draw a filled circle and a bullseye) with the edges running
 * up to it, rather than as empty boxes, and without blank margins left where the boxes were.
 */
import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

const LR = `stateDiagram-v2
  direction LR
  [*] --> A
  A --> B
  B --> [*]`

const TD = `stateDiagram-v2
  [*] --> Active
  Active --> Idle : pause
  Idle --> Active : resume
  Active --> [*]
  Idle --> [*]`

describe('state start and end points – box drawing', () => {
  it('draws the start and end as points on the edges, on the boxes\' middle row in LR', () => {
    const art = renderMermaidASCII(LR, { colorMode: 'none' })
    const row = art.split('\n').find(r => r.includes('A'))!
    expect(row).toMatch(/^●─+►│ A ├─+►│ B ├─+►◎$/)
    // No empty boxes for the points
    expect(art).not.toMatch(/[╔║╚]/)
    expect(art.match(/[●◎]/g)).toHaveLength(2)
  })

  it('runs edges into the points in TD, with the head next to the end point', () => {
    const art = renderMermaidASCII(TD, { colorMode: 'none' })
    const rows = art.split('\n')
    // The start is on the first row, and its edge runs down from it
    const startX = rows[0]!.indexOf('●')
    expect(startX).toBeGreaterThanOrEqual(0)
    expect(rows[1]![startX]).toBe('│')
    // Every end point has a head right before it
    const ends = rows.flatMap((r, y) => [...r].flatMap((ch, x) => (ch === '◎' ? [{ x, y }] : [])))
    expect(ends).toHaveLength(2)
    for (const { x, y } of ends) {
      const before = [rows[y - 1]?.[x], rows[y]![x - 1]]
      expect(before.some(ch => ch === '▼' || ch === '►')).toBe(true)
    }
    // No blank rows left at the top or bottom
    expect(rows[0]!.trim()).not.toBe('')
    expect(rows[rows.length - 1]!.trim()).not.toBe('')
  })

  it('turns rounded corners over with the rest of a BT drawing', () => {
    const art = renderMermaidASCII(`stateDiagram-v2
      direction BT
      [*] --> A
      A --> [*]`, { colorMode: 'none' })
    const rows = art.split('\n')
    const top = rows.findIndex(r => /[╭╰]/.test(r))
    expect(rows[top]).toMatch(/^╭.*╮$/)
    expect(rows.find((r, y) => y > top && /[╭╰]/.test(r))).toMatch(/^╰─+╯$/)
  })

  it('uses * and @ in ASCII', () => {
    const art = renderMermaidASCII(LR, { colorMode: 'none', useAscii: true })
    expect(art).toMatch(/\*-+>/)
    expect(art).toMatch(/-+>@/)
  })
})
