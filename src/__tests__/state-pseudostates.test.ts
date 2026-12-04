/**
 * Tests for the fork, join and choice pseudostates of state diagrams: read as Mermaid
 * reads them, drawn as a bar and a diamond in pictures, and as a filled bar and a
 * diamond-cornered box in box drawing, rather than as plain states named after their ids.
 */
import { describe, it, expect } from 'bun:test'
import { parseMermaid } from '../parser.ts'
import { renderMermaidSVG } from '../index.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

const FORK_JOIN = `stateDiagram-v2
  state f <<fork>>
  state j <<join>>
  [*] --> f
  f --> A
  f --> B
  A --> j
  B --> j
  j --> [*]`

describe('state pseudostates – reading', () => {
  it('reads <<fork>>, <<join>> and <<choice>> as pseudostates without labels', () => {
    const g = parseMermaid(`stateDiagram-v2
      state f <<fork>>
      state j <<join>>
      state c <<choice>>
      [*] --> f
      f --> j
      j --> c`)
    expect(g.nodes.get('f')).toEqual({ id: 'f', label: '', shape: 'state-fork' })
    expect(g.nodes.get('j')).toEqual({ id: 'j', label: '', shape: 'state-fork' })
    expect(g.nodes.get('c')).toEqual({ id: 'c', label: '', shape: 'state-choice' })
  })

  it('reads the [[fork]] form and ignores the case of the marker', () => {
    const g = parseMermaid(`stateDiagram-v2
      state f [[FORK]]
      state c <<Choice>>
      f --> c`)
    expect(g.nodes.get('f')!.shape).toBe('state-fork')
    expect(g.nodes.get('c')!.shape).toBe('state-choice')
  })

  it('turns a state used before its declaration into the pseudostate', () => {
    const g = parseMermaid(`stateDiagram-v2
      A --> c
      state c <<choice>>`)
    expect(g.nodes.get('c')).toEqual({ id: 'c', label: '', shape: 'state-choice' })
  })

  it('adds a declared pseudostate where a transition first uses it, so [*] stays first', () => {
    const g = parseMermaid(FORK_JOIN)
    expect([...g.nodes.keys()]).toEqual(['_start', 'f', 'A', 'B', 'j', '_end'])
  })

  it('keeps a declared pseudostate no transition uses', () => {
    const g = parseMermaid(`stateDiagram-v2
      state f <<fork>>
      A --> B`)
    expect([...g.nodes.keys()]).toEqual(['A', 'B', 'f'])
  })

  it('puts a pseudostate in the composite state it is declared in', () => {
    const g = parseMermaid(`stateDiagram-v2
      state Outer {
        state c <<choice>>
        [*] --> c
        c --> X
      }`)
    expect(g.subgraphs[0]!.nodeIds).toContain('c')
  })
})

describe('state pseudostates – pictures', () => {
  it('draws a fork as a filled bar, upright in LR, and a choice as a diamond', () => {
    const td = renderMermaidSVG(FORK_JOIN)
    expect(td).toMatch(/<rect [^>]*width="70" height="10"[^>]*fill="var\(--_text\)"/)
    const lr = renderMermaidSVG(FORK_JOIN.replace('stateDiagram-v2', 'stateDiagram-v2\n  direction LR'))
    expect(lr).toMatch(/<rect [^>]*width="10" height="70"[^>]*fill="var\(--_text\)"/)
    const choice = renderMermaidSVG(`stateDiagram-v2
      state c <<choice>>
      [*] --> c
      c --> X`)
    expect(choice).toContain('<polygon')
    // The pseudostates' ids are not drawn as labels
    expect(td).not.toMatch(/>f</)
    expect(choice).not.toMatch(/>c</)
  })
})

describe('state pseudostates – box drawing', () => {
  it('draws fork and join as filled bars, and keeps [*] at the top', () => {
    const art = renderMermaidASCII(FORK_JOIN, { colorMode: 'none' })
    const lines = art.split('\n')
    expect(lines[0]!.trim()).toBe('●')
    expect(art).toContain('━━━━━━━')
    // The ids are not drawn
    expect(art).not.toMatch(/│ f │|│ j │/)
  })

  it('draws the bar upright in LR', () => {
    const art = renderMermaidASCII(FORK_JOIN.replace('stateDiagram-v2', 'stateDiagram-v2\n  direction LR'), { colorMode: 'none' })
    expect(art).toContain('┃┃┃')
    expect(art).not.toContain('━━━')
  })

  it('draws a choice as a box with diamond corners and no label', () => {
    const art = renderMermaidASCII(`stateDiagram-v2
      state c <<choice>>
      [*] --> c
      c --> X`, { colorMode: 'none' })
    expect(art).toContain('◇')
    expect(art).not.toMatch(/│\s*c\s*│/)
  })
})
