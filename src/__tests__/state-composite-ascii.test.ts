import { describe, it, expect } from 'bun:test'
import { parseMermaid } from '../parser.ts'
import { splitStateComposites } from '../ascii/sections.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** Each section's transitions as "source>target" */
const sectionsOf = (text: string): string[][] =>
  splitStateComposites(parseMermaid(text)).map(g => g.edges.map(e => `${e.source}>${e.target}`))

const render = (text: string): string =>
  renderMermaidASCII(text, { colorMode: 'none' }).replace(/ +$/gm, '').trimEnd()

const ACTIVE = `stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Low
    Low --> High
  }
  Active --> Done`

describe('state diagram – composite states in box drawing', () => {
  it('draws the top level with the composite as a state, then its contents in a frame of its own', () => {
    const sections = render(ACTIVE).split('\n\n')
    expect(sections.length).toBe(2)
    const [top, inner] = sections as [string, string]
    // The transitions to and from the composite itself, dropped before, are drawn
    expect(top).toContain('│ Active │')
    expect(top).toContain('│  Done  │')
    expect(top.match(/▼/g)?.length).toBe(2)
    // The composite's states are only in its own section, framed and titled with its name
    expect(top).not.toContain('Low')
    expect(inner.split('\n')[1]).toContain('Active')
    expect(inner).toContain('Low')
    expect(inner).toContain('High')
    expect(inner).not.toContain('Done')
  })

  it('keeps a state outside a composite out of its frame', () => {
    const sections = render(`stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Low
  }
  Active --> Done
  Done --> Idle`).split('\n\n')
    expect(sections[1]).not.toContain('Idle')
    expect(sections[1]).not.toContain('Done')
  })

  it('puts each transition at the level where both its ends are seen, nested composites as states', () => {
    expect(sectionsOf(`stateDiagram-v2
  [*] --> Outer
  state Outer {
    [*] --> Inner
    state Inner {
      [*] --> Deep
      Deep --> [*]
    }
    Inner --> Next
  }
  Idle --> Next
  Outer --> [*]`)).toEqual([
      // Idle --> Next reaches Next's composite at the top
      // End pseudostates are numbered in document order: Deep's [*] comes first
      ['_start>Outer', 'Idle>Outer', 'Outer>_end2'],
      ['_start2>Inner', 'Inner>Next'],
      ['_start3>Deep', 'Deep>_end'],
    ])
  })

  it('draws a state diagram without composites in one piece, as before', () => {
    const art = render('stateDiagram-v2\n  [*] --> A\n  A --> B')
    expect(art).not.toContain('\n\n')
    expect(sectionsOf('stateDiagram-v2\n  [*] --> A\n  A --> B')).toEqual([['_start>A', 'A>B']])
  })
})
