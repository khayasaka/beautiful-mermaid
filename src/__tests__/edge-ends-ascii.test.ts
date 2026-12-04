import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

// Lines are compared without the spaces the canvas pads them with
const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii }).replace(/ +$/gm, '').trimEnd()

describe('flowchart and state diagram – ASCII ends of edges between the same nodes', () => {
  it('draws two edges in opposite directions as two lines, each with its own arrow and label', () => {
    expect(render(`graph TD
  A -->|go| B
  B -->|back| A`)).toBe([
      '┌────┐',
      '│    │',
      '│ A  │◄──┐',
      '│    │   │',
      '└──┬─┘   │',
      '   │     │',
      '  go     │',
      '   │     │',
      '   │     │',
      '   ▼   back',
      '┌────┐   │',
      '│    │   │',
      '│ B  ├───┘',
      '│    │',
      '└────┘',
    ].join('\n'))
  })

  it('does the same left to right, keeping the labels apart', () => {
    expect(render(`graph LR
  A -->|go| B
  B -->|back| A`)).toBe([
      '┌───┐      ┌───┐',
      '│   │      │   │',
      '│ A ├─go──►│ B │',
      '│   │      │   │',
      '└───┘      └─┬─┘',
      '  ▲          │',
      '  └──back────┘',
    ].join('\n'))
  })

  it('draws two transitions between two states in opposite directions as two lines', () => {
    expect(render(`stateDiagram-v2
  Idle --> Running : start
  Running --> Idle : stop`)).toBe([
      '╭─────────╮',
      '│         │',
      '│   Idle  │◄──┐',
      '│         │   │',
      '╰────┬────╯   │',
      '     │        │',
      '   start      │',
      '     │        │',
      '     │        │',
      '     ▼      stop',
      '╭─────────╮   │',
      '│         │   │',
      '│ Running ├───┘',
      '│         │',
      '╰─────────╯',
    ].join('\n'))
  })

  it('keeps the arrow head that a label on a short last segment would cover', () => {
    const out = render(`stateDiagram-v2
  direction LR
  Idle --> Running : start
  Running --> Idle : stop`)
    expect(out).toContain('▲')
    expect(out).toContain('stop')
  })

  it('draws two edges in the same direction as two lines, with both labels', () => {
    expect(render(`graph TD
  A -->|x| B
  A -->|y| B`)).toBe([
      '┌───┐',
      '│   │',
      '│ A ├─┐',
      '│   │ │',
      '└─┬─┘ │',
      '  │   y',
      '  x   │',
      '  │   │',
      '  │   │',
      '  ▼   │',
      '┌───┐ │',
      '│   │ │',
      '│ B │◄┘',
      '│   │',
      '└───┘',
    ].join('\n'))
  })

  it('keeps the arrow of a labeled edge going back up at the node it points to', () => {
    // The label used to widen the column of the nodes' right borders, leaving the arrow apart from A
    expect(render(`graph TD
  A --> B
  B --> C
  C -->|back| A`)).toContain('│ A │◄──┐')
  })

  it('finishes for edges back up to a node that others also point to', () => {
    // Bundling B --> A and C --> A routed them to a junction above the top row, and the search never ended
    const out = render(`graph TD
  A --> B
  B --> A
  B --> C
  C --> A`)
    expect(out).toContain('│ A │◄┐')
    expect(out).toContain('│ C ├─┘')
  })
})
