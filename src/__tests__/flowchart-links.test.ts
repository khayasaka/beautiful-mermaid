import { describe, it, expect } from 'bun:test'
import { parseMermaid } from '../parser.ts'
import { renderMermaidASCII } from '../ascii/index.ts'
import { renderMermaidSVG } from '../index.ts'
import { layoutGraphSync } from '../layout-engine.ts'

/** Each edge as source, its start marker, style, end marker and target, such as "A-solid-circle>B" */
const edgesOf = (text: string): string[] =>
  parseMermaid(text).edges.map(e =>
    `${e.source}${e.hasArrowStart ? `<${e.startKind ?? 'arrow'}` : ''}-${e.style}-${e.hasArrowEnd ? `${e.endKind ?? 'arrow'}>` : ''}${e.target}${e.label ? `|${e.label}|` : ''}`)

const render = (text: string): string =>
  renderMermaidASCII(text, { colorMode: 'none' }).replace(/ +$/gm, '').trimEnd()

describe('flowchart links – reading them as Mermaid does', () => {
  it('reads circle and cross ends, which dropped the node after them before', () => {
    expect(edgesOf('graph LR\n  A --o B\n  A --x C\n  A --> D')).toEqual([
      'A-solid-circle>B', 'A-solid-cross>C', 'A-solid-arrow>D',
    ])
  })

  it('puts a marker at the start only where it matches the end, as Mermaid does', () => {
    expect(edgesOf('graph LR\n  A o--o B\n  A x--x C\n  A <--> D\n  A o--> E\n  A <--- F')).toEqual([
      'A<circle-solid-circle>B', 'A<cross-solid-cross>C', 'A<arrow-solid-arrow>D', 'A-solid-arrow>E', 'A-solid-F',
    ])
  })

  it('reads longer links, thick and dotted ones with any end, and labels in pipes', () => {
    expect(edgesOf('graph LR\n  A ---> B\n  B -..-> C\n  C ==o D\n  D -.-x E\n  E ===|t| F')).toEqual([
      'A-solid-arrow>B', 'B-dotted-arrow>C', 'C-thick-circle>D', 'D-dotted-cross>E', 'E-thick-F|t|',
    ])
  })

  it('reads labels written inside links, with their ends', () => {
    expect(edgesOf('graph LR\n  A -- yes --o B\n  B x-- t --x C\n  C -. maybe .-> D\n  D == go ==> E')).toEqual([
      'A-solid-circle>B|yes|', 'B<cross-solid-cross>C|t|', 'C-dotted-arrow>D|maybe|', 'D-thick-arrow>E|go|',
    ])
  })

  it('keeps the nodes of an invisible link (~~~) but draws no edge', () => {
    const graph = parseMermaid('graph LR\n  A ~~~ B')
    expect([...graph.nodes.keys()]).toEqual(['A', 'B'])
    expect(graph.edges).toEqual([])
  })

  it('is in error for links Mermaid rejects or this parser cannot read, rather than dropping the node after them', () => {
    expect(() => parseMermaid('graph LR\n  A -- t ==> B')).toThrow()
    expect(() => parseMermaid('graph LR\n  A o-- t --> B')).toThrow()
    expect(() => parseMermaid('graph LR\n  A <-- B')).toThrow()
    expect(() => parseMermaid('graph LR\n  A --=> B')).toThrow()
  })
})

describe('flowchart links – drawing their ends', () => {
  it('draws circle and cross ends in box drawing', () => {
    expect(render('graph LR\n  A --o B\n  B x--x C')).toBe([
      '┌───┐     ┌───┐     ┌───┐',
      '│   │     │   │     │   │',
      '│ A ├────●│ B ×────×│ C │',
      '│   │     │   │     │   │',
      '└───┘     └───┘     └───┘',
    ].join('\n'))
  })

  it('gives bundled lines without arrows no arrow head where they meet', () => {
    expect(render('graph TD\n  A --- C\n  B --- C')).not.toMatch(/[▼▲►◄]/)
  })

  it('does not bundle lines with different ends, so each keeps its own', () => {
    const art = render('graph TD\n  A --> C\n  B --- C')
    expect(art.match(/▼/g)?.length).toBe(1)
  })

  it('draws circle and cross markers in SVG, defined only where a link uses them', () => {
    const svg = renderMermaidSVG('graph LR\n  A --o B\n  A x--x C')
    expect(svg).toContain('marker-end="url(#circle-end)"')
    expect(svg).toContain('marker-start="url(#cross-start)"')
    expect(svg).toContain('marker-end="url(#cross-end)"')
    expect(svg).toContain('<marker id="circle-end"')
    expect(renderMermaidSVG('graph LR\n  A --> B')).not.toContain('circle-end')
  })

  it('does not bundle edges with different start markers in SVG, so each marker has its own point', () => {
    const positioned = layoutGraphSync(parseMermaid('graph TD\n  A o--o B\n  A x--x C\n  A <--> D'))
    const starts = positioned.edges.map(e => `${Math.round(e.points[0]!.x)},${Math.round(e.points[0]!.y)}`)
    expect(new Set(starts).size).toBe(3)
  })

  it('still bundles edges that start plainly from one node', () => {
    const positioned = layoutGraphSync(parseMermaid('graph TD\n  A --> B\n  A --> C\n  A --> D'))
    const starts = positioned.edges.map(e => `${Math.round(e.points[0]!.x)},${Math.round(e.points[0]!.y)}`)
    expect(new Set(starts).size).toBe(1)
  })
})
