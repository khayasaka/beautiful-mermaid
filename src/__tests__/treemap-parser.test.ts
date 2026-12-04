import { describe, it, expect } from 'bun:test'
import { nodeValue, parseTreemapDiagram } from '../treemap/parser.ts'

// The parser needs the indentation, so the lines are passed as written
const parse = (text: string) => parseTreemapDiagram(text.split('\n'))

describe('parseTreemapDiagram', () => {
  it('parses the basic example from the Mermaid docs', () => {
    const c = parse(`treemap-beta
"Category A"
    "Item A1": 10
    "Item A2": 20
"Category B"
    "Item B1": 15
    "Item B2": 25`)
    expect(c.roots).toEqual([
      { name: 'Category A', children: [{ name: 'Item A1', value: 10 }, { name: 'Item A2', value: 20 }] },
      { name: 'Category B', children: [{ name: 'Item B1', value: 15 }, { name: 'Item B2', value: 25 }] },
    ])
  })

  it('nests sections by indentation and sums their leaves', () => {
    const c = parse(`treemap-beta
"Products"
    "Electronics"
        "Phones": 50
        "Computers": 30
        "Accessories": 20
    "Clothing"
        "Men's": 40
        "Women's": 40`)
    const products = c.roots[0]!
    expect(products.children!.map(n => n.name)).toEqual(['Electronics', 'Clothing'])
    expect(products.children![0]!.children!.map(n => n.name)).toEqual(['Phones', 'Computers', 'Accessories'])
    expect(nodeValue(products)).toBe(180)
    expect(nodeValue(products.children![1]!)).toBe(80)
  })

  it('reads classes and classDefs as in the styling example', () => {
    const c = parse(`treemap-beta
"Section 1"
    "Leaf 1.1": 12
    "Section 1.2":::class1
      "Leaf 1.2.1": 12
"Section 2"
    "Leaf 2.1": 20:::class1
    "Leaf 2.2": 25
    "Leaf 2.3": 12

classDef class1 fill:red,color:blue,stroke:#FFD600;`)
    expect(c.roots[0]!.children![1]).toEqual({
      name: 'Section 1.2', className: 'class1', children: [{ name: 'Leaf 1.2.1', value: 12 }],
    })
    expect(c.roots[1]!.children![0]).toEqual({ name: 'Leaf 2.1', value: 20, className: 'class1' })
    expect(c.classDefs).toEqual({ class1: ['fill:red', 'color:blue', 'stroke:#FFD600'] })
  })

  it('reads a classDef written before its use, without a semicolon or without styles', () => {
    const c = parse(`treemap-beta
classDef important fill:#f96,stroke:#333,stroke-width:2px
  classDef plain
"A": 1:::important`)
    expect(c.classDefs).toEqual({ important: ['fill:#f96', 'stroke:#333', 'stroke-width:2px'], plain: [] })
    expect(c.roots[0]!.className).toBe('important')
  })

  it('adds the styles of a class defined twice, and keeps "\\," as a comma', () => {
    const c = parse(String.raw`treemap-beta
"A": 1
classDef c1 fill:red;
classDef c1 font-family:a\,b;`)
    expect(c.classDefs.c1).toEqual(['fill:red', 'font-family:a,b'])
  })

  it('keeps a class that no classDef defines on the node', () => {
    const c = parse('treemap-beta\n"A": 1:::nope')
    expect(c.roots[0]).toEqual({ name: 'A', value: 1, className: 'nope' })
    expect(c.classDefs).toEqual({})
  })

  it('reads the treemap header, single quotes and both separators', () => {
    const c = parse(`treemap
'A': 1
"B", 2
"C" : 3
"D":4
"": 5`)
    expect(c.roots).toEqual([
      { name: 'A', value: 1 },
      { name: 'B', value: 2 },
      { name: 'C', value: 3 },
      { name: 'D', value: 4 },
      { name: '', value: 5 },
    ])
  })

  it('reads values as Mermaid does: commas dropped, then parseFloat', () => {
    const c = parse(`treemap-beta
"a": 1,000
"b": 1_000
"c": 1.5
"d": .5
"e": 1.2.3
"f": 0`)
    expect(c.roots.map(n => n.value)).toEqual([1000, 1, 1.5, 0.5, 1.2, 0])
  })

  it('puts a line indented under a leaf into the section above the leaf', () => {
    const c = parse(`treemap-beta
"S"
  "A": 1
    "B": 2`)
    expect(c.roots).toEqual([{ name: 'S', children: [{ name: 'A', value: 1 }, { name: 'B', value: 2 }] }])
  })

  it('keeps a section with no children, and counts a tab as one', () => {
    const c = parse('treemap-beta\n"Empty"\n"S"\n\t"A": 1')
    expect(c.roots).toEqual([
      { name: 'Empty', children: [] },
      { name: 'S', children: [{ name: 'A', value: 1 }] },
    ])
    expect(nodeValue(c.roots[0]!)).toBe(0)
  })

  it('reads a title anywhere, the last one winning, and drops accTitle and accDescr', () => {
    const c = parse(`treemap-beta
title First
accTitle: t
accDescr {
  line 1
  line 2
}
accDescr: d
"S"
  title 予算
  "A": 1`)
    expect(c.title).toBe('予算')
    expect(c.roots).toEqual([{ name: 'S', children: [{ name: 'A', value: 1 }] }])
  })

  it('reads an empty title and an empty chart', () => {
    expect(parse('treemap-beta\ntitle\n"A": 1').title).toBe('')
    expect(parse('treemap-beta')).toEqual({ roots: [], classDefs: {} })
  })

  it('ignores whitespace and comments that Mermaid fails on', () => {
    const c = parse(
      '  treemap-beta   \r\n' +
      '  "S"  \r\n' +
      '      \r\n' +
      '    %% an indented comment\r\n' +
      '    "A": 1   %% a trailing comment\r\n' +
      '    "B %% C": 2\r\n'
    )
    expect(c.roots).toEqual([{ name: 'S', children: [{ name: 'A', value: 1 }, { name: 'B %% C', value: 2 }] }])
  })

  it('reads names in Japanese and with spaces', () => {
    expect(parse('treemap-beta\n"フォルダー A": 3').roots).toEqual([{ name: 'フォルダー A', value: 3 }])
  })

  // Each of these fails in @mermaid-js/parser 2.0.1 too
  const failing: Array<[string, string]> = [
    ['a negative value', '"A": -5'],
    ['an unquoted name', 'A: 10'],
    ['a class after a leaf name', '"A":::c1: 10'],
    ['a space before a class', '"A": 10 :::c1'],
    ['a semicolon after a value', '"A": 1;'],
    ['a value that is only "_"', '"A": _'],
    ['a value that is only ","', '"A": ,'],
    ['a capitalized title', 'Title t'],
    ['a capitalized classDef', 'ClassDef c1 fill:red;'],
    ['a classDef whose class name has one character', 'classDef c fill:red;'],
  ]
  for (const [what, line] of failing) {
    it(`fails on ${what}`, () => {
      expect(() => parse(`treemap-beta\n${line}`)).toThrow()
    })
  }

  it('fails on a capitalized header and on text after the header', () => {
    expect(() => parse('TREEMAP-BETA\n"A": 1')).toThrow()
    expect(() => parse('treemap-beta foo\n"A": 1')).toThrow()
  })

  // Mermaid takes a second item after a space on the same line; one item per line is read here
  it('fails on two items on one line', () => {
    expect(() => parse('treemap-beta\n"A": 1 "B": 2')).toThrow()
  })
})
