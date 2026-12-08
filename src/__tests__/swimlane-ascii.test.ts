import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'
import { cellWidth } from '../kanban/wrap.ts'

const render = (text: string, useAscii = false) => renderMermaidASCII(text, { colorMode: 'none', useAscii })

const ORDER = `swimlane-beta LR
  subgraph Customer
    Browse[Browse catalogue]
    Pay[Pay]
  end
  subgraph wh [Warehouse]
    Pick[Pick items]
  end
  subgraph Finance
    Invoice[Raise invoice]
  end
  Browse --> Pay
  Pay -->|paid| Pick
  Pay -.-> Invoice`

describe('swimlane – ASCII rendering', () => {
  it('lists each lane with its steps, and under each step the edges leaving it', () => {
    expect(render(ORDER)).toBe([
      'Customer',
      '├─ Browse catalogue',
      '│    ──► Pay',
      '└─ Pay',
      '     ─paid─► Pick items [Warehouse]',
      '     ┄┄► Raise invoice [Finance]',
      'Warehouse',
      '└─ Pick items',
      'Finance',
      '└─ Raise invoice',
    ].join('\n'))
  })

  it('draws with ASCII characters when asked', () => {
    expect(render(ORDER, true)).toBe([
      'Customer',
      '+- Browse catalogue',
      '|    --> Pay',
      '`- Pay',
      '     -paid-> Pick items [Warehouse]',
      '     ..> Raise invoice [Finance]',
      'Warehouse',
      '`- Pick items',
      'Finance',
      '`- Raise invoice',
    ].join('\n'))
  })

  it('draws the line and the ends of each kind of edge', () => {
    const out = render(`swimlane-beta
  subgraph lane1
    a --- b
    a ==> c
    a <--> d
    a --o e
    a --x f
  end`)
    expect(out).toContain('│    ─── b')
    expect(render(`swimlane-beta
  subgraph lane1
    a ---|plain| b
  end`)).toContain('─plain─ b')
    expect(out).toContain('│    ━━► c')
    expect(out).toContain('│    ◄─► d')
    expect(out).toContain('│    ──● e')
    expect(out).toContain('│    ──× f')
  })

  it('heads the nodes outside every lane "(no lane)", names that lane [no lane], and points an edge to a lane at it', () => {
    expect(render(`swimlane-beta
  subgraph lane1 [Lane one]
    a[A]
  end
  subgraph lane2
  end
  start([Start]) --> a
  a --> start
  a --> lane2`)).toBe([
      '(no lane)',
      '└─ Start',
      '     ──► A [Lane one]',
      'Lane one',
      '└─ A',
      '     ──► Start [no lane]',
      '     ──► [lane2]',
      'lane2',
    ].join('\n'))
  })

  it('keeps lines within 80 cells, CJK letters taking two, with later lines under the first', () => {
    const out = render(`swimlane-beta
  subgraph lane1 [担当]
    a[とても長い説明の手順で、八十マスに収まらないので折り返されることを確かめるための文です。句読点の禁則も確かめます。]
    b[短い手順]
  end
  b --> a`)
    const lines = out.split('\n')
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(80)
    // The step's later line goes under its text, and the edge target's under the target
    expect(lines[1]!.startsWith('├─ とても')).toBe(true)
    expect(lines[2]!.startsWith('│  ')).toBe(true)
    expect(lines[2]![3]).not.toBe(' ')
    const arrow = lines.findIndex(line => line.includes('──► とても'))
    expect(lines[arrow + 1]!.startsWith(' '.repeat(9))).toBe(true)
    // No line starts with a closing punctuation mark
    for (const line of lines) expect(/^[│├└ ─►]*[、。]/.test(line)).toBe(false)
  })

  it('renders a diagram with no lanes as nothing', () => {
    expect(render('swimlane-beta')).toBe('')
  })
})
