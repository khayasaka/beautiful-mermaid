/**
 * Tests for ER relationships written with Mermaid's aliases and other forms of its
 * grammar (erDiagram.jison): cardinality words, `to` and `optionally to`, `.-` and `-.`,
 * quoted names, entity aliases and entities on their own lines. A relationship or an
 * entity block that cannot be read fails, so the diagram is left as code rather than
 * drawn with it missing.
 */
import { describe, it, expect } from 'bun:test'
import { parseErDiagram } from '../er/parser.ts'
import { renderMermaidASCII } from '../ascii/index.ts'
import { renderMermaidSVG } from '../index.ts'

/** Helper to parse — preprocesses text the same way index.ts does */
function parse(text: string) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  return parseErDiagram(lines)
}

describe('ER aliases – cardinalities and line styles', () => {
  it('reads cardinality words and `to`', () => {
    const d = parse(`erDiagram
      CUSTOMER only one to zero or more ORDER : places
      ORDER one or more to one or zero ITEM : has`)
    expect(d.relationships).toHaveLength(2)
    expect(d.relationships[0]).toMatchObject({ entity1: 'CUSTOMER', entity2: 'ORDER', cardinality1: 'one', cardinality2: 'zero-many', identifying: true, label: 'places' })
    expect(d.relationships[1]).toMatchObject({ cardinality1: 'many', cardinality2: 'zero-one' })
  })

  it('reads every alias Mermaid has, in any case', () => {
    const cases: Array<[string, string]> = [
      ['one', 'one'], ['only one', 'one'], ['1', 'one'], ['||', 'one'],
      ['zero or one', 'zero-one'], ['one or zero', 'zero-one'], ['|o', 'zero-one'], ['o|', 'zero-one'],
      ['one or more', 'many'], ['one or many', 'many'], ['many(1)', 'many'], ['1+', 'many'], ['}|', 'many'], ['|{', 'many'],
      ['zero or more', 'zero-many'], ['zero or many', 'zero-many'], ['many', 'zero-many'], ['many(0)', 'zero-many'], ['0+', 'zero-many'], ['}o', 'zero-many'], ['o{', 'zero-many'],
    ]
    for (const [word, cardinality] of cases) {
      const d = parse(`erDiagram\n  A ${word.toUpperCase()} to ${word} B : x`)
      expect([word, d.relationships[0]?.cardinality1, d.relationships[0]?.cardinality2]).toEqual([word, cardinality, cardinality])
    }
  })

  it('reads the non-identifying line styles', () => {
    for (const style of ['..', '.-', '-.', 'optionally to']) {
      const d = parse(`erDiagram\n  A ||${style === 'optionally to' ? ' optionally to ' : style}o{ B : x`)
      expect([style, d.relationships[0]?.identifying]).toEqual([style, false])
    }
  })
})

describe('ER aliases – names and entities', () => {
  it('reads quoted names with spaces and an entity alias', () => {
    const d = parse(`erDiagram
      p[Person] {
        string name
      }
      "LINE ITEM" }|--|| p : "is for"`)
    expect(d.entities.map(e => [e.id, e.label])).toEqual([['p', 'Person'], ['LINE ITEM', 'LINE ITEM']])
    expect(d.entities[0]!.attributes).toHaveLength(1)
    expect(d.relationships[0]).toMatchObject({ entity1: 'LINE ITEM', entity2: 'p', label: 'is for' })
  })

  it('draws an entity named on its own line, and skips :::class', () => {
    const d = parse(`erDiagram
      LONELY
      EMPTY {}
      A:::warm ||--o{ B : x`)
    expect(d.entities.map(e => e.id)).toEqual(['LONELY', 'EMPTY', 'A', 'B'])
    const art = renderMermaidASCII(`erDiagram\n  LONELY\n  A ||--o{ B : x`, { colorMode: 'none' })
    expect(art).toContain('LONELY')
  })

  it('skips statements it does not draw', () => {
    const d = parse(`erDiagram
      title Orders
      direction LR
      classDef warm fill:#f96
      A ||--o{ B : x`)
    expect(d.entities.map(e => e.id)).toEqual(['A', 'B'])
  })
})

describe('ER pictures – the marks of the crow\'s foot notation', () => {
  // Bars and the crow's foot's three lines are <line>s; circles are <circle>s. Both ends get the same mark.
  // The entities' own lines (the divider under each header) are counted in a diagram without the relationship
  const count = (svg: string, tag: string) => svg.match(new RegExp(`<${tag} `, 'g'))?.length ?? 0
  const entityLines = count(renderMermaidSVG('erDiagram\n  A\n  B'), 'line')
  const marks = (symbol: string) => {
    const svg = renderMermaidSVG(`erDiagram\n  A ${symbol}--${symbol.split('').reverse().join('').replace('}', '{')} B : x`)
    return { lines: count(svg, 'line') - entityLines, circles: count(svg, 'circle') }
  }

  it('draws two bars for exactly one, and a bar and a circle for zero or one', () => {
    expect(marks('||')).toEqual({ lines: 4, circles: 0 })
    expect(marks('|o')).toEqual({ lines: 2, circles: 2 })
  })

  it('draws a crow\'s foot with a bar for one or more, and with a circle for zero or more', () => {
    expect(marks('}|')).toEqual({ lines: 8, circles: 0 })
    expect(marks('}o')).toEqual({ lines: 6, circles: 2 })
  })
})

describe('ER aliases – errors, so the diagram stays code', () => {
  it('fails on a relationship it cannot read, rather than dropping it', () => {
    expect(() => parse(`erDiagram\n  A ||--x{ B : x`)).toThrow()
    expect(() => parse(`erDiagram\n  A has to B : x`)).toThrow()
  })

  it('fails on the MD_PARENT cardinality, which has no marker here', () => {
    expect(() => parse(`erDiagram\n  A u--o{ B : x`)).toThrow()
  })

  it('fails on an entity block it cannot read, rather than dropping it with its attributes', () => {
    expect(() => parse(`erDiagram\n  user/admin {\n    string name\n  }`)).toThrow()
  })
})
