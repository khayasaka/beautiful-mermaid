import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

// Lines are compared without the spaces the canvas pads them with
const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii }).replace(/ +$/gm, '').trimEnd()

describe('class diagram – ASCII routing of several lines from one box', () => {
  it('keeps an inheritance marker that another line from the same box would cover, and branches the subclasses from it', () => {
    expect(render(`classDiagram
  class Order {
    +int id
    +total() Money
  }
  Customer <|-- Member
  Customer <|-- Guest
  Customer --> Order
  Order o-- LineItem`)).toBe([
      '┌──────────┐',
      '│ Customer │',
      '└──────────┘',
      '        │ △',
      '        │ └───────────────┬────────────┐',
      '        ▼                 │            │',
      '┌───────────────┐    ┌────────┐    ┌───────┐',
      '│ Order         │    │ Member │    │ Guest │',
      '├───────────────┤    └────────┘    └───────┘',
      '│ +id: int      │',
      '├───────────────┤',
      '│ +total: Money │',
      '└───────────────┘',
      '        ◇',
      '      ┌─┘',
      '      │',
      '┌──────────┐',
      '│ LineItem │',
      '└──────────┘',
    ].join('\n'))
  })

  it('gives each marker its own point and each line its own row, so no line runs into another', () => {
    expect(render(`classDiagram
  Animal <|-- Dog
  Animal <|-- Cat
  Animal *-- Heart
  Animal o-- Owner
  Animal ..> Food`)).toBe([
      '┌────────┐',
      '│ Animal │',
      '└────────┘',
      '  △ ◆ ◇ ┊',
      '  │ │ │ └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐',
      '  │ │ └────────────────────────────────┐            ┊',
      '  │ └─────────────────────┐            │            ┊',
      '  └┬──────────┐           │            │            ┊',
      '   │          │           │            │            ▼',
      '┌─────┐    ┌─────┐    ┌───────┐    ┌───────┐    ┌──────┐',
      '│ Dog │    │ Cat │    │ Heart │    │ Owner │    │ Food │',
      '└─────┘    └─────┘    └───────┘    └───────┘    └──────┘',
    ].join('\n'))
  })

  it('branches lines pointing up into one marker as well', () => {
    expect(render(`classDiagram
  Bird ..|> Flyable
  Plane ..|> Flyable`)).toBe([
      '┌─────────┐',
      '│ Flyable │',
      '└─────────┘',
      '     △',
      '    ┌┴╌╌╌╌╌╌╌╌╌╌┐',
      '    ┊           ┊',
      '┌──────┐    ┌───────┐',
      '│ Bird │    │ Plane │',
      '└──────┘    └───────┘',
    ].join('\n'))
  })

  it('draws the same in ASCII characters, with + where lines branch', () => {
    expect(render(`classDiagram
  Customer <|-- Member
  Customer <|-- Guest
  Customer --> Order`, true)).toBe([
      '+----------+',
      '| Customer |',
      '+----------+',
      '        ^ |',
      '        | ----------------------',
      '     ---+----------            |',
      '     |            |            v',
      '+--------+    +-------+    +-------+',
      '| Member |    | Guest |    | Order |',
      '+--------+    +-------+    +-------+',
    ].join('\n'))
  })
})
