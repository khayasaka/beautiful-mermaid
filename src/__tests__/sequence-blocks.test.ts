/**
 * Tests for sequence diagram blocks read as Mermaid reads them: keywords end at a
 * word boundary and ignore case, each divider belongs to its own block, and a block
 * left open or an `end` without one fails rather than dropping the block.
 */
import { describe, it, expect } from 'bun:test'
import { parseSequenceDiagram } from '../sequence/parser.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** Helper to parse — preprocesses text the same way index.ts does */
function parse(text: string) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  return parseSequenceDiagram(lines)
}

describe('sequence blocks – critical and option', () => {
  it('reads option as a divider of critical, not as an opt block', () => {
    const d = parse(`sequenceDiagram
      A->>B: connect
      critical open
        B-->>A: ok
      option timeout
        B-->>A: retry
      end`)
    expect(d.blocks).toHaveLength(1)
    expect(d.blocks[0]!.type).toBe('critical')
    expect(d.blocks[0]!.label).toBe('open')
    expect(d.blocks[0]!.startIndex).toBe(1)
    expect(d.blocks[0]!.endIndex).toBe(2)
    expect(d.blocks[0]!.dividers).toEqual([{ index: 2, label: 'timeout' }])
  })

  it('draws the critical frame and its option in box drawing', () => {
    const art = renderMermaidASCII(`sequenceDiagram
      A->>B: connect
      critical open
        B-->>A: ok
      option timeout
        B-->>A: retry
      end`, { colorMode: 'none' })
    expect(art).toContain('critical [open]')
    expect(art).toContain('[timeout]')
    expect(art).not.toContain('opt [')
  })
})

describe('sequence blocks – keywords', () => {
  it('reads a participant whose name starts with a keyword as a participant', () => {
    const d = parse(`sequenceDiagram
      par first
        optimizer->>android: go
      and second
        looper->>android: also
      end`)
    expect(d.blocks).toHaveLength(1)
    expect(d.blocks[0]!.dividers).toHaveLength(1)
    expect(d.messages.map(m => m.from)).toEqual(['optimizer', 'looper'])
    expect(d.actors.map(a => a.id)).toEqual(['optimizer', 'android', 'looper'])
  })

  it('ignores the case of keywords', () => {
    const d = parse(`sequenceDiagram
      LOOP every second
        A->>B: tick
      END`)
    expect(d.blocks).toHaveLength(1)
    expect(d.blocks[0]!.type).toBe('loop')
    expect(d.blocks[0]!.label).toBe('every second')
  })

  it('reads par_over as par', () => {
    const d = parse(`sequenceDiagram
      par_over both
        A->>B: x
      and
        A->>C: y
      end`)
    expect(d.blocks[0]!.type).toBe('par')
    expect(d.blocks[0]!.label).toBe('both')
    expect(d.blocks[0]!.dividers).toHaveLength(1)
  })
})

describe('sequence blocks – errors, as in Mermaid', () => {
  it('fails on a divider outside its own block', () => {
    expect(() => parse(`sequenceDiagram
      alt yes
        A->>B: x
      option no
        A->>B: y
      end`)).toThrow()
    expect(() => parse(`sequenceDiagram
      else
      A->>B: x`)).toThrow()
  })

  it('fails on a divider of an outer block inside an inner one', () => {
    expect(() => parse(`sequenceDiagram
      alt yes
        loop again
          A->>B: x
        else no
          A->>B: y
        end
      end`)).toThrow()
  })

  it('fails on a block without end', () => {
    expect(() => parse(`sequenceDiagram
      critical open
        A->>B: x`)).toThrow()
  })

  it('fails on an end without a block', () => {
    expect(() => parse(`sequenceDiagram
      A->>B: x
      end`)).toThrow()
  })
})
