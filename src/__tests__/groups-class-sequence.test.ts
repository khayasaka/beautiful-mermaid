/**
 * Tests for the groups of class and sequence diagrams that were read but not drawn:
 * classDiagram namespaces (a frame in pictures, a list under box drawing) and
 * sequenceDiagram boxes (a frame in pictures, a bracket over the participants in box drawing).
 */
import { describe, it, expect } from 'bun:test'
import { parseClassDiagram } from '../class/parser.ts'
import { layoutClassDiagramSync } from '../class/layout.ts'
import { parseSequenceDiagram } from '../sequence/parser.ts'
import { layoutSequenceDiagram } from '../sequence/layout.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** Helper to parse — preprocesses text the same way index.ts does */
function linesOf(text: string): string[] {
  return text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
}

const NAMESPACES = `classDiagram
  namespace Shapes {
    class Shape
    class Circle
  }
  namespace Draw {
    class Canvas
  }
  class App
  Shape <|-- Circle
  Canvas --> Shape : draws
  App --> Canvas`

const BOX = `sequenceDiagram
  box Aqua Front
    participant A
    participant B
  end
  participant C
  A->>B: x
  B->>C: y`

describe('class namespaces', () => {
  it('frames each namespace around its classes in pictures', () => {
    const g = layoutClassDiagramSync(parseClassDiagram(linesOf(NAMESPACES)))
    expect(g.namespaces?.map(n => n.name)).toEqual(['Shapes', 'Draw'])
    const shapes = g.namespaces![0]!
    for (const id of ['Shape', 'Circle']) {
      const c = g.classes.find(k => k.id === id)!
      expect(c.x).toBeGreaterThanOrEqual(shapes.x)
      expect(c.y).toBeGreaterThanOrEqual(shapes.y)
      expect(c.x + c.width).toBeLessThanOrEqual(shapes.x + shapes.width)
      expect(c.y + c.height).toBeLessThanOrEqual(shapes.y + shapes.height)
    }
    const app = g.classes.find(k => k.id === 'App')!
    expect(app.y + app.height <= shapes.y || app.y >= shapes.y + shapes.height).toBe(true)
  })

  it('draws an edge between two classes of one namespace between them', () => {
    const g = layoutClassDiagramSync(parseClassDiagram(linesOf(NAMESPACES)))
    const rel = g.relationships.find(r => r.from === 'Shape' && r.to === 'Circle')!
    const shape = g.classes.find(k => k.id === 'Shape')!
    const circle = g.classes.find(k => k.id === 'Circle')!
    const ys = rel.points.map(p => p.y)
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(shape.y)
    expect(Math.max(...ys)).toBeLessThanOrEqual(circle.y + circle.height)
  })

  it('lists the namespaces under the box drawing', () => {
    const art = renderMermaidASCII(NAMESPACES, { colorMode: 'none' })
    expect(art).toContain('\n\nnamespace Shapes: Shape, Circle\nnamespace Draw: Canvas')
  })
})

describe('sequence boxes', () => {
  it('reads a box with its participants, without the colour', () => {
    const d = parseSequenceDiagram(linesOf(BOX))
    expect(d.boxes).toEqual([{ label: 'Front', actorIds: ['A', 'B'] }])
    expect(parseSequenceDiagram(linesOf('sequenceDiagram\n box rgb(1, 2, 3) Back End\n participant A\n end')).boxes?.[0]!.label).toBe('Back End')
    expect(parseSequenceDiagram(linesOf('sequenceDiagram\n box Front End\n participant A\n end')).boxes?.[0]!.label).toBe('Front End')
  })

  it('fails on a box without end', () => {
    expect(() => parseSequenceDiagram(linesOf('sequenceDiagram\n box Front\n participant A'))).toThrow()
  })

  it('frames the box around its participants in pictures', () => {
    const g = layoutSequenceDiagram(parseSequenceDiagram(linesOf(BOX)))
    const box = g.boxes![0]!
    const [a, b, c] = g.actors
    expect(box.x).toBeLessThan(a!.x - a!.width / 2)
    expect(box.x + box.width).toBeGreaterThan(b!.x + b!.width / 2)
    expect(box.x + box.width).toBeLessThan(c!.x - c!.width / 2)
    expect(box.y).toBeLessThan(a!.y)
  })

  it('draws a bracket with the label over the box\'s participants in box drawing', () => {
    const art = renderMermaidASCII(BOX, { colorMode: 'none' })
    const [header, top] = art.split('\n')
    expect(header).toMatch(/^ ┌─+ Front ─+┐$/)
    // The bracket ends over B's box, before C's
    expect(header!.length).toBe(top!.indexOf('┐', top!.indexOf('┐') + 1) + 1)
  })
})
