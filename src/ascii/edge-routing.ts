// ============================================================================
// ASCII renderer — direction system and edge path determination
//
// Ported from AlexanderGrooff/mermaid-ascii cmd/direction.go + cmd/mapping_edge.go.
// Handles direction constants, edge attachment point selection,
// and dual-path comparison for optimal edge routing.
// ============================================================================

import type { GridCoord, Direction, AsciiEdge, AsciiGraph } from './types.ts'
import {
  Up, Down, Left, Right, UpperRight, UpperLeft, LowerRight, LowerLeft, Middle,
  gridCoordDirection, gridCoordEquals, gridKey,
} from './types.ts'
import { getPath, mergePath } from './pathfinder.ts'
import { getEffectiveDirection, getNodeSubgraph } from './grid.ts'

// ============================================================================
// Direction utilities
// ============================================================================

export function getOpposite(d: Direction): Direction {
  if (d === Up) return Down
  if (d === Down) return Up
  if (d === Left) return Right
  if (d === Right) return Left
  if (d === UpperRight) return LowerLeft
  if (d === UpperLeft) return LowerRight
  if (d === LowerRight) return UpperLeft
  if (d === LowerLeft) return UpperRight
  return Middle
}

/** Compare directions by value (not reference). */
export function dirEquals(a: Direction, b: Direction): boolean {
  return a.x === b.x && a.y === b.y
}

/**
 * Determine 8-way direction from one coordinate to another.
 * Uses the coordinate difference to pick one of 8 cardinal/ordinal directions.
 */
export function determineDirection(from: { x: number; y: number }, to: { x: number; y: number }): Direction {
  if (from.x === to.x) {
    return from.y < to.y ? Down : Up
  } else if (from.y === to.y) {
    return from.x < to.x ? Right : Left
  } else if (from.x < to.x) {
    return from.y < to.y ? LowerRight : UpperRight
  } else {
    return from.y < to.y ? LowerLeft : UpperLeft
  }
}

// ============================================================================
// Start/end direction selection for edges
// ============================================================================

/** Self-reference routing (node points to itself). */
function selfReferenceDirection(graphDirection: string): [Direction, Direction, Direction, Direction] {
  if (graphDirection === 'LR') return [Right, Down, Down, Right]
  return [Down, Right, Right, Down]
}

/**
 * Determine preferred and alternative start/end directions for an edge.
 * Returns [preferredStart, preferredEnd, alternativeStart, alternativeEnd].
 *
 * The edge routing tries both pairs and picks the shorter path.
 * Direction selection depends on relative node positions and graph direction (LR vs TD).
 */
export function determineStartAndEndDir(
  edge: AsciiEdge,
  graphDirection: string,
): [Direction, Direction, Direction, Direction] {
  if (edge.from === edge.to) return selfReferenceDirection(graphDirection)

  const d = determineDirection(edge.from.gridCoord!, edge.to.gridCoord!)

  let preferredDir: Direction
  let preferredOppositeDir: Direction
  let alternativeDir: Direction
  let alternativeOppositeDir: Direction

  const isBackwards = graphDirection === 'LR'
    ? (dirEquals(d, Left) || dirEquals(d, UpperLeft) || dirEquals(d, LowerLeft))
    : (dirEquals(d, Up) || dirEquals(d, UpperLeft) || dirEquals(d, UpperRight))

  if (dirEquals(d, LowerRight)) {
    if (graphDirection === 'LR') {
      preferredDir = Down; preferredOppositeDir = Left
      alternativeDir = Right; alternativeOppositeDir = Up
    } else {
      preferredDir = Right; preferredOppositeDir = Up
      alternativeDir = Down; alternativeOppositeDir = Left
    }
  } else if (dirEquals(d, UpperRight)) {
    if (graphDirection === 'LR') {
      preferredDir = Up; preferredOppositeDir = Left
      alternativeDir = Right; alternativeOppositeDir = Down
    } else {
      preferredDir = Right; preferredOppositeDir = Down
      alternativeDir = Up; alternativeOppositeDir = Left
    }
  } else if (dirEquals(d, LowerLeft)) {
    if (graphDirection === 'LR') {
      preferredDir = Down; preferredOppositeDir = Down
      alternativeDir = Left; alternativeOppositeDir = Up
    } else {
      preferredDir = Left; preferredOppositeDir = Up
      alternativeDir = Down; alternativeOppositeDir = Right
    }
  } else if (dirEquals(d, UpperLeft)) {
    if (graphDirection === 'LR') {
      preferredDir = Down; preferredOppositeDir = Down
      alternativeDir = Left; alternativeOppositeDir = Down
    } else {
      preferredDir = Right; preferredOppositeDir = Right
      alternativeDir = Up; alternativeOppositeDir = Right
    }
  } else if (isBackwards) {
    if (graphDirection === 'LR' && dirEquals(d, Left)) {
      preferredDir = Down; preferredOppositeDir = Down
      alternativeDir = Left; alternativeOppositeDir = Right
    } else if (graphDirection === 'TD' && dirEquals(d, Up)) {
      preferredDir = Right; preferredOppositeDir = Right
      alternativeDir = Up; alternativeOppositeDir = Down
    } else {
      preferredDir = d; preferredOppositeDir = getOpposite(d)
      alternativeDir = d; alternativeOppositeDir = getOpposite(d)
    }
  } else {
    // Default: go in the natural direction
    preferredDir = d; preferredOppositeDir = getOpposite(d)
    alternativeDir = d; alternativeOppositeDir = getOpposite(d)
  }

  return [preferredDir, preferredOppositeDir, alternativeDir, alternativeOppositeDir]
}

// ============================================================================
// Edge end points
// ============================================================================

/**
 * What the edge ends attached at each point of each graph draw there: 'none',
 * 'arrow', 'circle' or 'cross', by the point's grid key. Edges that attach at
 * one point share its cell, so the marker drawn there is read as every one's.
 */
const endpointKinds = new WeakMap<AsciiGraph, Map<string, string>>()

/** The pairs of points edges of each graph run between, unordered, so a second edge between the same points is noticed */
const endpointPairs = new WeakMap<AsciiGraph, Set<string>>()
const pairKey = (a: GridCoord, b: GridCoord): string => [gridKey(a), gridKey(b)].sort().join('|')

/** What an edge draws at its start or its end. */
function edgeEndKind(edge: AsciiEdge, end: 'start' | 'end'): string {
  if (end === 'start') return edge.hasArrowStart ? (edge.startKind ?? 'arrow') : 'none'
  return edge.hasArrowEnd ? (edge.endKind ?? 'arrow') : 'none'
}

/** Records the points an edge's routed path attaches at, with what it draws there. */
export function registerEdgeEnds(graph: AsciiGraph, edge: AsciiEdge): void {
  if (edge.path.length === 0) return
  let kinds = endpointKinds.get(graph)
  if (!kinds) {
    kinds = new Map()
    endpointKinds.set(graph, kinds)
  }
  kinds.set(gridKey(edge.path[0]!), edgeEndKind(edge, 'start'))
  kinds.set(gridKey(edge.path[edge.path.length - 1]!), edgeEndKind(edge, 'end'))
  let pairs = endpointPairs.get(graph)
  if (!pairs) {
    pairs = new Set()
    endpointPairs.set(graph, pairs)
  }
  pairs.add(pairKey(edge.path[0]!, edge.path[edge.path.length - 1]!))
}

/**
 * Whether ends at these points would be misread: an edge end at a point where
 * an earlier edge's end draws something else (an arrow where a line ends plainly,
 * a circle where an arrow is), both ends of one edge at one point, or both ends
 * at the points an earlier edge runs between (its line would be drawn over that
 * edge's, two edges read as one). Ends that draw the same share the point, as
 * lines joining into one arrow do.
 */
function endsClash(graph: AsciiGraph, from: GridCoord, fromKind: string, to: GridCoord, toKind: string): boolean {
  if (gridCoordEquals(from, to)) return true
  if (endpointPairs.get(graph)?.has(pairKey(from, to))) return true
  const kinds = endpointKinds.get(graph)
  if (!kinds) return false
  const at = (c: GridCoord, kind: string): boolean => {
    const existing = kinds.get(gridKey(c))
    return existing !== undefined && existing !== kind
  }
  return at(from, fromKind) || at(to, toKind)
}

// ============================================================================
// Edge path determination
// ============================================================================

/**
 * Determine the path for an edge by trying two candidate routes (preferred + alternative)
 * and picking the shorter one. Sets edge.path, edge.startDir, edge.endDir.
 *
 * A route whose ends would land where earlier edges' ends draw something else is
 * passed over, and if both are, the shortest route between any other pair of node
 * sides that avoids that is taken. Two edges between the same nodes in opposite
 * directions thus get two lines (A --> B and B --> A would otherwise run along
 * one line, read as one edge with arrows at both ends), and an edge's start
 * marker is not hidden under another edge's line or marker.
 *
 * When both A* paths fail (common for edges crossing subgraph boundaries), falls back
 * to a direct path using the start/end points. This ensures edges always have a path
 * for arrowhead rendering.
 *
 * Uses the effective direction for edge routing, respecting subgraph direction overrides
 * when both source and target are in the same subgraph.
 */
export function determinePath(graph: AsciiGraph, edge: AsciiEdge): void {
  // Determine effective direction for this edge
  // If both nodes are in the same subgraph with a direction override, use it
  // Otherwise, use the graph's direction (not source's effective direction)
  const sourceSg = getNodeSubgraph(graph, edge.from)
  const targetSg = getNodeSubgraph(graph, edge.to)
  const effectiveDir = (sourceSg && sourceSg === targetSg && sourceSg.direction)
    ? sourceSg.direction
    : graph.config.graphDirection

  const [preferredDir, preferredOppositeDir, alternativeDir, alternativeOppositeDir] =
    determineStartAndEndDir(edge, effectiveDir)

  interface Route { startDir: Direction; endDir: Direction; from: GridCoord; to: GridCoord; path: GridCoord[] | null }
  const routeBetween = (startDir: Direction, endDir: Direction): Route => {
    const from = gridCoordDirection(edge.from.gridCoord!, startDir)
    const to = gridCoordDirection(edge.to.gridCoord!, endDir)
    const path = getPath(graph.grid, from, to)
    return { startDir, endDir, from, to, path: path ? mergePath(path) : null }
  }
  const fromKind = edgeEndKind(edge, 'start')
  const toKind = edgeEndKind(edge, 'end')
  const clear = (r: Route): boolean => r.path !== null && !endsClash(graph, r.from, fromKind, r.to, toKind)
  const use = (r: Route, path: GridCoord[]): void => {
    edge.startDir = r.startDir
    edge.endDir = r.endDir
    edge.path = path
    registerEdgeEnds(graph, edge)
  }

  // The preferred and the alternative path; the shorter first, the preferred on a tie
  const preferred = routeBetween(preferredDir, preferredOppositeDir)
  const alternative = routeBetween(alternativeDir, alternativeOppositeDir)
  const found = [preferred, alternative]
    .filter(r => r.path !== null)
    .sort((a, b) => a.path!.length - b.path!.length)

  const first = found.find(clear)
  if (first) {
    use(first, first.path!)
    return
  }

  // Both would put an end where another edge's end draws something else:
  // the shortest path between any other pair of sides that does not
  const sides = effectiveDir === 'LR' ? [Right, Down, Up, Left] : [Down, Right, Left, Up]
  const tried = (s: Direction, t: Direction): boolean =>
    [preferred, alternative].some(r => dirEquals(r.startDir, s) && dirEquals(r.endDir, t))
  let best: Route | null = null
  for (const s of sides) {
    for (const t of sides) {
      if (tried(s, t)) continue
      const r = routeBetween(s, t)
      if (clear(r) && (best === null || r.path!.length < best.path!.length)) best = r
    }
  }
  if (best) {
    use(best, best.path!)
    return
  }

  // No path keeps the ends apart: the shorter of the two, as before
  if (found.length > 0) {
    use(found[0]!, found[0]!.path!)
    return
  }

  // Both paths failed — create a direct fallback path
  // This happens for edges crossing subgraph boundaries where A* can't find
  // a clear route. We create a direct path from source to target exit points
  // so arrowheads can still be rendered correctly.
  use(preferred, [preferred.from, preferred.to])
}

/**
 * Find the best line segment in an edge's path to place a label on.
 * Prefers vertical segments for TD/BT graphs and horizontal for LR/RL to avoid
 * label collisions when multiple edges share initial segments.
 * Falls back to the widest segment if none are suitable.
 * Also increases the column width at the label position to fit the text.
 */
export function determineLabelLine(graph: AsciiGraph, edge: AsciiEdge): void {
  if (edge.text.length === 0) return

  const lenLabel = edge.text.length
  const pathLen = edge.path.length
  const isVerticalFlow = graph.config.graphDirection === 'TD'

  // Collect all segments with their widths and orientation
  const segments: {
    line: [GridCoord, GridCoord]
    width: number
    index: number
    isVertical: boolean
  }[] = []

  // A node's left and right columns hold its borders, which edges attach at the
  // middle of. Widening one for a label moves that middle off the border, leaving
  // the edge's end (and its arrow) apart from the node.
  const borderColumns = new Set<number>()
  for (const node of graph.nodes) {
    if (!node.gridCoord) continue
    borderColumns.add(node.gridCoord.x)
    borderColumns.add(node.gridCoord.x + 2)
  }
  const middleColumn = (line: [GridCoord, GridCoord]): number => {
    const lo = Math.min(line[0].x, line[1].x)
    const hi = Math.max(line[0].x, line[1].x)
    return lo + Math.floor((hi - lo) / 2)
  }

  const allSegments: typeof segments = []
  for (let i = 1; i < pathLen; i++) {
    const p1 = edge.path[i - 1]!
    const p2 = edge.path[i]!
    const line: [GridCoord, GridCoord] = [p1, p2]
    const width = calculateLineWidth(graph, line)
    // A segment is vertical if X coords are same, horizontal if Y coords are same
    const isVertical = p1.x === p2.x
    allSegments.push({ line, width, index: i, isVertical })
  }
  // Segments whose label column is not a node's border column, if there are any
  const offBorders = allSegments.filter(s => !borderColumns.has(middleColumn(s.line)))
  const pool = offBorders.length > 0 ? offBorders : allSegments
  // A vertical segment one row long, between a corner and a node, has its middle
  // where the arrow head or the line's start at the node is drawn, which a label
  // there would cover; such segments are used only if there is no other
  const roomy = pool.filter(s => !(s.isVertical && Math.abs(s.line[0].y - s.line[1].y) <= 1))
  segments.push(...(roomy.length > 0 ? roomy : pool))

  // Find segments wide enough for the label, excluding the first segment
  // The first segment is often shared between edges from the same source node
  const suitableSegments = segments.filter(s => s.width >= lenLabel && s.index > 1)

  let largestLine: [GridCoord, GridCoord]

  if (suitableSegments.length > 0) {
    // Prefer segments near the end of the path (closer to target)
    // This avoids the shared initial segments from source
    suitableSegments.sort((a, b) => b.index - a.index)
    largestLine = suitableSegments[0]!.line
  } else {
    // Fall back to any suitable segment including the first
    const fallbackSegments = segments.filter(s => s.width >= lenLabel)
    if (fallbackSegments.length > 0) {
      fallbackSegments.sort((a, b) => b.index - a.index)
      largestLine = fallbackSegments[0]!.line
    } else {
      // No segment wide enough — use the widest one
      segments.sort((a, b) => b.width - a.width)
      largestLine = segments[0]?.line ?? [edge.path[0]!, edge.path[1]!]
    }
  }

  // Ensure column at midpoint is wide enough for the label
  const minX = Math.min(largestLine[0].x, largestLine[1].x)
  const maxX = Math.max(largestLine[0].x, largestLine[1].x)
  const middleX = minX + Math.floor((maxX - minX) / 2)

  const current = graph.columnWidth.get(middleX) ?? 0
  graph.columnWidth.set(middleX, Math.max(current, lenLabel + 2))

  edge.labelLine = [largestLine[0], largestLine[1]]
}

/** Calculate the total character width of a line segment by summing column widths. */
function calculateLineWidth(graph: AsciiGraph, line: [GridCoord, GridCoord]): number {
  let total = 0
  const startX = Math.min(line[0].x, line[1].x)
  const endX = Math.max(line[0].x, line[1].x)
  for (let x = startX; x <= endX; x++) {
    total += graph.columnWidth.get(x) ?? 0
  }
  return total
}
