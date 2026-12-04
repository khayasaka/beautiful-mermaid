// ============================================================================
// State diagram notes beside their states
//
// Mermaid draws a note beside the state it annotates (right of it, or left of it),
// joined by a dotted line, by putting the two in a group laid out left to right.
// Here ELK lays out each annotated state as a box with room for its notes too
// (MermaidGraph.nodeRoom), so the other nodes and the edges keep clear of the room;
// after layout the state takes back its own size and its notes go into the room.
//
// The room is across the flow: right and left of the state in TD and BT, where the
// transitions run up and down, and below (`right of`) and above (`left of`) it in LR
// and RL, where a note beside the state would lie on the transitions. It is as large on
// both sides, so the state stays at the centre of the box and the edges ELK joins to
// the box's centre reach the state.
//
// Two other ways were tried: placing the notes after layout without room put notes past
// other states, or moved nodes away from their edges where it made room, and wrapping
// each state with its notes in a hidden left-to-right group upset ELK's routing of the
// edges crossing into the groups.
// ============================================================================

import type { MermaidGraph, MermaidSubgraph, NodeRoom, Point, PositionedGraph, PositionedGroup, PositionedNode } from './types.ts'

/** A note taken out of the graph, with the state it annotates and its side */
export interface NoteLink {
  id: string
  label: string
  stateId: string
  side: 'left' | 'right'
}

/** Gap between a state and its notes, and between notes on one side */
const NOTE_GAP = 32

type Size = { width: number; height: number }
type SizeOf = (label: string, shape: string) => Size

/** Whether the graph flows left and right, so notes go above and below their states */
function flowsAcross(graph: MermaidGraph): boolean {
  return graph.direction === 'LR' || graph.direction === 'RL'
}

/**
 * Take the notes and the edges joining them out of a graph, and give each annotated state
 * room for its notes. The edges come after the transitions (parser.ts), so the transitions
 * keep their numbers for linkStyle. `sizeOf` sizes a node by its label and shape.
 */
export function splitNotes(graph: MermaidGraph, sizeOf: SizeOf): { graph: MermaidGraph; notes: NoteLink[] } {
  const noteIds = new Set([...graph.nodes.values()].filter(n => n.shape === 'note').map(n => n.id))
  if (noteIds.size === 0) return { graph, notes: [] }

  const notes: NoteLink[] = []
  for (const edge of graph.edges) {
    const noteIsSource = noteIds.has(edge.source)
    if (!noteIsSource && !noteIds.has(edge.target)) continue
    const id = noteIsSource ? edge.source : edge.target
    notes.push({
      id,
      label: graph.nodes.get(id)!.label,
      stateId: noteIsSource ? edge.target : edge.source,
      side: noteIsSource ? 'left' : 'right',
    })
  }

  // A composite state is not a node and gets no room
  const across = flowsAcross(graph)
  const nodeRoom = new Map<string, NodeRoom>()
  for (const [stateId, side] of stackKeys(notes)) {
    if (!graph.nodes.has(stateId)) continue
    const sizes = notesOn(notes, stateId, side).map(n => sizeOf(n.label, 'note'))
    const room = nodeRoom.get(stateId) ?? { left: 0, right: 0, top: 0, bottom: 0, minWidth: 0, minHeight: 0 }
    if (across) {
      // Stacked side by side under or over the state
      const depth = Math.max(room.top, Math.max(...sizes.map(s => s.height)) + NOTE_GAP)
      room.top = depth
      room.bottom = depth
      room.minWidth = Math.max(room.minWidth, stackLength(sizes.map(s => s.width)))
    } else {
      // Stacked one under another beside the state
      const depth = Math.max(room.left, Math.max(...sizes.map(s => s.width)) + NOTE_GAP)
      room.left = depth
      room.right = depth
      room.minHeight = Math.max(room.minHeight, stackLength(sizes.map(s => s.height)))
    }
    nodeRoom.set(stateId, room)
  }

  const nodes = new Map([...graph.nodes].filter(([id]) => !noteIds.has(id)))
  const edges = graph.edges.filter(e => !noteIds.has(e.source) && !noteIds.has(e.target))
  const withoutNotes = (sg: MermaidSubgraph): MermaidSubgraph => ({
    ...sg,
    nodeIds: sg.nodeIds.filter(id => !noteIds.has(id)),
    children: sg.children.map(withoutNotes),
  })
  return { graph: { ...graph, nodes, edges, subgraphs: graph.subgraphs.map(withoutNotes), nodeRoom }, notes }
}

/** Each state and side that has notes, once */
function stackKeys(notes: NoteLink[]): Array<[string, 'left' | 'right']> {
  const keys = new Map<string, [string, 'left' | 'right']>()
  for (const n of notes) keys.set(`${n.side}:${n.stateId}`, [n.stateId, n.side])
  return [...keys.values()]
}

function notesOn(notes: NoteLink[], stateId: string, side: 'left' | 'right'): NoteLink[] {
  return notes.filter(n => n.stateId === stateId && n.side === side)
}

/** The length of notes stacked in a row, with gaps between them */
function stackLength(lengths: number[]): number {
  return lengths.reduce((sum, l) => sum + l, 0) + NOTE_GAP * (lengths.length - 1)
}

function findGroup(groups: PositionedGroup[], id: string): PositionedGroup | undefined {
  for (const g of groups) {
    if (g.id === id) return g
    const inner = findGroup(g.children, id)
    if (inner) return inner
  }
  return undefined
}

function allGroups(groups: PositionedGroup[]): PositionedGroup[] {
  return groups.flatMap(g => [g, ...allGroups(g.children)])
}

/**
 * Every edge point and label position once: merged edges share point objects
 * (layout-engine.ts bundles fan-in and fan-out edges), so moving each edge's points would move those twice
 */
function edgePoints(g: PositionedGraph): Point[] {
  const points = new Set<Point>()
  for (const e of g.edges) {
    for (const p of e.points) points.add(p)
    if (e.labelPosition) points.add(e.labelPosition)
  }
  return [...points]
}

const near = (a: number, b: number) => Math.abs(a - b) < 1

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high))
}

/**
 * Give each state laid out with room its own size back, at the centre of the room, and bring
 * the ends of its edges to it. An end on the box's top or bottom moves to the state's top or
 * bottom, within its width, and an end on a side to the state's side, within its height. The
 * point before a moved end moves with it, so the edge stays orthogonal; where that point is the
 * edge's other end, on another node, a bend is put in half way instead, and the edge's label
 * goes to the middle of the new path.
 */
function shrinkToState(positioned: PositionedGraph, node: PositionedNode, own: Size): void {
  const box = { x: node.x, y: node.y, width: node.width, height: node.height }
  node.width = own.width
  node.height = own.height
  node.x = box.x + (box.width - own.width) / 2
  node.y = box.y + (box.height - own.height) / 2

  for (const edge of positioned.edges) {
    const ends = [...(edge.source === node.id ? [false] : []), ...(edge.target === node.id ? [true] : [])]
    for (const reversed of ends) {
      // The path from this node's end: index 0 is the end to move and index 1 the point before it
      const path = reversed ? [...edge.points].reverse() : [...edge.points]
      const end = path[0]
      const next = path[1]
      if (end === undefined || next === undefined) continue
      const onTop = near(end.y, box.y)
      const onBottom = near(end.y, box.y + box.height)
      const onLeft = near(end.x, box.x)
      const onRight = near(end.x, box.x + box.width)
      if (!onTop && !onBottom && !onLeft && !onRight) continue
      const target = onLeft || onRight
        ? { x: onLeft ? node.x : node.x + node.width, y: clamp(end.y, node.y + 6, node.y + node.height - 6) }
        : { x: clamp(end.x, node.x + 8, node.x + node.width - 8), y: onTop ? node.y : node.y + node.height }
      // Along the segment before the end: x for a vertical segment, y for a horizontal one
      const vertical = near(next.x, end.x)
      const shift = vertical ? !near(target.x, end.x) : !near(target.y, end.y)
      if (shift && path.length === 2) {
        // The point before is the other end: bend half way instead of moving it
        const bend = vertical
          ? [{ x: target.x, y: (end.y + next.y) / 2 }, { x: next.x, y: (end.y + next.y) / 2 }]
          : [{ x: (end.x + next.x) / 2, y: target.y }, { x: (end.x + next.x) / 2, y: next.y }]
        path.splice(1, 0, ...bend)
      } else if (shift) {
        if (vertical) next.x = target.x
        else next.y = target.y
      }
      end.x = target.x
      end.y = target.y
      edge.points = reversed ? path.reverse() : path
      if (shift && edge.labelPosition) edge.labelPosition = pathMiddle(edge.points)
    }
  }
}

/** The point half way along a path */
function pathMiddle(points: Point[]): Point {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y))
  let rest = lengths.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i]!) {
      const a = points[i]!
      const b = points[i + 1]!
      const t = lengths[i]! === 0 ? 0 : rest / lengths[i]!
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    rest -= lengths[i]!
  }
  return { ...points[points.length - 1]! }
}

/**
 * Place the notes in the room beside (or under and over) their states, stacked where a side
 * has several, each joined to its state by a dotted line with a bend half way where it does
 * not run straight. The states were laid out with room for them (splitNotes).
 */
export function placeNotes(
  positioned: PositionedGraph,
  graph: MermaidGraph,
  notes: NoteLink[],
  sizeOf: SizeOf,
  padding: number
): PositionedGraph {
  if (notes.length === 0) return positioned

  for (const stateId of graph.nodeRoom?.keys() ?? []) {
    const node = positioned.nodes.find(n => n.id === stateId)
    const mNode = graph.nodes.get(stateId)
    if (node && mNode) shrinkToState(positioned, node, sizeOf(mNode.label, mNode.shape))
  }

  const across = flowsAcross(graph)
  for (const [stateId, side] of stackKeys(notes)) {
    const anchor = positioned.nodes.find(n => n.id === stateId) ?? findGroup(positioned.groups, stateId)
    if (anchor === undefined) continue
    const stack = notesOn(notes, stateId, side)
    const sizes = stack.map(n => sizeOf(n.label, 'note'))
    const after = side === 'right'
    // Along the stack: down the side in TD, along under or over the state in LR
    let along = across
      ? anchor.x + anchor.width / 2 - stackLength(sizes.map(s => s.width)) / 2
      : anchor.y + anchor.height / 2 - stackLength(sizes.map(s => s.height)) / 2
    stack.forEach((note, i) => {
      const { width, height } = sizes[i]!
      const x = across ? along : after ? anchor.x + anchor.width + NOTE_GAP : anchor.x - NOTE_GAP - width
      const y = across ? (after ? anchor.y + anchor.height + NOTE_GAP : anchor.y - NOTE_GAP - height) : along
      positioned.nodes.push({ id: note.id, label: note.label, shape: 'note', x, y, width, height })
      along += (across ? width : height) + NOTE_GAP

      // From the state's side (or its bottom or top), within its extent, to the note's facing side
      const path: Point[] = across
        ? [
            { x: clamp(x + width / 2, anchor.x + 8, anchor.x + anchor.width - 8), y: after ? anchor.y + anchor.height : anchor.y },
            { x: x + width / 2, y: after ? y : y + height },
          ]
        : [
            { x: after ? anchor.x + anchor.width : anchor.x, y: clamp(y + height / 2, anchor.y + 6, anchor.y + anchor.height - 6) },
            { x: after ? x : x + width, y: y + height / 2 },
          ]
      const [from, to] = path as [Point, Point]
      const straight = across ? near(from.x, to.x) : near(from.y, to.y)
      const points = straight ? [from, to] : across
        ? [from, { x: from.x, y: (from.y + to.y) / 2 }, { x: to.x, y: (from.y + to.y) / 2 }, to]
        : [from, { x: (from.x + to.x) / 2, y: from.y }, { x: (from.x + to.x) / 2, y: to.y }, to]
      positioned.edges.push({
        source: after ? stateId : note.id,
        target: after ? note.id : stateId,
        style: 'dotted',
        hasArrowStart: false,
        hasArrowEnd: false,
        points: after ? points : points.reverse(),
      })
    })
  }

  return fitDrawing(positioned, padding)
}

/**
 * Move everything so the leftmost and topmost parts sit at the padding, and size the drawing
 * to fit: the room left unused around a state (it is as large on both sides) is cut off
 */
function fitDrawing(g: PositionedGraph, padding: number): PositionedGraph {
  const rects = [...g.nodes, ...allGroups(g.groups)]
  const points = edgePoints(g)
  const minX = Math.min(...rects.map(r => r.x), ...points.map(p => p.x))
  const minY = Math.min(...rects.map(r => r.y), ...points.map(p => p.y))
  const dx = padding - minX
  const dy = padding - minY
  for (const n of g.nodes) { n.x += dx; n.y += dy }
  for (const p of points) { p.x += dx; p.y += dy }
  for (const group of allGroups(g.groups)) { group.x += dx; group.y += dy }
  g.width = Math.max(...rects.map(r => r.x + r.width), ...points.map(p => p.x)) + padding
  g.height = Math.max(...rects.map(r => r.y + r.height), ...points.map(p => p.y)) + padding
  return g
}
