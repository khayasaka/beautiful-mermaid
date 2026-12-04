import { describe, it, expect } from 'bun:test'
import { parseMermaid } from '../parser.ts'
import { splitLinkedSubgraphs } from '../ascii/sections.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** Each section's edges as "source>target", and its frames' labels */
const sectionsOf = (text: string): Array<{ edges: string[]; frames: string[] }> =>
  splitLinkedSubgraphs(parseMermaid(text)).map(g => ({
    edges: g.edges.map(e => `${e.source}>${e.target}`),
    frames: g.subgraphs.map(sg => sg.label),
  }))

const render = (text: string): string =>
  renderMermaidASCII(text, { colorMode: 'none' }).replace(/ +$/gm, '').trimEnd()

describe('flowchart – edges to subgraphs in box drawing', () => {
  it('draws an edge to a subgraph, dropped before, to a box for it, and its contents in a section below', () => {
    const source = `graph TD
  X --> S
  subgraph S [Shop]
    A --> B
  end
  S --> Y`
    const sections = render(source).split('\n\n')
    expect(sections.length).toBe(2)
    const [top, inner] = sections as [string, string]
    expect(top).toContain('│ Shop │')
    expect(top.match(/▼/g)?.length).toBe(2)
    // No box for S apart from the subgraph, as an edge written before it made a node S
    expect(top).not.toMatch(/│ S │/)
    expect(top).not.toContain(' A ')
    expect(inner.split('\n')[1]).toContain('Shop')
    expect(inner).toContain('│ A │')
    expect(inner).toContain('│ B │')
  })

  it('splits only the subgraphs an edge points to, keeping the others as frames, with edges from inside drawn from the split box', () => {
    expect(sectionsOf(`graph TD
  subgraph S [Shop]
    A --> B
  end
  subgraph P [Pay]
    C --> D
  end
  X --> S
  B --> C
  D --> Y`)).toEqual([
      // B --> C leaves the split Shop, so it is drawn from Shop's box; Pay stays a frame
      { edges: ['C>D', 'X>S', 'S>C', 'D>Y'], frames: ['Pay'] },
      { edges: ['A>B'], frames: ['Shop'] },
    ])
  })

  it('draws a flowchart without edges to subgraphs in one piece, as before', () => {
    const source = 'graph TD\n  subgraph S [Shop]\n    A --> B\n  end\n  X --> A'
    expect(sectionsOf(source)).toEqual([{ edges: ['A>B', 'X>A'], frames: ['Shop'] }])
    expect(render(source)).not.toContain('\n\n')
  })
})
