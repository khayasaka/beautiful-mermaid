import { describe, it, expect } from 'bun:test'
import { parseSequenceDiagram } from '../sequence/parser.ts'
import { parseMindmapDiagram } from '../mindmap/parser.ts'
import { renderMermaidASCII } from '../ascii/index.ts'
import { renderMermaidSVG } from '../index.ts'

const lines = (text: string): string[] => text.split('\n').map(l => l.trim()).filter(Boolean)

// Lines are compared without the spaces the canvas pads them with
const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii }).replace(/ +$/gm, '').trimEnd()

describe('sequence diagram – arrows, numbers and activations as Mermaid writes them', () => {
  it('reads each arrow\'s head and line, and both-way arrows', () => {
    const d = parseSequenceDiagram(lines(`sequenceDiagram
      A->>B: a
      A-->>B: b
      A->B: c
      A-->B: d
      A-xB: e
      A--xB: f
      A-)B: g
      A--)B: h
      A<<->>B: i
      A<<-->>B: j`))
    expect(d.actors.map(a => a.id)).toEqual(['A', 'B'])
    expect(d.messages.map(m => [m.arrowHead, m.lineStyle, m.bidirectional ?? false])).toEqual([
      ['filled', 'solid', false], ['filled', 'dashed', false],
      ['none', 'solid', false], ['none', 'dashed', false],
      ['cross', 'solid', false], ['cross', 'dashed', false],
      ['open', 'solid', false], ['open', 'dashed', false],
      ['filled', 'solid', true], ['filled', 'dashed', true],
    ])
  })

  it('numbers messages with autonumber, from a start and by a step, and stops with off', () => {
    const d = parseSequenceDiagram(lines(`sequenceDiagram
      A->>B: before
      autonumber 10 5
      A->>B: x
      B->>A: y
      autonumber off
      A->>B: after`))
    expect(d.messages.map(m => m.number)).toEqual([undefined, 10, 15, undefined])
  })

  it('reads activate and deactivate lines', () => {
    const d = parseSequenceDiagram(lines(`sequenceDiagram
      A->>B: x
      activate B
      B->>A: y
      deactivate B`))
    expect(d.activationEvents).toEqual([
      { actorId: 'B', activate: true, afterIndex: 0 },
      { actorId: 'B', activate: false, afterIndex: 1 },
    ])
  })

  it('draws numbers, crosses and activations in box drawing', () => {
    expect(render(`sequenceDiagram
  autonumber
  Alice->>+Bob: Hello
  Bob-->>-Alice: Hi
  Alice-xBob: Bye
  Alice--xBob: Lost`)).toBe([
      ' ┌───────┐      ┌─────┐',
      ' │ Alice │      │ Bob │',
      ' └───┬───┘      └──┬──┘',
      '     │             │',
      '     │  1. Hello   │',
      '     │─────────────▶',
      '     │             ┃',
      '     │    2. Hi    ┃',
      '     ◀╌╌╌╌╌╌╌╌╌╌╌╌╌┃',
      '     │             │',
      '     │   3. Bye    │',
      '     │─────────────×',
      '     │             │',
      '     │   4. Lost   │',
      '     │╌╌╌╌╌╌╌╌╌╌╌╌╌×',
      '     │             │',
      ' ┌───┴───┐      ┌──┴──┐',
      ' │ Alice │      │ Bob │',
      ' └───────┘      └─────┘',
    ].join('\n'))
  })

  it('draws a line without a head for ->, an open head for -), and heads at both ends for <<->>', () => {
    const out = render(`sequenceDiagram
  A->B: plain
  A-)B: async
  A<<->>B: both`)
    const rows = out.split('\n')
    expect(rows.find(r => r.includes('──') && !/[▶▷◀]/.test(r))).toBeDefined()
    expect(out).toContain('▷')
    expect(out).toMatch(/◀─+▶/)
    // In ASCII the async head is ")", told apart from the filled ">"
    expect(render(`sequenceDiagram\n  A-)B: async`, true)).toContain('-)')
  })

  it('draws heads, crosses and numbers in SVG, and no head for ->', () => {
    const svg = renderMermaidSVG(`sequenceDiagram
  autonumber
  A->B: plain
  A-xB: cross
  A<<->>B: both`)
    expect(svg).toContain('marker-end="url(#seq-cross)"')
    expect(svg).toContain('marker-end="url(#seq-arrow)" marker-start="url(#seq-arrow)"')
    expect(svg).toContain('class="sequence-number"')
    expect(svg).toMatch(/data-label="plain"[^>]*>\s*<line [^>]*stroke-width="[^"]*" \/>/)
  })

  it('draws an activation box for activate and deactivate lines in SVG', () => {
    const svg = renderMermaidSVG(`sequenceDiagram
  A->>B: x
  activate B
  B->>A: y
  deactivate B`)
    expect(svg).toContain('class="activation" data-actor="B"')
  })
})

describe('pie chart – showData in box drawing', () => {
  it('writes each slice\'s value before its percentage', () => {
    expect(render(`pie showData
  "Dogs" : 386
  "Cats" : 85.5`)).toBe([
      'Dogs  ████████████████       386  82%',
      'Cats  ████                  85.5  18%',
    ].join('\n'))
    expect(render(`pie
  "Dogs" : 386`)).not.toContain('386')
  })
})

describe('mindmap – bang and cloud shapes', () => {
  it('reads ))bang(( and )cloud(, and takes only the shape\'s own marker off the text', () => {
    // Indentation makes the tree, so the lines keep it
    const d = parseMindmapDiagram(['mindmap', '  root((a [b] c))', '    x))Bang((', '    y)Cloud(', '    z(Rounded)'])
    expect(d.root).toMatchObject({ text: 'a [b] c', shape: 'circle' })
    expect(d.root.children.map(c => [c.text, c.shape])).toEqual([
      ['Bang', 'bang'], ['Cloud', 'cloud'], ['Rounded', 'rounded'],
    ])
  })

  it('draws the shapes in SVG', () => {
    const svg = renderMermaidSVG('mindmap\n  root\n    x))Bang((\n    y)Cloud(')
    expect(svg).toContain('<polygon')
    expect(svg).toContain('<path d="M')
    expect(svg).not.toContain('))Bang((')
  })
})
