import { describe, it, expect } from 'bun:test'
import { parseSwimlaneDiagram } from '../swimlane/parser.ts'
import { DEFAULT_LANE_ID } from '../swimlane/types.ts'
import { renderMermaidSVG } from '../index.ts'
import { renderMermaidASCII } from '../ascii/index.ts'

/** The lanes as `id: node ids`, which is what most tests check */
const lanesOf = (text: string) =>
  parseSwimlaneDiagram(text).lanes.map(lane => `${lane.id}: ${lane.nodeIds.join(' ')}`)

/** The first example from the Mermaid docs */
const ORDER = `swimlane-beta LR
  subgraph Customer
    Browse[Browse catalogue]
    Pay[Pay]
  end
  subgraph Warehouse
    Pick[Pick items]
    Ship[Ship order]
  end
  subgraph Finance
    Invoice[Raise invoice]
  end
  Browse --> Pay
  Pay --> Pick
  Pick --> Ship
  Pay --> Invoice`

describe('parseSwimlaneDiagram', () => {
  it('reads the lanes, nodes and edges of the first example from the Mermaid docs', () => {
    const chart = parseSwimlaneDiagram(ORDER)
    expect(chart.direction).toBe('LR')
    expect(chart.lanes.map(lane => [lane.id, lane.label, lane.nodeIds])).toEqual([
      ['Customer', 'Customer', ['Browse', 'Pay']],
      ['Warehouse', 'Warehouse', ['Pick', 'Ship']],
      ['Finance', 'Finance', ['Invoice']],
    ])
    expect(chart.graph.nodes.get('Browse')).toMatchObject({ label: 'Browse catalogue', shape: 'rectangle' })
    expect(chart.graph.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual([
      'Browse->Pay', 'Pay->Pick', 'Pick->Ship', 'Pay->Invoice',
    ])
    expect(chart.graph.subgraphs).toEqual([])
  })

  it('takes TB when no direction is given, reads every direction, and TD as TB', () => {
    expect(parseSwimlaneDiagram('swimlane-beta\n  a').direction).toBe('TB')
    for (const direction of ['TB', 'BT', 'LR', 'RL'] as const) {
      expect(parseSwimlaneDiagram(`swimlane-beta ${direction}\n  a`).direction).toBe(direction)
    }
    expect(parseSwimlaneDiagram('swimlane-beta td\n  a').direction).toBe('TB')
  })

  it('skips blank lines and comments before the header', () => {
    expect(parseSwimlaneDiagram('\n%% a comment\nswimlane-beta LR\n  a --> b').direction).toBe('LR')
  })

  it('rejects a capitalized keyword, an unknown direction and anything after it', () => {
    expect(() => parseSwimlaneDiagram('Swimlane-beta\n  a')).toThrow('Invalid swimlane header')
    expect(() => parseSwimlaneDiagram('swimlane-beta XY\n  a')).toThrow('Invalid swimlane header')
    expect(() => parseSwimlaneDiagram('swimlane-beta LR extra\n  a')).toThrow('Invalid swimlane header')
  })

  it('takes the label of `subgraph id [Label]` and keeps the id', () => {
    const chart = parseSwimlaneDiagram(`swimlane-beta LR
  subgraph sales [Sales team]
    lead[Qualify lead]
  end`)
    expect(chart.lanes).toEqual([{ id: 'sales', label: 'Sales team', nodeIds: ['lead'] }])
  })

  it('keeps a node listed in two lanes in the first one', () => {
    expect(lanesOf(`swimlane-beta
  subgraph lane1
    a[A]
    b[B]
  end
  subgraph lane2
    a[A again]
    c[C]
  end`)).toEqual(['lane1: a b', 'lane2: c'])
  })

  it('removes a lane that lost every node it listed to an earlier lane', () => {
    expect(lanesOf(`swimlane-beta
  subgraph lane1
    a[A]
  end
  subgraph lane2
    a[A again]
  end`)).toEqual(['lane1: a'])
  })

  it('keeps such a lane when an edge points at it', () => {
    expect(lanesOf(`swimlane-beta
  subgraph lane1
    a[A]
  end
  subgraph lane2
    a[A again]
  end
  a --> lane2`)).toEqual(['lane1: a', 'lane2: '])
  })

  it('keeps a lane left empty on purpose', () => {
    expect(lanesOf(`swimlane-beta
  subgraph lane1
    a[A]
  end
  subgraph empty [Nobody yet]
  end`)).toEqual(['lane1: a', 'empty: '])
  })

  it('puts the nodes of a nested subgraph in the lane around it, and draws no nested subgraph', () => {
    const chart = parseSwimlaneDiagram(`swimlane-beta
  subgraph lane1
    a[A]
    subgraph inner [Inner]
      b[B]
      subgraph deeper
        c[C]
      end
    end
  end`)
    expect(chart.lanes.map(lane => `${lane.id}: ${lane.nodeIds.join(' ')}`)).toEqual(['lane1: a b c'])
    expect(chart.graph.subgraphs).toEqual([])
  })

  it('points an edge to a nested subgraph at the lane around it, and makes no node of a lane or a subgraph', () => {
    const chart = parseSwimlaneDiagram(`swimlane-beta
  subgraph lane1
    a[A]
    subgraph inner
      b[B]
    end
  end
  subgraph lane2
    c[C] --> inner
    c --> lane1
  end`)
    expect([...chart.graph.nodes.keys()]).toEqual(['a', 'b', 'c'])
    expect(chart.graph.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual(['c->lane1', 'c->lane1'])
    expect(chart.lanes.map(lane => `${lane.id}: ${lane.nodeIds.join(' ')}`)).toEqual(['lane1: a b', 'lane2: c'])
  })

  it('puts the nodes outside every lane in an untitled default lane, drawn first', () => {
    const chart = parseSwimlaneDiagram(`swimlane-beta
  start([Start]) --> a
  subgraph lane1
    a[A]
  end
  a --> done`)
    expect(chart.lanes).toEqual([
      { id: DEFAULT_LANE_ID, label: '', nodeIds: ['start', 'done'] },
      { id: 'lane1', label: 'lane1', nodeIds: ['a'] },
    ])
  })

  it('has no default lane when every node is in a lane, nor any lane without subgraphs', () => {
    expect(lanesOf(ORDER).some(lane => lane.startsWith(DEFAULT_LANE_ID))).toBe(false)
    expect(lanesOf('swimlane-beta')).toEqual([])
  })
})

describe('swimlane – rendering', () => {
  it('is recognized by both renderers and drawn, with the lane titles', () => {
    const svg = renderMermaidSVG(ORDER)
    expect(svg).toContain('<svg')
    for (const title of ['Customer', 'Warehouse', 'Finance', 'Browse catalogue']) expect(svg).toContain(title)
    const text = renderMermaidASCII(ORDER, { colorMode: 'none' })
    for (const title of ['Customer', 'Warehouse', 'Finance', 'Browse catalogue']) expect(text).toContain(title)
  })

  it('leaves a header Mermaid rejects as an error', () => {
    expect(() => renderMermaidSVG('swimlane-beta XY\n  a')).toThrow('Invalid swimlane header')
  })
})
