/**
 * Tests that a space inside an edge label hides the edge under it in box drawing.
 * A label centred on a vertical edge let the edge show through its spaces before,
 * so `n < 10` read as `n <│10`.
 */
import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

/** The line of the drawing that holds the text, with the text found in it */
function lineWith(art: string, text: RegExp): string {
  return art.split('\n').find(line => text.test(line)) ?? ''
}

describe('edge labels – spaces over an edge', () => {
  it('keeps the spaces of a state transition label on a vertical edge', () => {
    const art = renderMermaidASCII(`stateDiagram-v2
      state c <<choice>>
      [*] --> c
      c --> Small : n < 10
      c --> Large : n >= 10`, { colorMode: 'none' })
    expect(art).toContain('n < 10')
    expect(art).toContain('n >= 10')
    expect(lineWith(art, /n </)).not.toMatch(/n <\S/)
  })

  it('keeps the spaces of a flowchart label on a vertical edge', () => {
    const art = renderMermaidASCII(`graph TD
      A -->|a b c d| B`, { colorMode: 'none' })
    expect(art).toContain('a b c d')
  })

  it('leaves no stand-in for the spaces in the drawing', () => {
    const art = renderMermaidASCII(`graph TD
      A -->|a b| B`, { colorMode: 'none' })
    expect(art).not.toContain(' ')
  })
})
