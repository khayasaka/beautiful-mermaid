import { layoutGraphSync } from '../layout-engine.ts'
import { FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'
import { measureMultilineText } from '../text-metrics.ts'
import type { MermaidGraph, MermaidNode, Point, PositionedEdge, PositionedNode, RenderOptions } from '../types.ts'
import type { SwimlaneDiagram, SwimlaneDirection } from './types.ts'

// ============================================================================
// Swimlane layout
//
// ELK decides the layers (the position along the flow); the lanes are laid out here.
// Everything is computed in an abstract frame — u across the lanes, v along the flow,
// as in TB — and turned into x/y at the end:
//   1. lay the flowchart out with ELK, without lanes, and group the nodes into layers
//   2. in each lane, place the nodes of a layer side by side, in ELK's order
//   3. route each edge with right angles: the horizontal parts run in the channels
//      between layers, on tracks of their own; an edge that cannot go straight down
//      (an edge going back, or one blocked by a node) runs up or down a gutter at
//      the far side of its source lane
//   4. size the channels and lanes to their tracks and labels
//   5. BT and RL flip the body along the flow; the lane titles stay at the start
// Edges to or from a lane itself (`a --> lane`) are not drawn.
// ============================================================================

export const SWIMLANE = {
  /** Space between a lane's side and its nodes or gutter */
  lanePadding: 20,
  /** Space between the nodes of one layer in one lane */
  nodeSpacing: 28,
  /** Smallest lane, across the flow */
  minLaneSize: 120,
  /** Space around a lane title in its header */
  headerPadding: 10,
  /** Smallest channel between two layers, and between the header and the first layer */
  minChannel: 40,
  /** Distance between two parallel lines in a channel or a gutter */
  track: 10,
  /** Room for a self loop beside its node */
  selfLoop: 16,
} as const

export interface PositionedLane {
  id: string
  label: string
  /** The whole band, header included */
  x: number
  y: number
  width: number
  height: number
  /** The header that holds the title: at the top for TB and BT, at the left for LR and RL */
  header: { x: number; y: number; width: number; height: number }
}

export interface PositionedSwimlaneDiagram {
  direction: SwimlaneDirection
  width: number
  height: number
  lanes: PositionedLane[]
  nodes: PositionedNode[]
  edges: PositionedEdge[]
  /** The index in `lanes` of each node's lane */
  laneOf: Map<string, number>
}

/** A node in the abstract frame: left, top and size across (cu) and along (cv) the flow */
interface Item {
  node: PositionedNode
  lane: number
  layer: number
  /** ELK's position across the flow, which orders the nodes of a row */
  elkCross: number
  cu: number
  cv: number
  /** Left inside the lane's content, then absolute */
  relU: number
  u: number
  v: number
}

/** A horizontal part of an edge in a channel; its track is assigned once the lanes are placed */
interface Hseg {
  channel: number
  from: () => number
  to: () => number
  track: number
}

interface Route {
  edgeIndex: number
  points: Array<() => Point>
  hsegs: Hseg[]
  label?: { text: string; width: number; height: number; at: () => Point }
}

/** A label in the label space of a channel: its route, its size across the flow, its line's position and its target's order */
interface ChannelLabel {
  route: Route
  width: number
  anchor: () => number
  key: number
}

/** Shapes whose bottom and top are flat, so edges may leave and enter them off center */
const FLAT_SHAPES = new Set(['rectangle', 'rounded', 'stadium', 'subroutine'])

/** The padding around an edge label's text, as renderEdgeLabel (renderer.ts) draws its box */
const EDGE_LABEL_PADDING = 8

/** The gap between two labels set side by side */
const LABEL_GAP = 6

/** The room between a label under a box and the box, and between the label and the lines below it */
const LABEL_MARGIN = 8

/**
 * The center of each label of one channel, given where the lines of other edges run along the
 * flow through its label space (`lines`). In the order of their lines and then of their targets,
 * each label is centered on its own line if the place is free, else set beside the nearest line
 * or label in its way, toward the later targets when both sides are as near. A line at the same
 * place as the label's own is the trunk the two share, and the label may sit on it
 */
function placeLabels(labels: ChannelLabel[], lines: Array<{ route: Route; u: number }>): Map<ChannelLabel, number> {
  const sorted = [...labels].sort((a, b) => a.anchor() - b.anchor() || a.key - b.key)
  const placed: Array<[number, number]> = []
  const centers = new Map<ChannelLabel, number>()
  for (const label of sorted) {
    const own = label.anchor()
    const half = label.width / 2
    const blocks: Array<[number, number]> = [
      ...lines.filter(l => l.route !== label.route && Math.abs(l.u - own) >= 0.5).map(l => [l.u, l.u] as [number, number]),
      ...placed,
    ]
    // The candidates lie exactly beside a block, so the test allows for rounding
    const free = (c: number) => blocks.every(([lo, hi]) => c + half + LABEL_GAP <= lo + 0.5 || c - half - LABEL_GAP >= hi - 0.5)
    const candidates = [own, ...blocks.flatMap(([lo, hi]) => [lo - half - LABEL_GAP, hi + half + LABEL_GAP])]
    const best = candidates
      .filter(free)
      .sort((a, b) => Math.abs(a - own) - Math.abs(b - own) || b - a)[0]!
    placed.push([best - half, best + half])
    centers.set(label, best)
  }
  return centers
}

export function layoutSwimlaneDiagram(
  diagram: SwimlaneDiagram,
  options: RenderOptions = {},
): PositionedSwimlaneDiagram {
  const padding = options.padding ?? 40
  const nodeSpacing = options.nodeSpacing ?? SWIMLANE.nodeSpacing
  const vertical = diagram.direction === 'TB' || diagram.direction === 'BT'
  const flipped = diagram.direction === 'BT' || diagram.direction === 'RL'
  const graph = diagram.graph
  const T = SWIMLANE.track

  // --- 1. Layers from ELK ----------------------------------------------------
  // Edges to or from a lane are left out: a lane is not a node
  const drawn = graph.edges
    .map((edge, index) => ({ edge, index }))
    .filter(({ edge }) => graph.nodes.has(edge.source) && graph.nodes.has(edge.target))
  // The nodes go to ELK in the order the arrows first name them, then the rest as written.
  // ELK breaks a cycle by the order of its nodes, and the lanes list their nodes lane by lane,
  // which can make the first step of a loop its last layer
  const flowOrder = new Map<string, MermaidNode>()
  for (const { edge } of drawn) {
    for (const id of [edge.source, edge.target]) {
      if (!flowOrder.has(id)) flowOrder.set(id, graph.nodes.get(id)!)
    }
  }
  for (const [id, node] of graph.nodes) if (!flowOrder.has(id)) flowOrder.set(id, node)
  const elkGraph: MermaidGraph = {
    ...graph,
    nodes: flowOrder,
    direction: vertical ? 'TB' : 'LR',
    subgraphs: [],
    edges: drawn.map(({ edge }) => edge),
    linkStyles: new Map(),
  }
  // A cycle is broken where a depth-first walk from the first step meets a step it has passed,
  // so the arrow that closes a loop is the one drawn going back
  const elk = layoutGraphSync(elkGraph, options, { 'elk.layered.cycleBreaking.strategy': 'DEPTH_FIRST' })

  const laneOf = new Map<string, number>()
  diagram.lanes.forEach((lane, index) => lane.nodeIds.forEach(id => laneOf.set(id, index)))

  const items = new Map<string, Item>()
  for (const node of elk.nodes) {
    const lane = laneOf.get(node.id)
    if (lane === undefined) continue
    items.set(node.id, {
      node,
      lane,
      layer: 0,
      elkCross: vertical ? node.x + node.width / 2 : node.y + node.height / 2,
      cu: vertical ? node.width : node.height,
      cv: vertical ? node.height : node.width,
      relU: 0,
      u: 0,
      v: 0,
    })
  }

  // Nodes whose extents along the flow overlap are in one layer
  const flowStart = (it: Item) => (vertical ? it.node.y : it.node.x)
  let layerCount = 0
  let layerEnd = -Infinity
  for (const it of [...items.values()].sort((a, b) => flowStart(a) - flowStart(b))) {
    if (flowStart(it) >= layerEnd) {
      layerCount++
      layerEnd = flowStart(it) + it.cv
    } else {
      layerEnd = Math.max(layerEnd, flowStart(it) + it.cv)
    }
    it.layer = layerCount - 1
  }

  // --- 2. Rows: the nodes of one layer in one lane ---------------------------
  const rows = new Map<string, Item[]>()
  const rowKey = (lane: number, layer: number) => `${lane}:${layer}`
  for (const it of items.values()) {
    const key = rowKey(it.lane, it.layer)
    rows.set(key, [...(rows.get(key) ?? []), it])
  }
  const contentWidth = diagram.lanes.map(() => 0)
  for (const row of rows.values()) {
    row.sort((a, b) => a.elkCross - b.elkCross)
    const width = row.reduce((sum, it) => sum + it.cu, 0) + nodeSpacing * (row.length - 1)
    contentWidth[row[0]!.lane] = Math.max(contentWidth[row[0]!.lane]!, width)
  }
  for (const row of rows.values()) {
    const lane = row[0]!.lane
    const width = row.reduce((sum, it) => sum + it.cu, 0) + nodeSpacing * (row.length - 1)
    let u = (contentWidth[lane]! - width) / 2
    for (const it of row) {
      it.relU = u
      u += it.cu + nodeSpacing
    }
  }
  const layerSize = Array.from({ length: layerCount }, () => 0)
  for (const it of items.values()) layerSize[it.layer] = Math.max(layerSize[it.layer]!, it.cv)

  // The order of the nodes across the whole layer: by lane, then within the lane
  const crossKey = (it: Item) => it.lane * 1e6 + it.relU

  // --- 3. Routes ---------------------------------------------------------------
  // A label's size across and along the flow, in the abstract frame: its box as the renderer
  // draws it (renderEdgeLabel), with the padding on both sides
  const labelSize = (text: string) => {
    const metrics = measureMultilineText(text, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
    const width = metrics.width + 2 * EDGE_LABEL_PADDING
    const height = metrics.height + 2 * EDGE_LABEL_PADDING
    return vertical ? { width, height } : { width: height, height: width }
  }

  // Ports: where edges leave a node's bottom and enter its top (in the abstract frame),
  // spread along flat sides in the order of the nodes at their other ends
  const ports = new Map<string, Array<{ edge: number; side: 'top' | 'bottom'; key: number }>>()
  const usePort = (it: Item, edge: number, side: 'top' | 'bottom', key: number) => {
    const list = ports.get(it.node.id) ?? []
    list.push({ edge, side, key })
    ports.set(it.node.id, list)
  }
  const portOffset = new Map<string, number>()
  const portU = (it: Item, edge: number, side: 'top' | 'bottom') =>
    it.u + it.cu / 2 + (portOffset.get(`${it.node.id}|${edge}|${side}`) ?? 0)
  const relPortU = (it: Item, edge: number, side: 'top' | 'bottom') =>
    it.relU + it.cu / 2 + (portOffset.get(`${it.node.id}|${edge}|${side}`) ?? 0)

  // Gutters: per lane, the slots of the edges that run along its far side
  const gutterSlots = diagram.lanes.map(() => [] as Array<{ width: number }>)
  const gutterU = diagram.lanes.map(() => [] as number[])

  // Channel c lies after layer c; channel -1 between the header and the first layer
  const channelStart = new Map<number, number>()
  const channelLabelSpace = new Map<number, number>()
  // The labels in the label space of each channel
  const channelLabels = new Map<number, ChannelLabel[]>()
  const placedLabels = new Map<number, Map<ChannelLabel, number>>()
  const trackV = (channel: number, track: number) =>
    channelStart.get(channel)! + (channelLabelSpace.get(channel) ?? 0) + (track + 1) * T
  const top = (it: Item) => it.v
  const bottom = (it: Item) => it.v + it.cv
  const centerV = (it: Item) => it.v + it.cv / 2

  // Whether a line straight along the flow at u (inside the lane's content) between
  // two layers would cross a node of that lane
  const blocked = (lane: number, u: number, fromLayer: number, toLayer: number) =>
    [...items.values()].some(it =>
      it.lane === lane && it.layer > fromLayer && it.layer < toLayer &&
      u > it.relU - 4 && u < it.relU + it.cu + 4)

  const routes: Route[] = []
  const pending: Array<() => void> = []
  for (const { edge, index } of drawn) {
    const s = items.get(edge.source)
    const t = items.get(edge.target)
    if (!s || !t) continue
    const route: Route = { edgeIndex: index, points: [], hsegs: [] }
    const label = edge.label ? { text: edge.label, ...labelSize(edge.label) } : undefined
    routes.push(route)

    if (s === t) {
      // A loop beside the node, on the far side
      const right = () => s.u + s.cu
      const c = () => centerV(s)
      route.points = [
        () => ({ x: right(), y: c() - 8 }),
        () => ({ x: right() + SWIMLANE.selfLoop, y: c() - 8 }),
        () => ({ x: right() + SWIMLANE.selfLoop, y: c() + 8 }),
        () => ({ x: right(), y: c() + 8 }),
      ]
      if (label) route.label = { ...label, at: () => ({ x: right() + SWIMLANE.selfLoop + label.width / 2 + 4, y: c() }) }
      continue
    }

    if (s.layer === t.layer) {
      const [lo, hi] = crossKey(s) < crossKey(t) ? [s, t] : [t, s]
      const between = [...items.values()].some(it =>
        it.layer === s.layer && it !== s && it !== t && crossKey(it) > crossKey(lo) && crossKey(it) < crossKey(hi))
      if (!between) {
        // Straight across, from the side facing the target
        const rightward = crossKey(s) < crossKey(t)
        const v = () => (Math.max(top(s), top(t)) + Math.min(bottom(s), bottom(t))) / 2
        const su = () => (rightward ? s.u + s.cu : s.u)
        const tu = () => (rightward ? t.u : t.u + t.cu)
        route.points = [() => ({ x: su(), y: v() }), () => ({ x: tu(), y: v() })]
        if (label) route.label = { ...label, at: () => ({ x: (su() + tu()) / 2, y: v() }) }
        continue
      }
      // Under the nodes between, leaving and entering by the bottom
      usePort(s, index, 'bottom', crossKey(t))
      usePort(t, index, 'bottom', crossKey(s))
      const h: Hseg = { channel: s.layer, from: () => portU(s, index, 'bottom'), to: () => portU(t, index, 'bottom'), track: 0 }
      route.hsegs = [h]
      route.points = [
        () => ({ x: h.from(), y: bottom(s) }),
        () => ({ x: h.from(), y: trackV(h.channel, h.track) }),
        () => ({ x: h.to(), y: trackV(h.channel, h.track) }),
        () => ({ x: h.to(), y: bottom(t) }),
      ]
      if (label) addChannelLabel(route, label, s.layer, () => h.from(), t)
      continue
    }

    usePort(s, index, 'bottom', s.layer < t.layer ? crossKey(t) : Infinity)
    usePort(t, index, 'top', s.layer < t.layer ? crossKey(s) : Infinity)

    if (s.layer < t.layer) {
      // Forward: decided once the ports are spread, since the ports move the lines
      pending.push(() => {
        const from = () => portU(s, index, 'bottom')
        const to = () => portU(t, index, 'top')
        const adjacent = t.layer === s.layer + 1
        const freeAtSource = !blocked(s.lane, relPortU(s, index, 'bottom'), s.layer, t.layer)
        const freeAtTarget = !blocked(t.lane, relPortU(t, index, 'top'), s.layer, t.layer)
        if (adjacent || freeAtSource || freeAtTarget) {
          // Across in the channel above the target when the line can go down at the source,
          // otherwise in the channel below the source
          const channel = adjacent || !freeAtSource ? s.layer : t.layer - 1
          const h: Hseg = { channel, from, to, track: 0 }
          route.hsegs = [h]
          route.points = [
            () => ({ x: from(), y: bottom(s) }),
            () => ({ x: from(), y: trackV(h.channel, h.track) }),
            () => ({ x: to(), y: trackV(h.channel, h.track) }),
            () => ({ x: to(), y: top(t) }),
          ]
        } else {
          routeByGutter(route, s, t, index, from, to)
        }
        if (label) addChannelLabel(route, label, s.layer, from, t)
      })
    } else {
      // Back: down into the channel below the source, along the gutter, across above the target
      routeByGutter(route, s, t, index, () => portU(s, index, 'bottom'), () => portU(t, index, 'top'), label)
    }
  }

  function routeByGutter(
    route: Route, s: Item, t: Item, index: number,
    from: () => number, to: () => number,
    label?: { text: string; width: number; height: number },
  ) {
    const slot = gutterSlots[s.lane]!.length
    gutterSlots[s.lane]!.push({ width: label ? Math.max(T, label.width + 8) : T })
    const g = () => gutterU[s.lane]![slot]!
    const out: Hseg = { channel: s.layer, from, to: g, track: 0 }
    const back: Hseg = { channel: t.layer - 1, from: g, to, track: 0 }
    route.hsegs = [out, back]
    route.points = [
      () => ({ x: from(), y: bottom(s) }),
      () => ({ x: from(), y: trackV(out.channel, out.track) }),
      () => ({ x: g(), y: trackV(out.channel, out.track) }),
      () => ({ x: g(), y: trackV(back.channel, back.track) }),
      () => ({ x: to(), y: trackV(back.channel, back.track) }),
      () => ({ x: to(), y: top(t) }),
    ]
    if (label) {
      // On the gutter line, as near its middle as the edges crossing the gutter let it be
      route.label = {
        ...label,
        at: () => {
          const u = g()
          const ends = [trackV(out.channel, out.track), trackV(back.channel, back.track)]
          const [lo, hi] = [Math.min(...ends), Math.max(...ends)]
          const half = label.height / 2 + LABEL_MARGIN
          const crossings: number[] = []
          for (const r of routes) {
            if (r === route) continue
            const pts = r.points.map(p => p())
            for (let i = 1; i < pts.length; i++) {
              const [a, b] = [pts[i - 1]!, pts[i]!]
              const across = Math.abs(a.y - b.y) < 0.5
              if (across && Math.min(a.x, b.x) < u + label.width / 2 && Math.max(a.x, b.x) > u - label.width / 2) crossings.push(a.y)
            }
          }
          const mid = (lo + hi) / 2
          // The candidates lie exactly half away from a crossing, so the test allows for rounding
          const free = (v: number) => v - half >= lo - 0.5 && v + half <= hi + 0.5 && crossings.every(c => Math.abs(c - v) >= half - 0.5)
          const best = [mid, ...crossings.flatMap(c => [c - half, c + half])]
            .filter(free)
            .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]
          return { x: u, y: best ?? mid }
        },
      }
    }
  }

  /**
   * A label on the line leaving the source, in the label space at the start of the channel below it.
   * The labels of one channel share a line, so labels that would overlap, such as those of the
   * arrows leaving one port of a diamond, are set side by side in the order of their targets
   */
  function addChannelLabel(route: Route, label: { text: string; width: number; height: number }, channel: number, at: () => number, t: Item) {
    // A margin on both sides keeps the label off the boxes above it and the lines below it
    channelLabelSpace.set(channel, Math.max(channelLabelSpace.get(channel) ?? 0, label.height + 2 * LABEL_MARGIN))
    const entry: ChannelLabel = { route, width: label.width, anchor: at, key: crossKey(t) }
    channelLabels.set(channel, [...(channelLabels.get(channel) ?? []), entry])
    route.label = {
      ...label,
      at: () => ({ x: labelCenters(channel).get(entry)!, y: channelStart.get(channel)! + channelLabelSpace.get(channel)! / 2 }),
    }
  }

  /** The centers of the labels of a channel, placed once the lines are final */
  function labelCenters(channel: number): Map<ChannelLabel, number> {
    const known = placedLabels.get(channel)
    if (known) return known
    const v0 = channelStart.get(channel)!
    const v1 = v0 + channelLabelSpace.get(channel)!
    // The parts of the edges that run along the flow through the label space
    const lines: Array<{ route: Route; u: number }> = []
    for (const r of routes) {
      const pts = r.points.map(p => p())
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1]!, pts[i]!]
        if (Math.abs(a.x - b.x) < 0.5 && Math.min(a.y, b.y) < v1 && Math.max(a.y, b.y) > v0) lines.push({ route: r, u: a.x })
      }
    }
    const centers = placeLabels(channelLabels.get(channel)!, lines)
    placedLabels.set(channel, centers)
    return centers
  }

  // Spread the ports along flat sides, then decide the forward routes
  for (const [id, list] of ports) {
    const it = items.get(id)!
    for (const side of ['top', 'bottom'] as const) {
      const here = list.filter(p => p.side === side).sort((a, b) => a.key - b.key)
      if (here.length < 2 || !FLAT_SHAPES.has(it.node.shape)) continue
      const step = Math.min(14, (it.cu * 0.6) / (here.length - 1))
      here.forEach((p, i) => portOffset.set(`${id}|${p.edge}|${side}`, (i - (here.length - 1) / 2) * step))
    }
  }
  pending.forEach(decide => decide())

  // --- 4a. Lanes across the flow -----------------------------------------------
  const titles = diagram.lanes.map(lane =>
    lane.label ? measureMultilineText(lane.label, FONT_SIZES.groupHeader, FONT_WEIGHTS.groupHeader) : { width: 0, height: 0 })
  const titleHeight = Math.max(FONT_SIZES.groupHeader, ...titles.map(t => t.height))
  const headerSize = diagram.lanes.length > 0 ? titleHeight + 2 * SWIMLANE.headerPadding : 0
  const P = SWIMLANE.lanePadding
  const laneLeft: number[] = []
  const laneSize: number[] = []
  let u = padding
  diagram.lanes.forEach((_, lane) => {
    const gutter = gutterSlots[lane]!.reduce((sum, slot) => sum + slot.width, 0)
    const size = Math.max(
      SWIMLANE.minLaneSize,
      titles[lane]!.width + 2 * SWIMLANE.headerPadding,
      2 * P + contentWidth[lane]! + (gutter > 0 ? gutter + P / 2 : 0),
    )
    laneLeft.push(u)
    laneSize.push(size)
    // The content is centered in the room the gutter leaves
    const room = size - 2 * P - (gutter > 0 ? gutter + P / 2 : 0)
    const contentLeft = u + P + (room - contentWidth[lane]!) / 2
    for (const it of items.values()) if (it.lane === lane) it.u = contentLeft + it.relU
    let g = u + size - P / 2 - gutter
    gutterU[lane] = gutterSlots[lane]!.map(slot => {
      const center = g + slot.width / 2
      g += slot.width
      return center
    })
    u += size
  })
  const totalU = u + padding

  // --- 4b. Tracks, then layers and channels along the flow --------------------
  const byChannel = new Map<number, Hseg[]>()
  for (const route of routes) for (const h of route.hsegs) byChannel.set(h.channel, [...(byChannel.get(h.channel) ?? []), h])
  const trackCount = new Map<number, number>()
  for (const [channel, segs] of byChannel) {
    const ends: number[] = []
    const span = (h: Hseg) => [Math.min(h.from(), h.to()), Math.max(h.from(), h.to())] as const
    // A part with no length is a straight line through the channel and needs no track
    const across = segs.filter(h => span(h)[1] - span(h)[0] > 0.5)
    for (const h of across.sort((a, b) => span(a)[0] - span(b)[0])) {
      const [lo, hi] = span(h)
      let track = ends.findIndex(end => end + T / 2 <= lo)
      if (track < 0) track = ends.push(hi) - 1
      else ends[track] = hi
      h.track = track
    }
    trackCount.set(channel, ends.length)
  }
  const channelSize = (channel: number) =>
    Math.max(SWIMLANE.minChannel, (channelLabelSpace.get(channel) ?? 0) + ((trackCount.get(channel) ?? 0) + 1) * T + T)

  const bodyStart = padding + headerSize
  let v = bodyStart
  channelStart.set(-1, v)
  v += channelSize(-1)
  const layerStart: number[] = []
  for (let layer = 0; layer < layerCount; layer++) {
    layerStart.push(v)
    v += layerSize[layer]!
    channelStart.set(layer, v)
    v += channelSize(layer)
  }
  const bodyEnd = v
  for (const it of items.values()) it.v = layerStart[it.layer]! + (layerSize[it.layer]! - it.cv) / 2

  // --- 5. Out to x/y -------------------------------------------------------------
  const flipV = (value: number) => (flipped ? bodyStart + bodyEnd - value : value)
  const toXY = (p: Point): Point => {
    const fv = flipV(p.y)
    return vertical ? { x: p.x, y: fv } : { x: fv, y: p.x }
  }

  const nodes: PositionedNode[] = [...items.values()].map(it => {
    const vTop = flipped ? bodyStart + bodyEnd - (it.v + it.cv) : it.v
    return vertical
      ? { ...it.node, x: it.u, y: vTop, width: it.cu, height: it.cv }
      : { ...it.node, x: vTop, y: it.u, width: it.cv, height: it.cu }
  })

  const edges: PositionedEdge[] = routes.map(route => {
    const edge = graph.edges[route.edgeIndex]!
    const style = { ...(graph.linkStyles.get('default') ?? {}), ...(graph.linkStyles.get(route.edgeIndex) ?? {}) }
    return {
      source: edge.source,
      target: edge.target,
      label: edge.label,
      style: edge.style,
      hasArrowStart: edge.hasArrowStart,
      hasArrowEnd: edge.hasArrowEnd,
      startKind: edge.startKind,
      endKind: edge.endKind,
      points: simplify(route.points.map(point => toXY(point()))),
      labelPosition: route.label ? toXY(route.label.at()) : undefined,
      inlineStyle: Object.keys(style).length > 0 ? style : undefined,
    }
  })

  const lanes: PositionedLane[] = diagram.lanes.map((lane, index) => {
    const band = { u: laneLeft[index]!, v: padding, cu: laneSize[index]!, cv: bodyEnd - padding }
    return vertical
      ? {
          id: lane.id, label: lane.label,
          x: band.u, y: band.v, width: band.cu, height: band.cv,
          header: { x: band.u, y: padding, width: band.cu, height: headerSize },
        }
      : {
          id: lane.id, label: lane.label,
          x: band.v, y: band.u, width: band.cv, height: band.cu,
          header: { x: padding, y: band.u, width: headerSize, height: band.cu },
        }
  })

  const totalV = bodyEnd + padding
  return {
    direction: diagram.direction,
    width: vertical ? totalU : totalV,
    height: vertical ? totalV : totalU,
    lanes,
    nodes,
    edges,
    laneOf,
  }
}

/** Drop repeated points and points in the middle of a straight run */
function simplify(points: Point[]): Point[] {
  const out: Point[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue
    const before = out[out.length - 2]
    if (last && before) {
      const straight = (Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01)
      if (straight) out.pop()
    }
    out.push(p)
  }
  return out
}
