/**
 * Tests for `create participant X` and `destroy X` in sequence diagrams, read as Mermaid's
 * sequenceDb reads them: the created actor's box is drawn at the message creating it, and a
 * destroyed actor's lifeline ends at the message destroying it, in a cross (UML's mark).
 */
import { describe, it, expect } from 'bun:test'
import { parseSequenceDiagram } from '../sequence/parser.ts'
import { layoutSequenceDiagram } from '../sequence/layout.ts'
import { renderSequenceSvg } from '../sequence/renderer.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** Helper to parse — preprocesses text the same way index.ts does */
function parse(text: string) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  return parseSequenceDiagram(lines)
}

const SOURCE = `sequenceDiagram
  participant A
  participant B
  A->>B: start
  create participant C as Worker
  B->>C: make
  C->>A: hello
  destroy C
  C-->>B: done
  B->>A: finish`

describe('sequence create and destroy – reading', () => {
  it('reads the created actor with its alias, and the messages creating and destroying it', () => {
    const d = parse(SOURCE)
    const c = d.actors.find(a => a.id === 'C')!
    expect(c.label).toBe('Worker')
    expect(c.createdAt).toBe(1)
    expect(c.destroyedAt).toBe(3)
    expect(d.actors.find(a => a.id === 'A')!.createdAt).toBeUndefined()
  })

  it('fails on creating an actor that already exists', () => {
    expect(() => parse(`sequenceDiagram
      A->>B: hi
      create participant B
      A->>B: again`)).toThrow()
  })

  it('fails when the message after create does not go to the created actor', () => {
    expect(() => parse(`sequenceDiagram
      participant A
      participant B
      create participant C
      A->>B: not to C`)).toThrow()
  })

  it('fails when the message after destroy neither goes to nor comes from the actor', () => {
    expect(() => parse(`sequenceDiagram
      participant A
      participant B
      participant C
      destroy C
      A->>B: not C`)).toThrow()
  })
})

describe('sequence create and destroy – picture', () => {
  it('draws the created box on the creating message, which stops at the box', () => {
    const g = layoutSequenceDiagram(parse(SOURCE))
    const c = g.actors.find(a => a.id === 'C')!
    const a = g.actors.find(a => a.id === 'A')!
    const make = g.messages[1]!
    expect(c.y).toBeGreaterThan(a.y)
    expect(c.y + c.height / 2).toBe(make.y)
    expect(make.x2).toBe(c.x - c.width / 2)
    expect(g.lifelines.find(l => l.actorId === 'C')!.topY).toBe(c.y + c.height)
  })

  it('ends the destroyed lifeline below the destroying message, in a cross', () => {
    const g = layoutSequenceDiagram(parse(SOURCE))
    const done = g.messages[3]!
    const finish = g.messages[4]!
    const c = g.lifelines.find(l => l.actorId === 'C')!
    expect(c.destroyed).toBe(true)
    expect(c.bottomY).toBeGreaterThan(done.y)
    expect(c.bottomY).toBeLessThan(finish.y)
    const b = g.lifelines.find(l => l.actorId === 'B')!
    expect(b.destroyed).toBeUndefined()
    expect(b.bottomY).toBeGreaterThan(finish.y)
    const svg = renderSequenceSvg(g, { bg: '#ffffff', fg: '#000000' } as never)
    expect(svg).toContain('class="destroy" data-actor="C"')
  })
})

describe('sequence create and destroy – box drawing', () => {
  it('draws the created box on the arrow row and the cross where the lifeline ends', () => {
    const art = renderMermaidASCII(SOURCE, { colorMode: 'none' })
    const rows = art.split('\n')
    // Not in the header row: the box appears where it is created, the arrow ending at it
    expect(rows[1]).not.toContain('Worker')
    expect(art).toContain('▶ Worker │')
    // Only the header box: a destroyed actor has no footer box
    expect(art.match(/Worker/g)).toHaveLength(1)
    // The cross is on the row after the destroying message, and the lifeline stops there
    const doneArrow = rows.findIndex(r => r.includes('◀╌'))
    const x = rows[doneArrow]!.lastIndexOf('│')
    expect(rows[doneArrow + 1]![x]).toBe('×')
    for (const r of rows.slice(doneArrow + 2)) expect(r[x] ?? ' ').toBe(' ')
  })
})
