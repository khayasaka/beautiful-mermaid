import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

// Lines are compared without the spaces the canvas pads them with
const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii }).replace(/ +$/gm, '').trimEnd()

const count = (s: string, chars: RegExp): number => (s.match(chars) ?? []).length

describe('ER diagram – ASCII routing of relationships', () => {
  it('draws each relationship as its own line with whole labels, crossing none and overlapping none', () => {
    expect(render(`erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  PRODUCT |o--o| LINE_ITEM : "is in"
  CUSTOMER }|..|{ ADDRESS : "lives at"`)).toBe([
      '┌──────────┐        ┌───────┐        ┌───────────┐',
      '│ CUSTOMER ││─────○╟│ ORDER ││──────╟│ LINE_ITEM │',
      '└──────────┘ places └───────┘contains└───────────┘',
      '          ╧                              ─',
      '          ┊                              ○',
      '          ┊                              │',
      '          └╌╌╌╌┐                         │',
      '       lives at┊                         │',
      '┌─────────┐    ┊   ┌─────────┐           │',
      '│ PRODUCT ││○┐ └╌╌╟│ ADDRESS │           │',
      '└─────────┘  │     └─────────┘           │',
      '             │                           │',
      '             └───────────────────────────┘',
      '                           is in',
    ].join('\n'))
  })

  it('keeps the corners of two lines apart in ASCII, so they do not read as one line', () => {
    const out = render(`erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
  PRODUCT |o--o| LINE_ITEM : "is in"
  CUSTOMER }|..|{ ADDRESS : "lives at"`, true)
    expect(out).not.toContain('++')
    expect(out).toContain('lives at')
  })

  it('draws a relationship from an entity to itself between two of its sides', () => {
    expect(render(`erDiagram
  EMPLOYEE }o--o| EMPLOYEE : "reports to"
  EMPLOYEE ||--o{ DEPT : "works in"`)).toBe([
      '      ┌──────────┐          ┌──────┐',
      '   ┌○╟│ EMPLOYEE ││───────○╟│ DEPT │',
      '   │  └──────────┘ works in └──────┘',
      '   │      ─',
      '   │      ○',
      '   │      │',
      '   └──────┘',
      'reports to',
    ].join('\n'))
  })

  it('keeps every relationship and both of its markers when many meet at one entity', () => {
    const out = render(`erDiagram
  A ||--o{ B : ab
  A ||--o{ C : ac
  A ||--o{ D : ad
  B ||--o{ C : bc
  C ||--o{ D : cd
  D ||--o{ A : da
  B }o..o{ D : bd
  E ||--|| A : ea`)
    for (const label of ['ab', 'ac', 'ad', 'bc', 'cd', 'da', 'bd', 'ea']) {
      expect(out).toMatch(new RegExp(`(^|\\s)${label}(\\s|$)`, 'm'))
    }
    // Eight ends that may be zero, and eight that may be many
    expect(count(out, /○/g)).toBe(8)
    expect(count(out, /[╢╟╤╧]/g)).toBe(8)
  })

  it('keeps every line of a multi-line label', () => {
    const out = render(`erDiagram
  A ||--o{ B : "first<br>second"
  A ||--|| C : x`)
    expect(out).toMatch(/\bfirst\b/)
    expect(out).toMatch(/\bsecond\b/)
    expect(out).toMatch(/(^|\s)x(\s|$)/m)
  })
})
