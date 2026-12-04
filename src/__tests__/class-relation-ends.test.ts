import { describe, it, expect } from 'bun:test'
import { parseClassDiagram } from '../class/parser.ts'
import { renderMermaidASCII } from '../ascii/index.ts'
import { renderMermaidSVG } from '../index.ts'

const parse = (text: string) => parseClassDiagram(text.split('\n').map(l => l.trim()).filter(Boolean))

// Lines are compared without the spaces the canvas pads them with
const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii }).replace(/ +$/gm, '').trimEnd()

describe('class diagram – relation ends as Mermaid writes them', () => {
  it('reads a plain link (--) without a marker, and a dashed one (..), which was dropped before', () => {
    const d = parse(`classDiagram
      A -- B : link
      C .. D`)
    expect(d.relationships).toHaveLength(2)
    expect(d.relationships[0]).toMatchObject({ type: 'link', fromEnd: 'none', toEnd: 'none', dashed: false, label: 'link' })
    expect(d.relationships[1]).toMatchObject({ type: 'link', fromEnd: 'none', toEnd: 'none', dashed: true })
    expect(d.classes.map(c => c.id).sort()).toEqual(['A', 'B', 'C', 'D'])
  })

  it('reads a marker at each end, and lollipops', () => {
    const d = parse(`classDiagram
      Order "1" *--o "1..*" LineItem : contains
      Shape <|--|> Circle
      Bar ()-- Foo
      X <..> Y`)
    expect(d.relationships).toHaveLength(4)
    expect(d.relationships[0]).toMatchObject({ fromEnd: 'filled-diamond', toEnd: 'diamond', fromCardinality: '1', toCardinality: '1..*', type: 'composition', markerAt: 'from' })
    expect(d.relationships[1]).toMatchObject({ fromEnd: 'triangle', toEnd: 'triangle', type: 'inheritance' })
    expect(d.relationships[2]).toMatchObject({ fromEnd: 'lollipop', toEnd: 'none' })
    expect(d.relationships[3]).toMatchObject({ fromEnd: 'arrow', toEnd: 'arrow', dashed: true, type: 'dependency' })
  })

  it('keeps the type and marker side of the single-marker arrows', () => {
    const d = parse(`classDiagram
      A <|-- B
      C ..|> D
      E *-- F
      G --o H
      I --> J
      K <.. L`)
    expect(d.relationships.map(r => [r.type, r.markerAt])).toEqual([
      ['inheritance', 'from'], ['realization', 'to'], ['composition', 'from'],
      ['aggregation', 'to'], ['association', 'to'], ['dependency', 'from'],
    ])
  })

  it('draws multiplicities beside their ends in box drawing', () => {
    expect(render(`classDiagram
  Customer "1" --> "*" Order : places`)).toBe([
      '┌──────────┐',
      '│ Customer │',
      '└──────────┘',
      '      │ 1',
      '  places',
      '    ▼ *',
      '┌───────┐',
      '│ Order │',
      '└───────┘',
    ].join('\n'))
  })

  it('draws plain links without an arrow head, and dashed ones dashed', () => {
    expect(render(`classDiagram
  A -- B : link
  C .. D`)).toBe([
      '┌───┐    ┌───┐',
      '│ A │    │ C │',
      '└───┘    └───┘',
      '  │        ┊',
      ' link      ┊',
      '  │        ┊',
      '┌───┐    ┌───┐',
      '│ B │    │ D │',
      '└───┘    └───┘',
    ].join('\n'))
  })

  it('draws both ends\' markers, each pointing into its class', () => {
    const out = render(`classDiagram
  Order *--o LineItem
  X <..> Y
  Bar ()-- Foo`)
    expect(out).toContain('◆')
    expect(out).toContain('◇')
    expect(out).toContain('▲')
    expect(out).toContain('▼')
    expect(out).toContain('○')
  })

  it('writes a multiplicity once where lines share a point, and keeps lines with different ones apart', () => {
    const out = render(`classDiagram
  Animal <|-- Dog
  Animal <|-- Cat
  Owner "1" --> "*" Dog
  Owner "1" --> "0..1" Cat`)
    expect(out.match(/ 1(\s|$)/g)?.length).toBe(1)
    expect(out).toContain('▼ *')
    expect(out).toContain('▼ 0..1')
  })

  it('puts each end\'s marker in SVG, and none on a plain link', () => {
    const both = renderMermaidSVG('classDiagram\n  Order *--o LineItem\n  Bar ()-- Foo')
    expect(both).toContain('marker-start="url(#cls-composition)" marker-end="url(#cls-aggregation)"')
    expect(both).toContain('marker-start="url(#cls-lollipop)"')
    const link = renderMermaidSVG('classDiagram\n  A -- B\n  C .. D')
    expect(link).not.toContain('marker-end=')
    expect(link).toContain('stroke-dasharray')
  })
})
