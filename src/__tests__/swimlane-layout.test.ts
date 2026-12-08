import { describe, it, expect } from 'bun:test'
import { parseSwimlaneDiagram } from '../swimlane/parser.ts'
import { layoutSwimlaneDiagram } from '../swimlane/layout.ts'
import type { PositionedSwimlaneDiagram } from '../swimlane/layout.ts'
import type { Point, PositionedNode } from '../types.ts'
import { FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'
import { measureMultilineText } from '../text-metrics.ts'

const layout = (text: string) => layoutSwimlaneDiagram(parseSwimlaneDiagram(text))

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

/** A flow with edges going back, a long edge blocked by nodes, labels and a dotted edge */
const REVIEW = `swimlane-beta TB
  subgraph senpai [Senpai]
    ask[Ask]
    install[Install]
    check{Check}
  end
  subgraph claude [Claude]
    read[Read the code]
    diff[Compare versions]
    report[Report]
  end
  subgraph mod [Mod]
    load[Load]
  end
  ask --> read
  read --> report
  report --> install
  install -->|other version| diff
  diff -.-> read
  install --> load
  load --> check
  check -->|NG| ask
  ask --> check`

/** A loop with no arrow back in the order written: the decision's "no" closes it */
const LOOP = `swimlane-beta TB
  subgraph senpai [Senpai]
    ask[Ask]
    check{Good?}
    done([Done])
  end
  subgraph claude [Claude]
    plan[Plan]
    work[(Work)]
  end
  subgraph mod [Mod]
    notify>Notify]
  end
  ask -->|request| plan
  plan --> work
  work -.-> notify
  notify ==> check
  check -->|yes| done
  check -->|no| plan`

/** LOOP with Japanese labels, which lay it out in other sizes */
const LOOP_JA = LOOP
  .replace('[Senpai]', '[せんぱい]').replace('[Ask]', '[依頼する]').replace('{Good?}', '{結果は良い?}')
  .replace('([Done])', '([完了])').replace('[Plan]', '[計画を立てる]').replace('[(Work)]', '[(作業する)]')
  .replace('>Notify]', '>通知する]').replace('|request|', '|頼む|').replace('|yes|', '|はい|').replace('|no|', '|いいえ|')

const withDirection = (text: string, direction: string) => text.replace(/^swimlane-beta( \w+)?/, `swimlane-beta ${direction}`)
const DIRECTIONS = ['TB', 'BT', 'LR', 'RL'] as const

const node = (p: PositionedSwimlaneDiagram, id: string) => p.nodes.find(n => n.id === id)!
const lane = (p: PositionedSwimlaneDiagram, id: string) => p.lanes.find(l => l.id === id)!
const center = (n: PositionedNode) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 })
const near = (a: number, b: number) => Math.abs(a - b) < 0.5

/** Whether a point lies on the border of a node's box */
const onBorder = (p: Point, n: PositionedNode) =>
  ((near(p.x, n.x) || near(p.x, n.x + n.width)) && p.y >= n.y - 0.5 && p.y <= n.y + n.height + 0.5) ||
  ((near(p.y, n.y) || near(p.y, n.y + n.height)) && p.x >= n.x - 0.5 && p.x <= n.x + n.width + 0.5)

/** Whether a horizontal or vertical segment passes through the inside of a box */
const crosses = (a: Point, b: Point, n: PositionedNode) => {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)]
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
  return x1 > n.x + 1 && x0 < n.x + n.width - 1 && y1 > n.y + 1 && y0 < n.y + n.height - 1
}

describe('layoutSwimlaneDiagram', () => {
  for (const direction of DIRECTIONS) {
    describe(direction, () => {
      for (const [name, text] of [['order', ORDER], ['review', REVIEW]] as const) {
        const chart = parseSwimlaneDiagram(withDirection(text, direction))
        const p = layoutSwimlaneDiagram(chart)

        it(`${name}: puts every node inside its lane, clear of the header`, () => {
          for (const l of chart.lanes) {
            const band = lane(p, l.id)
            for (const id of l.nodeIds) {
              const n = node(p, id)
              expect(n.x).toBeGreaterThanOrEqual(band.x)
              expect(n.y).toBeGreaterThanOrEqual(band.y)
              expect(n.x + n.width).toBeLessThanOrEqual(band.x + band.width)
              expect(n.y + n.height).toBeLessThanOrEqual(band.y + band.height)
              const h = band.header
              const overlapsHeader = n.x < h.x + h.width && n.x + n.width > h.x && n.y < h.y + h.height && n.y + n.height > h.y
              expect(overlapsHeader).toBe(false)
            }
          }
        })

        it(`${name}: lays the lanes side by side, each as long as the diagram, with the header at the start`, () => {
          const vertical = direction === 'TB' || direction === 'BT'
          p.lanes.forEach((band, i) => {
            if (vertical) {
              expect(band.y).toBe(p.lanes[0]!.y)
              expect(band.height).toBe(p.lanes[0]!.height)
              expect(band.header.y).toBe(band.y)
              if (i > 0) expect(near(band.x, p.lanes[i - 1]!.x + p.lanes[i - 1]!.width)).toBe(true)
            } else {
              expect(band.x).toBe(p.lanes[0]!.x)
              expect(band.width).toBe(p.lanes[0]!.width)
              expect(band.header.x).toBe(band.x)
              if (i > 0) expect(near(band.y, p.lanes[i - 1]!.y + p.lanes[i - 1]!.height)).toBe(true)
            }
          })
          const last = p.lanes[p.lanes.length - 1]!
          expect(p.width).toBeGreaterThan(last.x + last.width)
          expect(p.height).toBeGreaterThan(last.y + last.height)
        })

        it(`${name}: draws every edge with right angles, from its source to its target, around the other nodes`, () => {
          expect(p.edges.length).toBe(chart.graph.edges.length)
          for (const edge of p.edges) {
            const pts = edge.points
            expect(pts.length).toBeGreaterThanOrEqual(2)
            for (let i = 1; i < pts.length; i++) {
              expect(near(pts[i]!.x, pts[i - 1]!.x) || near(pts[i]!.y, pts[i - 1]!.y)).toBe(true)
            }
            expect(onBorder(pts[0]!, node(p, edge.source))).toBe(true)
            expect(onBorder(pts[pts.length - 1]!, node(p, edge.target))).toBe(true)
            for (const other of p.nodes) {
              if (other.id === edge.source || other.id === edge.target) continue
              for (let i = 1; i < pts.length; i++) expect(crosses(pts[i - 1]!, pts[i]!, other)).toBe(false)
            }
          }
        })
      }

      it('runs the flow in its direction', () => {
        const p = layout(withDirection(ORDER, direction))
        const [a, b] = [center(node(p, 'Browse')), center(node(p, 'Pay'))]
        if (direction === 'TB') expect(b.y).toBeGreaterThan(a.y)
        if (direction === 'BT') expect(b.y).toBeLessThan(a.y)
        if (direction === 'LR') expect(b.x).toBeGreaterThan(a.x)
        if (direction === 'RL') expect(b.x).toBeLessThan(a.x)
      })
    })
  }

  it('breaks a loop at the arrow that closes it, so the steps follow the flow as written', () => {
    for (const direction of DIRECTIONS) {
      const p = layout(withDirection(LOOP, direction))
      const along = (id: string) => {
        const c = center(node(p, id))
        const v = direction === 'TB' || direction === 'BT' ? c.y : c.x
        return direction === 'BT' || direction === 'RL' ? -v : v
      }
      const order = ['ask', 'plan', 'work', 'notify', 'check', 'done']
      for (let i = 1; i < order.length; i++) expect(along(order[i - 1]!)).toBeLessThan(along(order[i]!))
    }
  })

  it('starts a loop with no first step at the step its arrows name first, whatever lane lists it', () => {
    const p = layout(`swimlane-beta TB
  subgraph one [One]
    c[C]
  end
  subgraph two [Two]
    a[A]
    b[B]
  end
  a --> b
  b --> c
  c --> a`)
    expect(center(node(p, 'a')).y).toBeLessThan(center(node(p, 'b')).y)
    expect(center(node(p, 'b')).y).toBeLessThan(center(node(p, 'c')).y)
  })

  it('sets the labels of arrows leaving one port side by side, in the order of their targets', () => {
    const text = `swimlane-beta TB
  subgraph l [L]
    d{Ready?}
    y[Ship it]
    n[Wait]
  end
  d -->|yes| y
  d -->|not yet| n`
    for (const direction of DIRECTIONS) {
      const p = layout(withDirection(text, direction))
      const vertical = direction === 'TB' || direction === 'BT'
      const across = (pt: Point) => (vertical ? pt.x : pt.y)
      const extent = (text: string) => {
        const m = measureMultilineText(text, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
        return vertical ? m.width + 16 : m.height + 16
      }
      const [yes, notYet] = ['yes', 'not yet'].map(l => p.edges.find(e => e.label === l)!)
      // Both labels sit in one channel, at one place along the flow
      expect(near(vertical ? yes!.labelPosition!.y : yes!.labelPosition!.x, vertical ? notYet!.labelPosition!.y : notYet!.labelPosition!.x)).toBe(true)
      const gap = Math.abs(across(yes!.labelPosition!) - across(notYet!.labelPosition!))
      expect(gap).toBeGreaterThanOrEqual((extent('yes') + extent('not yet')) / 2)
      // In the order of the targets
      const before = across(center(node(p, 'y'))) < across(center(node(p, 'n')))
      expect(across(yes!.labelPosition!) < across(notYet!.labelPosition!)).toBe(before)
    }
  })

  it('keeps each label off the boxes and off the other edges', () => {
    // In LOOP_JA, the arrow into the decision crosses the middle of the gutter that "いいえ" runs along
    for (const text of [REVIEW, LOOP, LOOP_JA]) {
      for (const direction of DIRECTIONS) {
        const p = layout(withDirection(text, direction))
        for (const e of p.edges.filter(e => e.label)) {
          const m = measureMultilineText(e.label!, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
          const [w, h] = [m.width + 16, m.height + 16]
          const at = e.labelPosition!
          // The label's box grown by 4 px, as a node to test the lines against
          const box = { x: at.x - w / 2 - 4, y: at.y - h / 2 - 4, width: w + 8, height: h + 8 } as PositionedNode
          for (const n of p.nodes) {
            const apart = box.x + box.width <= n.x || n.x + n.width <= box.x || box.y + box.height <= n.y || n.y + n.height <= box.y
            expect(apart, `${direction} ${e.label} touches ${n.id}`).toBe(true)
          }
          const vertical = direction === 'TB' || direction === 'BT'
          for (const other of p.edges) {
            if (other === e) continue
            for (let i = 1; i < other.points.length; i++) {
              const [a, b] = [other.points[i - 1]!, other.points[i]!]
              // The trunk that edges leaving one port share may run under their labels
              const trunk = other.source === e.source && (vertical ? near(a.x, b.x) && near(a.x, at.x) : near(a.y, b.y) && near(a.y, at.y))
              if (trunk) continue
              expect(crosses(a, b, box), `${direction} ${e.label} on ${other.source}->${other.target}`).toBe(false)
            }
          }
        }
      }
    }
  })

  it('puts the label of an arrow going back on its own line along the gutter', () => {
    for (const direction of DIRECTIONS) {
      const p = layout(withDirection(LOOP, direction))
      const no = p.edges.find(e => e.label === 'no')!
      const at = no.labelPosition!
      const onLine = no.points.slice(1).some((b, i) => {
        const a = no.points[i]!
        return (near(a.x, b.x) && near(a.x, at.x) && at.y >= Math.min(a.y, b.y) && at.y <= Math.max(a.y, b.y)) ||
          (near(a.y, b.y) && near(a.y, at.y) && at.x >= Math.min(a.x, b.x) && at.x <= Math.max(a.x, b.x))
      })
      expect(onLine, direction).toBe(true)
    }
  })

  it('places a label for each labeled edge, and keeps the edge styles', () => {
    const p = layout(REVIEW)
    const labeled = p.edges.filter(e => e.label)
    expect(labeled.map(e => e.label)).toEqual(['other version', 'NG'])
    for (const e of labeled) expect(e.labelPosition).toBeDefined()
    expect(p.edges.find(e => e.source === 'diff')!.style).toBe('dotted')
  })

  it('puts the nodes of one layer in one lane side by side, in a row', () => {
    const p = layout(`swimlane-beta TB
  subgraph lane1
    a --> b
    a --> c
  end`)
    const [b, c] = [node(p, 'b'), node(p, 'c')]
    expect(b.y).toBe(c.y)
    expect(b.x + b.width <= c.x || c.x + c.width <= b.x).toBe(true)
  })

  it('applies linkStyle to the edge it numbers', () => {
    const p = layout(`swimlane-beta
  subgraph lane1
    a --> b
    b --> c
  end
  linkStyle 1 stroke:#f00`)
    expect(p.edges[0]!.inlineStyle).toBeUndefined()
    expect(p.edges[1]!.inlineStyle).toEqual({ stroke: '#f00' })
  })

  it('draws a self loop beside its node', () => {
    const p = layout(`swimlane-beta
  subgraph lane1
    a --> a
  end`)
    const a = node(p, 'a')
    const xs = p.edges[0]!.points.map(pt => pt.x)
    expect(Math.max(...xs)).toBeGreaterThan(a.x + a.width)
  })

  it('leaves out an edge to a lane, and lays out lanes without nodes', () => {
    const p = layout(`swimlane-beta
  subgraph lane1
    a[A]
  end
  subgraph lane2
  end
  a --> lane2`)
    expect(p.edges).toEqual([])
    expect(p.lanes.map(l => l.id)).toEqual(['lane1', 'lane2'])
    expect(lane(p, 'lane2').width).toBeGreaterThan(0)
  })

  it('widens a lane to hold its title', () => {
    const p = layout(`swimlane-beta
  subgraph lane1 [A very long lane title that is wider than its only node]
    a
  end`)
    expect(lane(p, 'lane1').width).toBeGreaterThan(node(p, 'a').width + 200)
  })

  it('lays out a diagram with no lanes', () => {
    const p = layout('swimlane-beta')
    expect(p.lanes).toEqual([])
    expect(p.nodes).toEqual([])
    expect(p.width).toBeGreaterThan(0)
  })
})
