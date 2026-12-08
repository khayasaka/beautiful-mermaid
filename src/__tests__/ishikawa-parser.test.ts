import { describe, it, expect } from 'bun:test'
import { parseIshikawaDiagram } from '../ishikawa/parser.ts'
import type { IshikawaNode } from '../ishikawa/types.ts'

/** The tree as indented lines, the effect first */
function outline(node: IshikawaNode, depth = 0): string[] {
  return [`${'  '.repeat(depth)}${node.text}`, ...node.children.flatMap(child => outline(child, depth + 1))]
}
const parse = (text: string) => outline(parseIshikawaDiagram(text).root)

describe('parseIshikawaDiagram', () => {
  // The three cases of Mermaid 12.4.1's ishikawa.spec.ts
  it('parses a basic hierarchy, the causes indented under the effect', () => {
    expect(parse(`ishikawa-beta
    Blurry Photo
        Process
            Out of focus
        User
            Shaky hands
`)).toEqual(['Blurry Photo', '  Process', '    Out of focus', '  User', '    Shaky hands'])
  })

  it('reads an unindented effect and causes', () => {
    expect(parse(`ishikawa-beta
Problem
Cause A
  Subcause A1
Cause B
`)).toEqual(['Problem', '  Cause A', '    Subcause A1', '  Cause B'])
  })

  it('reads an effect indented more than the causes', () => {
    expect(parse(`ishikawa-beta
    Problem
Cause A
  Subcause A1
Cause B
`)).toEqual(['Problem', '  Cause A', '    Subcause A1', '  Cause B'])
  })

  it('reads the example of the Mermaid documentation, the causes as deep as the effect', () => {
    expect(parse(`ishikawa-beta
    Blurry Photo
    Process
        Out of focus
    Equipment
        LENS
            Dirty lens
        SENSOR
            Dirty sensor
    Environment
        Too dark`)).toEqual([
      'Blurry Photo',
      '  Process', '    Out of focus',
      '  Equipment', '    LENS', '      Dirty lens', '    SENSOR', '      Dirty sensor',
      '  Environment', '    Too dark',
    ])
  })

  it('puts a cause under the nearest cause before it with a lower level, whatever the steps', () => {
    expect(parse('ishikawa-beta\nE\n  a\n       b\n     c\n   d\n  e')).toEqual(['E', '  a', '    b', '    c', '    d', '  e'])
  })

  it('makes a cause shallower than the first cause a main cause', () => {
    expect(parse('ishikawa-beta\n  E\n    a\n      b\n  c\nd')).toEqual(['E', '  a', '    b', '  c', '  d'])
  })

  it('counts a tab as one blank, as Mermaid does', () => {
    // The tab (1) is less deep than the two blanks of the first cause, so c is a main cause
    expect(parse('ishikawa-beta\nE\n  a\n   b\n\tc')).toEqual(['E', '  a', '    b', '  c'])
  })

  it('reads the header in any case, with or without -beta', () => {
    expect(parse('ISHIKAWA-BETA\n  E\n  a')).toEqual(['E', '  a'])
    expect(parse('Ishikawa\n  E\n  a')).toEqual(['E', '  a'])
  })

  it('reads text after the header as the effect', () => {
    expect(parse('ishikawa-beta Late delivery\n  Kitchen\n    Short-staffed')).toEqual(['Late delivery', '  Kitchen', '    Short-staffed'])
  })

  it('draws an effect with no causes', () => {
    expect(parse('ishikawa-beta\n  Only the effect')).toEqual(['Only the effect'])
  })

  it('skips comment lines, blank lines and trailing blanks, and keeps a %% later in a line', () => {
    expect(parse(`%% a comment before the header
ishikawa-beta   %% after the header

    E
    %% a comment
    a %% kept

        b
`)).toEqual(['E', '  a %% kept', '    b'])
  })

  it('keeps <br> and Japanese text as written', () => {
    expect(parse('ishikawa-beta\n  写真がぼやける\n  手ぶれ<br>シャッターが遅い')).toEqual(['写真がぼやける', '  手ぶれ<br>シャッターが遅い'])
  })

  it('reads CRLF line breaks', () => {
    expect(parse('ishikawa-beta\r\n  E\r\n  a\r\n    b\r\n')).toEqual(['E', '  a', '    b'])
  })

  it('rejects a text that starts with ishikawa, which Mermaid reads as the keyword', () => {
    expect(() => parseIshikawaDiagram('ishikawa-beta\n  E\n  Ishikawa method')).toThrow(/Line 3/)
    expect(() => parseIshikawaDiagram('ishikawa-beta ishikawa')).toThrow(/Line 1/)
    // Later in a text, the word is fine
    expect(parse('ishikawa-beta\n  E\n  Read about ishikawa')).toEqual(['E', '  Read about ishikawa'])
  })

  it('rejects a header with no node, and other headers', () => {
    expect(() => parseIshikawaDiagram('ishikawa-beta')).toThrow()
    expect(() => parseIshikawaDiagram('ishikawa-beta\n\n%% only a comment\n')).toThrow()
    expect(() => parseIshikawaDiagram('fishbone\n  E')).toThrow(/Invalid ishikawa header/)
  })
})
