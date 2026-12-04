/**
 * Tests for state diagram notes: read as Mermaid reads them (one line, or several up to
 * `end note`), and drawn beside their states, joined by a dotted line without arrows,
 * in pictures and in box drawing. Across the flow: right and left of the state in TD,
 * below and above it in LR.
 */
import { describe, it, expect } from 'bun:test'
import { parseMermaid } from '../parser.ts'
import { layoutGraphSync } from '../layout.ts'
import { renderMermaidASCII } from '../ascii/index.ts'
import type { PositionedGraph, PositionedNode } from '../types.ts'

const NOTES = `stateDiagram-v2
  [*] --> Idle
  Idle --> Run : start
  Run --> [*]
  note right of Idle : waits for a job
  note left of Run
    one job at a time
    A --> B is not a transition
  end note`

const CROWDED = `stateDiagram-v2
  [*] --> A
  [*] --> B
  A --> C
  B --> C
  note right of A : beside A
  note left of B : beside B`

function node(g: PositionedGraph, id: string): PositionedNode {
  return g.nodes.find(n => n.id === id)!
}

function noteOf(g: PositionedGraph, stateId: string): PositionedNode {
  return g.nodes.find(n => n.shape === 'note' && n.id.startsWith(`${stateId}----note`))!
}

function overlap(a: PositionedNode, b: PositionedNode): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('state notes – reading', () => {
  it('reads one-line and multi-line notes, and joins them by dotted edges without arrows', () => {
    const g = parseMermaid(NOTES)
    const notes = [...g.nodes.values()].filter(n => n.shape === 'note')
    expect(notes.map(n => n.label)).toEqual(['waits for a job', 'one job at a time\nA --> B is not a transition'])
    // The lines of a note are not read as transitions
    expect(g.nodes.has('A')).toBe(false)
    const noteEdges = g.edges.filter(e => e.style === 'dotted')
    expect(noteEdges.map(e => [e.source, e.target])).toEqual([['Idle', notes[0]!.id], [notes[1]!.id, 'Run']])
    expect(noteEdges.every(e => !e.hasArrowStart && !e.hasArrowEnd)).toBe(true)
  })

  it('puts the note edges after the transitions, so linkStyle counts only those', () => {
    const g = parseMermaid(NOTES)
    expect(g.edges.slice(0, 3).every(e => e.style === 'solid')).toBe(true)
  })

  it('fails on a note left open', () => {
    expect(() => parseMermaid(`stateDiagram-v2\n  note right of A\n  text`)).toThrow()
  })
})

describe('state notes – pictures', () => {
  it('places a note right or left of its state, at its height', () => {
    const g = layoutGraphSync(parseMermaid(NOTES))
    const idle = node(g, 'Idle')
    const run = node(g, 'Run')
    const right = noteOf(g, 'Idle')
    const left = noteOf(g, 'Run')
    expect(right.x).toBeGreaterThan(idle.x + idle.width)
    expect(Math.abs((right.y + right.height / 2) - (idle.y + idle.height / 2))).toBeLessThan(1)
    expect(left.x + left.width).toBeLessThan(run.x)
  })

  it('keeps each note next to its own state when states stand side by side', () => {
    const g = layoutGraphSync(parseMermaid(CROWDED))
    const a = node(g, 'A')
    const b = node(g, 'B')
    const noteA = noteOf(g, 'A')
    const noteB = noteOf(g, 'B')
    // Between A and its note there is nothing: B lies beyond both notes
    expect(noteA.x).toBeGreaterThan(a.x + a.width)
    expect(noteB.x + noteB.width).toBeLessThan(b.x)
    expect(noteA.x + noteA.width).toBeLessThanOrEqual(noteB.x)
    for (const n of g.nodes) {
      if (n.shape === 'note') continue
      expect([n.id, overlap(n, noteA) || overlap(n, noteB)]).toEqual([n.id, false])
    }
  })

  it('keeps the transitions joined to the states', () => {
    const g = layoutGraphSync(parseMermaid(NOTES))
    const idle = node(g, 'Idle')
    const start = g.nodes.find(n => n.shape === 'state-start')!
    const edge = g.edges.find(e => e.source === start.id && e.target === 'Idle')!
    const first = edge.points[0]!
    const last = edge.points[edge.points.length - 1]!
    expect(Math.abs(first.y - (start.y + start.height))).toBeLessThan(2)
    expect(last.x).toBeGreaterThanOrEqual(idle.x)
    expect(last.x).toBeLessThanOrEqual(idle.x + idle.width)
    expect(Math.abs(last.y - idle.y)).toBeLessThan(1)
  })

  it('places notes below and above their states in LR, off the transitions', () => {
    const g = layoutGraphSync(parseMermaid(`stateDiagram-v2
      direction LR
      [*] --> Idle
      Idle --> Run
      note right of Idle : waits
      note left of Run : busy`))
    const idle = node(g, 'Idle')
    const run = node(g, 'Run')
    expect(noteOf(g, 'Idle').y).toBeGreaterThan(idle.y + idle.height)
    expect(noteOf(g, 'Run').y + noteOf(g, 'Run').height).toBeLessThan(run.y)
  })
})

describe('state notes – box drawing', () => {
  /** The line of the drawing that holds the text */
  const lineWith = (art: string, text: string) => art.split('\n').find(l => l.includes(text)) ?? ''

  it('draws a note in its state\'s row, joined by a dotted line, with a folded corner', () => {
    const art = renderMermaidASCII(NOTES, { colorMode: 'none' })
    expect(lineWith(art, 'waits for a job')).toMatch(/Idle ├┄+│ waits for a job/)
    expect(lineWith(art, 'one job at a time')).toMatch(/one job at a time\s+├┄+│\s+Run/)
    expect(art).toContain('╲')
  })

  it('keeps each note next to its own state when states stand side by side', () => {
    const art = renderMermaidASCII(CROWDED, { colorMode: 'none' })
    expect(lineWith(art, 'beside A')).toMatch(/A\s+├┄+│ beside A │\s+│ beside B ├┄+│ B/)
  })

  it('draws notes below and above their states in LR', () => {
    const art = renderMermaidASCII(`stateDiagram-v2
      direction LR
      [*] --> Idle
      Idle --> Run
      note right of Idle : waits
      note left of Run : busy`, { colorMode: 'none' })
    const lines = art.split('\n')
    const row = lines.findIndex(l => l.includes('Idle'))
    expect(lines.findIndex(l => l.includes('waits'))).toBeGreaterThan(row)
    expect(lines.findIndex(l => l.includes('busy'))).toBeLessThan(row)
  })
})
