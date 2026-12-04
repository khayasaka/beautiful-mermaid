// ============================================================================
// ASCII renderer — ER diagrams
//
// Renders erDiagram text to ASCII/Unicode art.
// Each entity is a 2-section box (header | attributes).
// Relationships are drawn as lines with crow's foot notation at endpoints.
//
// Layout: entities are placed in a grid pattern (multiple rows if needed).
// Relationship lines use Manhattan routing between entity boxes.
// ============================================================================

import { parseErDiagram } from '../er/parser.ts'
import type { ErDiagram, ErEntity, ErAttribute, Cardinality } from '../er/types.ts'
import type { Canvas, AsciiConfig, RoleCanvas, CharRole, AsciiTheme, ColorMode } from './types.ts'
import { mkCanvas, mkRoleCanvas, canvasToString, increaseSize, increaseRoleCanvasSize, setRole } from './canvas.ts'
import { drawMultiBox } from './draw.ts'
import { splitLines } from './multiline-utils.ts'

/** Classify a character from a box drawing as 'border' or 'text'. */
function classifyBoxChar(ch: string): CharRole {
  if (/^[┌┐└┘├┤┬┴┼│─╭╮╰╯+\-|]$/.test(ch)) return 'border'
  return 'text'
}

// ============================================================================
// Entity box content
// ============================================================================

/** Format an attribute line: "PK type name" or "FK type name" etc. */
function formatAttribute(attr: ErAttribute): string {
  const keyStr = attr.keys.length > 0 ? attr.keys.join(',') + ' ' : '   '
  return `${keyStr}${attr.type} ${attr.name}`
}

/** Build sections for an entity box: [header], [attributes] */
function buildEntitySections(entity: ErEntity): string[][] {
  // Support multi-line entity names
  const header = splitLines(entity.label)
  const attrs = entity.attributes.map(formatAttribute)
  if (attrs.length === 0) return [header]
  return [header, attrs]
}

// ============================================================================
// Crow's foot notation
// ============================================================================

/** A side of an entity box where a relationship line attaches. */
type Side = 'right' | 'left' | 'bottom' | 'top'

/**
 * Returns the characters of a crow's foot cardinality marker: the one next to
 * the box, and the one after it along the line (null to keep the line there).
 *
 * The character next to the box shows the most (a bar for one, a crow's foot
 * opening toward the box for many); a circle after it shows that the least is
 * zero, as the Mermaid notation puts `o` on the line's side of `|` or `{`:
 *   one:       │      exactly one        (||)
 *   zero-one:  │○     zero or one        (|o)
 *   many:      ╢      one or more        (}|)
 *   zero-many: ╢○     zero or more       (}o)
 * shown here for a line leaving the right side of a box.
 *
 * @param card - The cardinality type
 * @param useAscii - Use ASCII-only characters
 * @param side - The side of the box the line attaches to
 */
function getCrowsFootChars(card: Cardinality, useAscii: boolean, side: Side): [string, string | null] {
  const horizontal = side === 'right' || side === 'left'
  const bar = horizontal ? (useAscii ? '|' : '│') : (useAscii ? '-' : '─')
  const crowsFoot: Record<Side, string> = useAscii
    ? { right: '>', left: '<', bottom: 'v', top: '^' }
    : { right: '╢', left: '╟', bottom: '╧', top: '╤' }
  const near = card === 'one' || card === 'zero-one' ? bar : crowsFoot[side]
  const far = card === 'zero-one' || card === 'zero-many' ? (useAscii ? 'o' : '○') : null
  return [near, far]
}

// ============================================================================
// Positioned entity
// ============================================================================

interface PlacedEntity {
  entity: ErEntity
  sections: string[][]
  x: number
  y: number
  width: number
  height: number
}

// ============================================================================
// Connected Component Detection
// ============================================================================

/**
 * Find connected components in the ER diagram using DFS.
 * Treats relationships as undirected edges for connectivity.
 *
 * Returns an array of entity ID sets, one per connected component.
 */
function findConnectedComponents(diagram: ErDiagram): Set<string>[] {
  const visited = new Set<string>()
  const components: Set<string>[] = []

  // Build undirected adjacency list from relationships
  const neighbors = new Map<string, Set<string>>()
  for (const ent of diagram.entities) {
    neighbors.set(ent.id, new Set())
  }
  for (const rel of diagram.relationships) {
    neighbors.get(rel.entity1)?.add(rel.entity2)
    neighbors.get(rel.entity2)?.add(rel.entity1)
  }

  // DFS to find each component
  function dfs(startId: string, component: Set<string>): void {
    const stack = [startId]
    while (stack.length > 0) {
      const nodeId = stack.pop()!
      if (visited.has(nodeId)) continue

      visited.add(nodeId)
      component.add(nodeId)

      for (const neighbor of neighbors.get(nodeId) ?? []) {
        if (!visited.has(neighbor)) {
          stack.push(neighbor)
        }
      }
    }
  }

  // Find all components
  for (const ent of diagram.entities) {
    if (!visited.has(ent.id)) {
      const component = new Set<string>()
      dfs(ent.id, component)
      if (component.size > 0) {
        components.push(component)
      }
    }
  }

  return components
}

// ============================================================================
// Layout and rendering
// ============================================================================

// Directions, indexed: right, left, down, up
const DX = [1, -1, 0, 0]
const DY = [0, 0, 1, -1]
const OPPOSITE = [1, 0, 3, 2]
// The bits for a cell's connections, as in the class diagram renderer
const UP = 1
const DOWN = 2
const LEFT = 4
const RIGHT = 8
/** The connection bit for leaving a cell in each direction */
const DIR_BIT = [RIGHT, LEFT, DOWN, UP]
const SIDE_DIR: Record<Side, number> = { right: 0, left: 1, bottom: 2, top: 3 }

/** Extra cost of a bend, so lines keep few corners */
const TURN_COST = 3
/** Extra cost of crossing another line */
const CROSS_COST = 4
/** How many times the gaps between boxes grow before lines that find no room are left out */
const MAX_ATTEMPTS = 6

/** A point where a relationship line leaves or enters a box. */
interface Port {
  side: Side
  /** The cell next to the box, which holds the marker's first character */
  near: number
  /** The cell after it, which holds the marker's second character or the line */
  far: number
  /** The first cell of the routed path, one past `far` */
  start: number
  /** The direction pointing away from the box */
  dir: number
  /** Preference: points nearer the middle of a side cost less */
  cost: number
}

/** Minimal binary heap of [cost, id] pairs, ordered by cost. */
class MinHeap {
  private items: Array<[number, number]> = []
  get size(): number { return this.items.length }
  push(item: [number, number]): void {
    const a = this.items
    a.push(item)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p]![0] <= a[i]![0]) break
      ;[a[p], a[i]] = [a[i]!, a[p]!]
      i = p
    }
  }
  pop(): [number, number] {
    const a = this.items
    const top = a[0]!
    const last = a.pop()!
    if (a.length > 0) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < a.length && a[l]![0] < a[m]![0]) m = l
        if (r < a.length && a[r]![0] < a[m]![0]) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i]!, a[m]!]
        i = m
      }
    }
    return top
  }
}

/**
 * Render a Mermaid ER diagram to ASCII/Unicode text.
 *
 * Pipeline: parse → build boxes → component-aware layout → route relationships → draw → string.
 *
 * Entities are placed in a grid, as before. Each relationship is then routed on
 * the character grid as its own line: the shortest path with few bends that keeps
 * off the boxes and the cells around them, never runs along another line (it may
 * cross one at a right angle) and leaves two cells at each end for the markers.
 * Each label is placed in free cells near the middle of its line, and later lines
 * keep off it. Where a line or a label finds no room, the gaps between the boxes
 * grow and the routing starts over, so no relationship is lost or merged with another.
 */
export function renderErAscii(text: string, config: AsciiConfig, colorMode?: ColorMode, theme?: AsciiTheme): string {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  const diagram = parseErDiagram(lines)

  if (diagram.entities.length === 0) return ''

  const useAscii = config.useAscii

  // --- Build entity box dimensions ---
  const entitySections = new Map<string, string[][]>()
  /** The widest line of each box's text; the box's width also depends on its padding */
  const entityTextW = new Map<string, number>()
  const entityBoxH = new Map<string, number>()
  /** Rows of each box (from its top) that hold a divider between sections */
  const entityDividers = new Map<string, Set<number>>()

  for (const ent of diagram.entities) {
    const sections = buildEntitySections(ent)
    entitySections.set(ent.id, sections)

    let maxTextW = 0
    for (const section of sections) {
      for (const line of section) maxTextW = Math.max(maxTextW, line.length)
    }

    let totalLines = 0
    const dividers = new Set<number>()
    for (const [i, section] of sections.entries()) {
      totalLines += Math.max(section.length, 1)
      if (i < sections.length - 1) dividers.add(totalLines + i + 1)
    }
    const boxH = totalLines + (sections.length - 1) + 2

    entityTextW.set(ent.id, maxTextW)
    entityBoxH.set(ent.id, boxH)
    entityDividers.set(ent.id, dividers)
  }

  const labelLines = diagram.relationships.map(rel => (rel.label ? splitLines(rel.label) : []))
  const maxLabelW = Math.max(0, ...labelLines.flat().map(l => l.length))
  const maxLabelH = Math.max(0, ...labelLines.map(l => l.length))

  // --- Find connected components ---
  const components = findConnectedComponents(diagram)

  for (let attempt = 0; ; attempt++) {
    // Boxes side by side leave room for a label under the line between them
    const hGap = Math.max(6, maxLabelW) + 4 * attempt
    // Room for both ends' markers and a row to turn on
    const vGap = 5 + 2 * attempt
    // Wider boxes have more points along their tops and bottoms for lines to leave from
    const pad = 1 + Math.floor(attempt / 2)
    const result = layoutAndDraw(hGap, vGap, pad, attempt === MAX_ATTEMPTS)
    if (result !== null) return result
  }

  /** Lays out and draws the diagram with the given gaps, or returns null if a line or label finds no room (unless `force`). */
  function layoutAndDraw(hGap: number, vGap: number, pad: number, force: boolean): string | null {
    const componentGap = Math.max(6, vGap)
    // Room left of and above the boxes for lines and labels; the drawing is cropped to what was drawn
    const originX = maxLabelW + 4
    const originY = maxLabelH + 4

    // --- Layout: place each component, then stack components vertically ---
    const placed = new Map<string, PlacedEntity>()
    let currentY = originY

    for (const component of components) {
      // Get entities in this component (preserve original order for consistency)
      const componentEntities = diagram.entities.filter(e => component.has(e.id))

      // Layout entities within this component horizontally
      // Use sqrt-based row limit for larger components
      const maxPerRow = Math.max(2, Math.ceil(Math.sqrt(componentEntities.length)))

      let currentX = originX
      let maxRowH = 0
      let colCount = 0

      for (const ent of componentEntities) {
        const w = entityTextW.get(ent.id)! + 2 * pad + 2
        const h = entityBoxH.get(ent.id)!

        if (colCount >= maxPerRow) {
          // Wrap to next row within this component
          currentY += maxRowH + vGap
          currentX = originX
          maxRowH = 0
          colCount = 0
        }

        placed.set(ent.id, {
          entity: ent,
          sections: entitySections.get(ent.id)!,
          x: currentX,
          y: currentY,
          width: w,
          height: h,
        })

        currentX += w + hGap
        maxRowH = Math.max(maxRowH, h)
        colCount++
      }

      // Move to next component row (add gap between components)
      currentY += maxRowH + componentGap
    }

    // --- Routing grid ---
    // Room around the boxes for lines that go round them and for labels
    let layoutW = 0
    let layoutH = 0
    for (const p of placed.values()) {
      layoutW = Math.max(layoutW, p.x + p.width)
      layoutH = Math.max(layoutH, p.y + p.height)
    }
    const W = layoutW + 4 + maxLabelW + 2
    const GH = layoutH + 4 + maxLabelH + 1
    const cellOf = (x: number, y: number): number => y * W + x
    const inBounds = (x: number, y: number): boolean => x >= 0 && x < W && y >= 0 && y < GH

    /** 1 inside a box */
    const box = new Uint8Array(W * GH)
    /** 1 on the ring of cells around a box, which lines keep off */
    const ring = new Uint8Array(W * GH)
    /** The connection bits of the lines through each cell */
    const bits = new Uint8Array(W * GH)
    /** 1 where a solid line runs */
    const solid = new Uint8Array(W * GH)
    /** 1 for a marker's cell, 2 for a label's */
    const taken = new Uint8Array(W * GH)
    /** 1 on the ring of cells around a label, which later lines keep off so the label stays by its own line */
    const halo = new Uint8Array(W * GH)
    const overlay = new Map<number, { ch: string; role: CharRole }>()

    for (const p of placed.values()) {
      for (let y = p.y - 1; y <= p.y + p.height; y++) {
        for (let x = p.x - 1; x <= p.x + p.width; x++) {
          if (!inBounds(x, y)) continue
          const inside = x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height
          if (inside) box[cellOf(x, y)] = 1
          else ring[cellOf(x, y)] = 1
        }
      }
    }

    /** The points along the given sides of a box that a line can still use */
    function portsOf(id: string, sides: Side[]): Port[] {
      const p = placed.get(id)!
      const dividers = entityDividers.get(id)!
      const midX = p.x + Math.floor(p.width / 2)
      const midY = p.y + Math.floor(p.height / 2)
      const ports: Port[] = []
      for (const side of sides) {
        const dir = SIDE_DIR[side]
        const horizontal = dir < 2
        // Along the side, inside its corners; a horizontal line never meets a section divider
        const from = horizontal ? p.y + 1 : p.x + 1
        const to = horizontal ? p.y + p.height - 2 : p.x + p.width - 2
        for (let t = from; t <= to; t++) {
          if (horizontal && dividers.has(t - p.y)) continue
          const nx = horizontal ? (side === 'right' ? p.x + p.width : p.x - 1) : t
          const ny = horizontal ? t : (side === 'bottom' ? p.y + p.height : p.y - 1)
          const fx = nx + DX[dir]!
          const fy = ny + DY[dir]!
          const sx = fx + DX[dir]!
          const sy = fy + DY[dir]!
          if (!inBounds(nx, ny) || !inBounds(fx, fy) || !inBounds(sx, sy)) continue
          const near = cellOf(nx, ny)
          const far = cellOf(fx, fy)
          const start = cellOf(sx, sy)
          if (box[near] || taken[near] || bits[near] || halo[near]) continue
          if (box[far] || ring[far] || taken[far] || bits[far] || halo[far]) continue
          if (box[start] || ring[start] || taken[start] || bits[start] || halo[start]) continue
          if (besideLine(fx, fy, near, dir) || besideLine(sx, sy, far, dir)) continue
          // A space between two markers along a side, so each line's marker reads on its own
          const ax = horizontal ? 0 : 1
          const ay = horizontal ? 1 : 0
          if ((inBounds(nx - ax, ny - ay) && taken[cellOf(nx - ax, ny - ay)] === 1) ||
              (inBounds(nx + ax, ny + ay) && taken[cellOf(nx + ax, ny + ay)] === 1)) continue
          const cost = horizontal ? Math.abs(t - midY) * 2 : Math.abs(t - midX)
          ports.push({ side, near, far, start, dir, cost })
        }
      }
      return ports
    }

    /**
     * Whether a line next to (x, y) would run beside the new line there: any line in
     * the cells around it but the one it comes from (`from`) and, ahead in direction
     * `dir`, a line it can cross straight through.
     */
    function besideLine(x: number, y: number, from: number, dir: number): boolean {
      for (let d = 0; d < 4; d++) {
        const ax = x + DX[d]!
        const ay = y + DY[d]!
        if (!inBounds(ax, ay)) continue
        const c = cellOf(ax, ay)
        if (c === from || !bits[c]) continue
        if (d === dir && bits[c] === (d < 2 ? UP | DOWN : LEFT | RIGHT)) continue
        return true
      }
      return false
    }

    /** Routes a line from one of `from` to one of `to`; returns the ports used, the cells between them (start to end) and the path's cost. */
    function route(from: Port[], to: Port[]): { a: Port; b: Port; cells: number[]; cost: number } | null {
      const n = W * GH * 4
      const dist = new Float64Array(n).fill(Infinity)
      const prev = new Int32Array(n).fill(-1)
      const origin = new Int32Array(n).fill(-1)
      const heap = new MinHeap()
      for (const [i, port] of from.entries()) {
        const id = port.start * 4 + port.dir
        if (port.cost < dist[id]!) {
          dist[id] = port.cost
          origin[id] = i
          heap.push([port.cost, id])
        }
      }
      // A line reaches a port at its start cell, heading toward the box
      const goalsAt = new Map<number, number[]>()
      for (const [i, port] of to.entries()) {
        const id = port.start * 4 + OPPOSITE[port.dir]!
        goalsAt.set(id, [...(goalsAt.get(id) ?? []), i])
      }
      const finishFrom = new Int32Array(to.length).fill(-1)
      const finishCost = new Float64Array(to.length).fill(Infinity)

      while (heap.size > 0) {
        const [cost, id] = heap.pop()
        if (id < 0) {
          // A finished line: the cheapest way to one of the target's ports
          const gi = -1 - id
          const cells: number[] = []
          for (let cur = finishFrom[gi]!; cur >= 0; cur = prev[cur]!) cells.push(cur >> 2)
          cells.reverse()
          return { a: from[origin[finishFrom[gi]!]!]!, b: to[gi]!, cells, cost }
        }
        if (cost > dist[id]!) continue

        const goals = goalsAt.get(id)
        if (goals) {
          const a = from[origin[id]!]!
          for (const gi of goals) {
            const b = to[gi]!
            // A line from a box to itself needs two different ports
            if (a.near === b.near || a.near === b.far || a.far === b.near || a.far === b.far || a.start === b.far || a.far === b.start) continue
            const total = cost + b.cost
            if (total < finishCost[gi]!) {
              finishCost[gi] = total
              finishFrom[gi] = id
              heap.push([total, -1 - gi])
            }
          }
        }

        const cell = id >> 2
        const dir = id & 3
        const x = cell % W
        const y = (cell - x) / W
        for (let nd = 0; nd < 4; nd++) {
          if (nd === OPPOSITE[dir]) continue
          const turn = nd !== dir
          // A line crosses another straight through, never turning on it
          if (turn && bits[cell]) continue
          const nx = x + DX[nd]!
          const ny = y + DY[nd]!
          if (!inBounds(nx, ny)) continue
          const next = cellOf(nx, ny)
          if (box[next] || ring[next] || taken[next] || halo[next]) continue
          const b = bits[next]!
          if (b && b !== (nd < 2 ? UP | DOWN : LEFT | RIGHT)) continue
          // Off a crossing, a line keeps a cell away from other lines, so two lines never read as one
          if (!b && besideLine(nx, ny, cell, nd)) continue
          const nid = next * 4 + nd
          const ncost = cost + 1 + (turn ? TURN_COST : 0) + (b ? CROSS_COST : 0)
          if (ncost < dist[nid]!) {
            dist[nid] = ncost
            prev[nid] = id
            origin[nid] = origin[id]!
            heap.push([ncost, nid])
          }
        }
      }
      return null
    }

    /** Places a label's lines in free cells near the middle of a line's cells; false if none fit. */
    function placeLabel(path: number[], textLines: string[]): boolean {
      const lw = Math.max(...textLines.map(l => l.length))
      const lh = textLines.length
      /** Whether a cell has a line running across (horizontal) or along (vertical) */
      const lineAt = (x: number, y: number, mask: number): boolean => inBounds(x, y) && (bits[cellOf(x, y)]! & mask) !== 0
      /**
       * Whether the label fits at (x0, y0). `side` is where the label's own line is:
       * the cells on the other side must hold no line that runs along the label,
       * which would leave it between two lines.
       */
      const fits = (x0: number, y0: number, side: 'above' | 'below' | 'left' | 'right'): boolean => {
        for (let y = y0; y < y0 + lh; y++) {
          for (let x = x0; x < x0 + lw; x++) {
            if (!inBounds(x, y)) return false
            const c = cellOf(x, y)
            if (box[c] || bits[c] || taken[c]) return false
          }
          // Keep a space between two labels on one row
          if (inBounds(x0 - 1, y) && taken[cellOf(x0 - 1, y)] === 2) return false
          if (inBounds(x0 + lw, y) && taken[cellOf(x0 + lw, y)] === 2) return false
          if (side === 'left' && (lineAt(x0 - 1, y, 0xf) || lineAt(x0 + lw, y, UP | DOWN))) return false
          if (side === 'right' && (lineAt(x0 + lw, y, 0xf) || lineAt(x0 - 1, y, UP | DOWN))) return false
        }
        for (let x = x0; x < x0 + lw; x++) {
          if (side === 'above' && lineAt(x, y0 + lh, LEFT | RIGHT)) return false
          if (side === 'below' && lineAt(x, y0 - 1, LEFT | RIGHT)) return false
        }
        return true
      }
      const put = (x0: number, y0: number, align: 'center' | 'left' | 'right'): void => {
        for (let y = y0 - 1; y <= y0 + lh; y++) {
          for (let x = x0 - 1; x <= x0 + lw; x++) {
            if (!inBounds(x, y)) continue
            if (y >= y0 && y < y0 + lh && x >= x0 && x < x0 + lw) taken[cellOf(x, y)] = 2
            else halo[cellOf(x, y)] = 1
          }
        }
        textLines.forEach((line, i) => {
          const pad = align === 'center' ? Math.floor((lw - line.length) / 2) : align === 'right' ? lw - line.length : 0
          for (let j = 0; j < line.length; j++) {
            overlay.set(cellOf(x0 + pad + j, y0 + i), { ch: line[j]!, role: 'text' })
          }
        })
      }
      // Cells from the middle of the line outward
      const mid = (path.length - 1) / 2
      const order = path.map((_, i) => i).sort((i, j) => Math.abs(i - mid) - Math.abs(j - mid) || i - j)
      for (const i of order) {
        const x = path[i]! % W
        const y = (path[i]! - x) / W
        const other = path[i < path.length - 1 ? i + 1 : i - 1]!
        const horizontal = Math.floor(other / W) === y
        if (horizontal) {
          // Centered on the line's middle where this cell is next to it (the middle may fall between two cells)
          const step = (other % W) - x
          const cx = Math.abs(mid - i) <= 0.5 ? x + (mid - i) * (i < path.length - 1 ? step : -step) : x
          // Under the line, then over it, centered or shifted a little
          for (const [y0, side] of [[y + 1, 'above'], [y - lh, 'below']] as const) {
            for (let k = 0; k <= Math.ceil(lw / 2); k++) {
              for (const s of k === 0 ? [0] : [k, -k]) {
                const x0 = Math.round(cx - lw / 2) + s
                if (fits(x0, y0, side)) { put(x0, y0, 'center'); return true }
              }
            }
          }
        } else {
          // Right of the line, then left of it, a space away (fits() checks that the space holds no line)
          const y0 = y - Math.floor((lh - 1) / 2)
          if (fits(x + 2, y0, 'left')) { put(x + 2, y0, 'left'); return true }
          if (fits(x - 1 - lw, y0, 'right')) { put(x - 1 - lw, y0, 'right'); return true }
        }
      }
      return false
    }

    // --- Route relationships, nearest boxes first, and lines from a box to itself last ---
    const centerOf = (p: PlacedEntity): [number, number] => [p.x + p.width / 2, p.y + p.height / 2]
    const order = diagram.relationships
      .map((rel, i) => ({ rel, i }))
      .filter(({ rel }) => placed.has(rel.entity1) && placed.has(rel.entity2))
      .map(({ rel, i }) => {
        const [x1, y1] = centerOf(placed.get(rel.entity1)!)
        const [x2, y2] = centerOf(placed.get(rel.entity2)!)
        return { rel, i, d: rel.entity1 === rel.entity2 ? Infinity : Math.abs(x1 - x2) + Math.abs(y1 - y2) }
      })
      .sort((a, b) => a.d - b.d || a.i - b.i)

    for (const { rel, i } of order) {
      const allSides: Side[] = ['right', 'left', 'bottom', 'top']
      let found: ReturnType<typeof route> = null
      if (rel.entity1 === rel.entity2) {
        // A line from a box to itself comes back to another side: routed from each side in turn, the cheapest kept
        let best = Infinity
        for (const side of allSides) {
          const r = route(portsOf(rel.entity1, [side]), portsOf(rel.entity2, allSides.filter(s => s !== side)))
          if (r && r.cost < best) {
            best = r.cost
            found = r
          }
        }
      } else {
        found = route(portsOf(rel.entity1, allSides), portsOf(rel.entity2, allSides))
      }
      if (!found) {
        if (force) continue
        return null
      }
      const { a, b, cells } = found
      const path = [a.near, a.far, ...cells, b.far, b.near]
      for (let k = 0; k + 1 < path.length; k++) {
        const c1 = path[k]!
        const c2 = path[k + 1]!
        const d = c2 - c1 === 1 ? 0 : c2 - c1 === -1 ? 1 : c2 > c1 ? 2 : 3
        bits[c1]! |= DIR_BIT[d]!
        bits[c2]! |= DIR_BIT[OPPOSITE[d]!]!
        if (rel.identifying) {
          solid[c1] = 1
          solid[c2] = 1
        }
      }
      for (const [port, card] of [[a, rel.cardinality1], [b, rel.cardinality2]] as const) {
        const [nearCh, farCh] = getCrowsFootChars(card, useAscii, port.side)
        taken[port.near] = 1
        taken[port.far] = 1
        overlay.set(port.near, { ch: nearCh, role: 'arrow' })
        if (farCh) overlay.set(port.far, { ch: farCh, role: 'arrow' })
      }
      const textLines = labelLines[i]!
      if (textLines.length > 0 && !placeLabel(path, textLines) && !force) return null
    }

    // --- Create canvas, cropped to what was drawn ---
    let minX = W
    let minY = GH
    let maxX = 0
    let maxY = 0
    for (let c = 0; c < W * GH; c++) {
      if (box[c] || bits[c] || overlay.has(c)) {
        minX = Math.min(minX, c % W)
        minY = Math.min(minY, Math.floor(c / W))
        maxX = Math.max(maxX, c % W)
        maxY = Math.max(maxY, Math.floor(c / W))
      }
    }
    const canvas = mkCanvas(maxX - minX, maxY - minY)
    const rc = mkRoleCanvas(maxX - minX, maxY - minY)

    /** Set a character on the canvas, given in routing grid coordinates, and track its role. */
    function setC(gx: number, gy: number, ch: string, role: CharRole): void {
      const x = gx - minX
      const y = gy - minY
      if (x >= 0 && x < canvas.length && y >= 0 && y < (canvas[0]?.length ?? 0)) {
        canvas[x]![y] = ch
        setRole(rc, x, y, role)
      }
    }

    // --- Draw entity boxes ---
    for (const p of placed.values()) {
      const boxCanvas = drawMultiBox(p.sections, useAscii, pad)
      for (let bx = 0; bx < boxCanvas.length; bx++) {
        for (let by = 0; by < boxCanvas[0]!.length; by++) {
          const ch = boxCanvas[bx]![by]!
          if (ch !== ' ') setC(p.x + bx, p.y + by, ch, classifyBoxChar(ch))
        }
      }
    }

    // --- Draw relationship lines, then markers and labels over them ---
    const H = useAscii ? '-' : '─'
    const V = useAscii ? '|' : '│'
    const dashH = useAscii ? '.' : '╌'
    const dashV = useAscii ? ':' : '┊'
    const corners: Record<number, string> = {
      [UP | RIGHT]: '└', [UP | LEFT]: '┘', [DOWN | RIGHT]: '┌', [DOWN | LEFT]: '┐',
    }
    for (let c = 0; c < W * GH; c++) {
      const b = bits[c]!
      if (!b) continue
      const x = c % W
      const y = Math.floor(c / W)
      const v = b & (UP | DOWN)
      const h = b & (LEFT | RIGHT)
      if (!h) setC(x, y, solid[c] ? V : dashV, 'line')
      else if (!v) setC(x, y, solid[c] ? H : dashH, 'line')
      else setC(x, y, useAscii ? '+' : corners[b] ?? '┼', 'corner')
    }
    for (const [c, { ch, role }] of overlay) setC(c % W, Math.floor(c / W), ch, role)

    return canvasToString(canvas, { roleCanvas: rc, colorMode, theme })
  }
}
