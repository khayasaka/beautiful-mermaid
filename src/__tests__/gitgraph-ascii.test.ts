import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii })

const MERGE = `gitGraph
  commit id: "a1"
  branch develop
  commit id: "b1"
  checkout main
  commit id: "a2"
  checkout develop
  commit id: "b2"
  checkout main
  merge develop id: "m1"`

const CHERRY_PICK = `gitGraph
  commit id: "ZERO"
  branch develop
  commit id: "A"
  checkout main
  commit id: "ONE"
  cherry-pick id: "A"
  checkout develop
  commit id: "B"`

describe('gitGraph – ASCII rendering', () => {
  it('draws one commit per row, the newest on top, with lanes per branch', () => {
    expect(render(MERGE)).toBe([
      '◎─╮  m1 (main)',
      '│ ●  b2 (develop)',
      '● │  a2',
      '│ ●  b1',
      '●─╯  a1',
    ].join('\n'))
  })

  it('draws a cherry-pick with a dotted line and its tag', () => {
    expect(render(CHERRY_PICK)).toBe([
      '  ●  B (develop)',
      '○┄┤  (main) [cherry-pick:A]',
      '● │  ONE',
      '│ ●  A',
      '●─╯  ZERO',
    ].join('\n'))
  })

  it('uses plain characters with useAscii', () => {
    expect(render(MERGE, true)).toBe([
      '@-+  m1 (main)',
      '| *  b2 (develop)',
      '* |  a2',
      '| *  b1',
      '*-+  a1',
    ].join('\n'))
    expect(render(CHERRY_PICK, true).split('\n')[1]).toBe('o.+  (main) [cherry-pick:A]')
  })

  it('marks commits by type and writes tags', () => {
    const art = render(`gitGraph
  commit id: "n" tag: "v1"
  commit id: "r" type: REVERSE
  commit id: "h" type: HIGHLIGHT tag: "a" tag: "b"`)
    expect(art.split('\n')).toEqual([
      '■  h (main) [a] [b]',
      '⊗  r',
      '●  n [v1]',
    ])
  })

  it('leaves out the ids it made up', () => {
    expect(render(`gitGraph
  commit
  commit id: "x"`)).toBe('●  x (main)\n●')
  })

  it('draws newest on top whatever the direction written', () => {
    const lr = render(MERGE)
    expect(render(MERGE.replace('gitGraph', 'gitGraph TB:'))).toBe(lr)
    expect(render(MERGE.replace('gitGraph', 'gitGraph BT:'))).toBe(lr)
  })

  it('joins lines meeting on a row and crosses the lanes between', () => {
    // feature turns off main's first commit across develop's lane, which runs on above it
    const art = render(`gitGraph
  commit id: "a"
  branch develop
  commit id: "d1"
  checkout main
  branch feature order: 2
  commit id: "f1"
  checkout develop
  commit id: "d2"
  checkout main
  merge feature id: "m"`)
    expect(art).toBe([
      '◎───╮  m (main)',
      '│ ● │  d2 (develop)',
      '│ │ ●  f1 (feature)',
      '│ ● │  d1',
      '●─┴─╯  a',
    ].join('\n'))
  })

  it('names a branch without commits on the commit it was made from', () => {
    expect(render(`gitGraph
  commit id: "a"
  branch develop
  checkout main
  commit id: "b"`)).toBe('●  b (main)\n●  a (develop)')
  })

  it('keeps lanes in the order of branch `order`', () => {
    const art = render(`gitGraph
  commit id: "a"
  branch one order: 2
  commit id: "o"
  checkout main
  branch two order: 1
  commit id: "t"`)
    expect(art.split('\n')).toEqual([
      '  ●    t (two)',
      '  │ ●  o (one)',
      '●─┴─╯  a (main)',
    ])
  })

  it('fails as the parser does on a bad graph', () => {
    expect(() => render('gitGraph\n  checkout nowhere')).toThrow()
  })
})
