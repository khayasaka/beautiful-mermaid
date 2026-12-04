// ============================================================================
// ASCII renderer — class diagrams
//
// Renders classDiagram text to ASCII/Unicode art.
// Each class is a multi-compartment box (header | attributes | methods).
// Relationships are drawn as lines between classes with UML markers.
//
// Layout: level-based top-down. "From" classes are placed above "to" classes
// for all relationship types, matching ELK/mermaid.com behavior.
// Relationship lines use simple Manhattan routing (vertical + horizontal).
// Lines between neighboring levels leave a box from points that keep them apart
// (one point per marker, so subclasses branch from one inheritance triangle),
// each crossing the gap on a row of its own, with markers drawn over every line.
// ============================================================================

import { parseClassDiagram, relationshipEnds } from '../class/parser.ts'
import type { ClassDiagram, ClassNode, ClassMember, ClassRelationship, ClassEndMarker } from '../class/types.ts'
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
// Class member formatting
// ============================================================================

/** Format a class member as a display string: visibility + name + optional type */
function formatMember(m: ClassMember): string {
  const vis = m.visibility || ''
  const type = m.type ? `: ${m.type}` : ''
  return `${vis}${m.name}${type}`
}

/** Build the text sections for a class box: [header], [attributes], [methods] */
function buildClassSections(cls: ClassNode): string[][] {
  // Header section: optional annotation + class name (may be multi-line)
  const header: string[] = []
  if (cls.annotation) header.push(`<<${cls.annotation}>>`)
  // Support multi-line class names
  const nameLines = splitLines(cls.label)
  header.push(...nameLines)

  // Attributes section
  const attrs = cls.attributes.map(formatMember)

  // Methods section
  const methods = cls.methods.map(formatMember)

  // If no attrs and no methods, just return header (1-section box)
  if (attrs.length === 0 && methods.length === 0) return [header]
  // If no methods, return header + attrs (2-section box)
  if (methods.length === 0) return [header, attrs]
  // Full 3-section box
  return [header, attrs, methods]
}

// ============================================================================
// Relationship marker characters
// ============================================================================

/**
 * The character for the marker at one end of a relationship line, or '' for none.
 * Lines leave and enter boxes through their tops and bottoms, and a triangle or an
 * arrow points into its box: up when it is under the box, down when it is over it.
 */
function endMarkerChar(marker: ClassEndMarker, useAscii: boolean, pointsUp: boolean): string {
  switch (marker) {
    case 'triangle':
      // Hollow triangle (inheritance, realization), pointing at the class it is next to
      return pointsUp ? (useAscii ? '^' : '△') : (useAscii ? 'v' : '▽')
    case 'arrow':
      return pointsUp ? (useAscii ? '^' : '▲') : (useAscii ? 'v' : '▼')
    case 'filled-diamond':
      // Composition — the same whichever way the line runs
      return useAscii ? '*' : '◆'
    case 'diamond':
      // Aggregation
      return useAscii ? 'o' : '◇'
    case 'lollipop':
      // Lollipop (`()--`), a circle at the class
      return useAscii ? 'O' : '○'
    default:
      return ''
  }
}

// ============================================================================
// Layout and rendering
// ============================================================================

/** Positioned class node on the canvas */
interface PlacedClass {
  cls: ClassNode
  sections: string[][]
  x: number
  y: number
  width: number
  height: number
}

/**
 * Render a Mermaid class diagram to ASCII/Unicode text.
 *
 * Pipeline: parse → build boxes → level-based layout → draw boxes → draw relationships → string.
 */
export function renderClassAscii(text: string, config: AsciiConfig, colorMode?: ColorMode, theme?: AsciiTheme): string {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))
  const diagram = parseClassDiagram(lines)

  if (diagram.classes.length === 0) return ''

  const useAscii = config.useAscii
  const hGap = 4  // horizontal gap between class boxes
  const vGap = 3  // vertical gap between levels (enough for relationship lines)

  // --- Build box dimensions for each class ---
  const classSections = new Map<string, string[][]>()
  const classBoxW = new Map<string, number>()
  const classBoxH = new Map<string, number>()

  for (const cls of diagram.classes) {
    const sections = buildClassSections(cls)
    classSections.set(cls.id, sections)

    // Compute box dimensions from drawMultiBox logic
    let maxTextW = 0
    for (const section of sections) {
      for (const line of section) maxTextW = Math.max(maxTextW, line.length)
    }
    const boxW = maxTextW + 4 // 2 border + 2 padding

    let totalLines = 0
    for (const section of sections) totalLines += Math.max(section.length, 1)
    const boxH = totalLines + (sections.length - 1) + 2 // section lines + dividers + top/bottom border

    classBoxW.set(cls.id, boxW)
    classBoxH.set(cls.id, boxH)
  }

  // --- Assign levels: topological sort based on directed relationships ---
  // All relationship types place "from" above "to" in the layout, matching
  // ELK's layered algorithm and the official mermaid.com renderer behavior.
  // For "Animal <|-- Dog": from="Animal", to="Dog" → Animal above Dog.
  //
  // Every relationship type (including association and dependency) forces nodes
  // to different levels. Same-row routing for mixed diagrams causes collisions:
  // detour lines overlap with cross-level routing, and labels overwrite box borders.

  const classById = new Map<string, ClassNode>()
  for (const cls of diagram.classes) classById.set(cls.id, cls)

  const parents = new Map<string, Set<string>>()  // child → set of parent IDs
  const children = new Map<string, Set<string>>() // parent → set of child IDs

  for (const rel of diagram.relationships) {
    // For inheritance/realization, the marker (hollow triangle) points to the parent.
    // - `Animal <|-- Dog` (markerAt='from'): Animal is parent, Dog is child
    // - `Bird ..|> Flyable` (markerAt='to'): Flyable is parent, Bird is child
    // For other relationships, use the default from→to direction.
    const isHierarchical = rel.type === 'inheritance' || rel.type === 'realization'
    const parentId = isHierarchical && rel.markerAt === 'to' ? rel.to : rel.from
    const childId = isHierarchical && rel.markerAt === 'to' ? rel.from : rel.to

    if (!parents.has(childId)) parents.set(childId, new Set())
    parents.get(childId)!.add(parentId)
    if (!children.has(parentId)) children.set(parentId, new Set())
    children.get(parentId)!.add(childId)
  }

  // BFS from roots (classes that have no parents) to assign levels.
  // Cap at classes.length - 1 to prevent infinite loops on cyclic graphs
  // (e.g. View --> Model and Model ..> View would otherwise push levels
  // upward forever). In a DAG the longest path has at most N-1 edges.
  const level = new Map<string, number>()
  const roots = diagram.classes.filter(c => !parents.has(c.id) || parents.get(c.id)!.size === 0)
  const queue: string[] = roots.map(c => c.id)
  for (const id of queue) level.set(id, 0)

  const levelCap = diagram.classes.length - 1
  let qi = 0
  while (qi < queue.length) {
    const id = queue[qi++]!
    const childSet = children.get(id)
    if (!childSet) continue
    for (const childId of childSet) {
      const newLevel = (level.get(id) ?? 0) + 1
      if (newLevel > levelCap) continue // cycle detected — skip to prevent infinite loop
      if (!level.has(childId) || level.get(childId)! < newLevel) {
        level.set(childId, newLevel)
        queue.push(childId)
      }
    }
  }

  // Assign remaining (unconnected) classes to level 0
  for (const cls of diagram.classes) {
    if (!level.has(cls.id)) level.set(cls.id, 0)
  }

  // --- Position classes by level ---
  // Group classes by level
  const maxLevel = Math.max(...[...level.values()], 0)
  const levelGroups: string[][] = Array.from({ length: maxLevel + 1 }, () => [])
  for (const cls of diagram.classes) {
    levelGroups[level.get(cls.id)!]!.push(cls.id)
  }

  // Compute positions: each level is a row, classes in a row are spaced horizontally.
  // Horizontal positions come first: where each relationship leaves and enters
  // its boxes, and so how many rows the lines between two levels need, depend on them.
  const xOf = new Map<string, number>()
  const levelMaxH: number[] = []
  for (let lv = 0; lv <= maxLevel; lv++) {
    let currentX = 0
    let maxH = 0
    for (const id of levelGroups[lv]!) {
      xOf.set(id, currentX)
      currentX += classBoxW.get(id)! + hGap
      maxH = Math.max(maxH, classBoxH.get(id)!)
    }
    levelMaxH[lv] = maxH
  }

  const levelOf = (id: string): number => level.get(id)!
  const centerOf = (id: string): number => xOf.get(id)! + Math.floor(classBoxW.get(id)! / 2)

  // --- Where each relationship leaves and enters its boxes ---
  // Lines that leave one side of a box with the same marker there (such as two
  // subclasses' inheritance lines into their parent) share one point, so the
  // marker is drawn once and the lines branch from it. Lines with different
  // markers leave from different points along the side, in the left-to-right
  // order of the boxes at their other ends, so each line can be told apart:
  // drawn from one point, a later line would hide an earlier one's marker.
  interface RelEnds {
    /** Down: "to" is on a lower level. Up: on a higher level. Same: on the same level. */
    dir: 'down' | 'up' | 'same'
    /** The marker drawn at each end, or '' for none */
    fromMarker: string
    toMarker: string
    /** The shared point each end attaches to (box, side, marker and line style) */
    fromKey: string
    toKey: string
    /** Whether the two boxes are on neighboring levels, the line then running through the gap between them */
    neighbor: boolean
    /** For a line between neighboring levels, its point on the upper box's bottom and on the lower box's top */
    upperKey: string
    lowerKey: string
  }
  const relEnds: RelEnds[] = diagram.relationships.map(rel => {
    const lf = levelOf(rel.from)
    const lt = levelOf(rel.to)
    const dir = lt > lf ? 'down' : lt < lf ? 'up' : 'same'
    const ends = relationshipEnds(rel)
    const fromSide = dir === 'up' ? 'top' : 'bottom'
    const toSide = dir === 'down' ? 'top' : 'bottom'
    // Each end's marker, as written, pointing into its box
    const fromMarker = endMarkerChar(ends.fromEnd, useAscii, fromSide === 'bottom')
    const toMarker = endMarkerChar(ends.toEnd, useAscii, toSide === 'bottom')
    const style = ends.dashed ? 'dashed' : 'solid'
    // Separated by line breaks, which no class id holds. A multiplicity is written
    // next to its end, so ends with different multiplicities get points of their own.
    const fromKey = [rel.from, fromSide, fromMarker, style, rel.fromCardinality ?? ''].join('\n')
    const toKey = [rel.to, toSide, toMarker, style, rel.toCardinality ?? ''].join('\n')
    return {
      dir,
      fromMarker,
      toMarker,
      fromKey,
      toKey,
      neighbor: Math.abs(lt - lf) === 1,
      upperKey: dir === 'down' ? fromKey : toKey,
      lowerKey: dir === 'down' ? toKey : fromKey,
    }
  })

  // The points along each side of each box: the side's groups, each with the centers of the boxes at their other ends
  const sideGroups = new Map<string, Map<string, number[]>>()
  const addToSide = (key: string, otherCenter: number): void => {
    // The key starts with the box and the side
    const side = key.split('\n').slice(0, 2).join('\n')
    if (!sideGroups.has(side)) sideGroups.set(side, new Map())
    const groups = sideGroups.get(side)!
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(otherCenter)
  }
  diagram.relationships.forEach((rel, i) => {
    addToSide(relEnds[i]!.fromKey, centerOf(rel.to))
    addToSide(relEnds[i]!.toKey, centerOf(rel.from))
  })
  // Each point's column. A side with one point keeps the box's center; a side with
  // more puts each as near as it can above (or below) the boxes at its other ends,
  // two columns apart at least, so a line whose target is straight below goes straight
  // down. The points on the tops of a level are placed first, and the points on the
  // bottoms of the level above keep off their columns (but for their own targets'), so
  // a line leaving a box never runs down the same column another line comes down.
  const pointX = new Map<string, number>()
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length
  const placeAlong = (side: string, groups: Map<string, number[]>, avoid: (key: string, col: number) => boolean): void => {
    const box = side.split('\n')[0]!
    const left = xOf.get(box)!
    const w = classBoxW.get(box)!
    // Columns inside the box's corners
    const lo = left + Math.min(1, w - 1)
    const hi = left + Math.max(w - 2, 0)
    const clamp = (x: number): number => Math.min(hi, Math.max(lo, x))
    const center = left + Math.floor(w / 2)
    const entries = [...groups.entries()]
      .map(([key, others]) => ({ key, want: groups.size === 1 ? center : clamp(Math.round(mean(others))) }))
      .sort((a, b) => a.want - b.want)
    // Left to right, each at its wanted column or the next free one past the one before it
    const cols: number[] = []
    entries.forEach((e, i) => {
      let c = i === 0 ? e.want : Math.max(e.want, cols[i - 1]! + 2)
      while (c < hi && avoid(e.key, c)) c++
      cols.push(c)
    })
    // Where that ran past the right corner, right to left, each back inside and two columns before the next
    for (let i = entries.length - 1; i >= 0; i--) {
      const limit = i === entries.length - 1 ? hi : cols[i + 1]! - 2
      if (cols[i]! <= limit) continue
      let c = limit
      while (c > lo && avoid(entries[i]!.key, c)) c--
      cols[i] = c
    }
    // A side too narrow for all its points puts the rest at its left edge
    entries.forEach((e, i) => pointX.set(e.key, Math.max(left, cols[i]!)))
  }
  // The lower points each upper point leads to, by the lines between neighboring levels.
  // Only those lines run through the gap, so only their ends are kept apart.
  const ownTargets = new Map<string, Set<string>>()
  const nextLevelTargets = new Set<string>()
  for (const ends of relEnds) {
    if (!ends.neighbor) continue
    if (!ownTargets.has(ends.upperKey)) ownTargets.set(ends.upperKey, new Set())
    ownTargets.get(ends.upperKey)!.add(ends.lowerKey)
    nextLevelTargets.add(ends.lowerKey)
  }
  const sideIsBottom = (side: string): boolean => side.split('\n')[1] === 'bottom'
  for (const [side, groups] of sideGroups) {
    if (!sideIsBottom(side)) placeAlong(side, groups, () => false)
  }
  for (const [side, groups] of sideGroups) {
    if (!sideIsBottom(side)) continue
    const lv = levelOf(side.split('\n')[0]!)
    // The columns lines come down to the next level's tops, with the point each belongs to
    const below = new Map<number, string[]>()
    for (const [topSide, topGroups] of sideGroups) {
      if (sideIsBottom(topSide) || levelOf(topSide.split('\n')[0]!) !== lv + 1) continue
      for (const key of topGroups.keys()) {
        if (!nextLevelTargets.has(key)) continue
        const col = pointX.get(key)!
        below.set(col, [...(below.get(col) ?? []), key])
      }
    }
    placeAlong(side, groups, (key, col) => {
      const own = ownTargets.get(key)
      const at = below.get(col)
      if (!own || !at) return false
      return !at.every(target => own.has(target))
    })
  }

  // --- Rows for the lines between neighboring levels ---
  // A line between neighboring levels runs down from its point on the upper box, across
  // on a row of the gap between the levels, and down to its point on the lower box,
  // whichever way it points. The lines from one upper point share a row; lines from
  // different points whose spans overlap get rows of their own, so none runs along
  // another, and the gap grows to hold them.
  interface Bus { key: string; level: number; trunk: number; targets: number[]; x1: number; x2: number }
  const buses = new Map<string, Bus>()
  diagram.relationships.forEach((rel, i) => {
    const ends = relEnds[i]!
    if (!ends.neighbor) return
    const key = ends.upperKey
    const trunk = pointX.get(key)!
    const toX = pointX.get(ends.lowerKey)!
    const level = Math.min(levelOf(rel.from), levelOf(rel.to))
    const bus = buses.get(key) ?? { key, level, trunk, targets: [], x1: trunk, x2: trunk }
    bus.targets.push(toX)
    bus.x1 = Math.min(bus.x1, toX)
    bus.x2 = Math.max(bus.x2, toX)
    buses.set(key, bus)
  })
  // Spans one column apart don't touch
  const overlap = (a: Bus, b: Bus): boolean => a.x1 <= b.x2 + 1 && b.x1 <= a.x2 + 1
  const inside = (x: number, bus: Bus): boolean => x > bus.x1 && x < bus.x2
  // Which of two overlapping buses goes on the higher row: a bus whose trunk stands
  // inside the other's span goes higher, so the trunk ends above the other's row
  // instead of crossing it; a bus with a branch inside the other's span goes lower,
  // so the branch starts below the other's row. Otherwise the left trunk goes higher.
  const higherFirst = (a: Bus, b: Bus): number => {
    if (overlap(a, b)) {
      if (inside(a.trunk, b) !== inside(b.trunk, a)) return inside(a.trunk, b) ? -1 : 1
      const aBranch = a.targets.some(t => inside(t, b))
      const bBranch = b.targets.some(t => inside(t, a))
      if (aBranch !== bBranch) return aBranch ? 1 : -1
    }
    return a.trunk - b.trunk
  }
  const rowOf = new Map<string, number>()
  const levelRows: number[] = []
  for (let lv = 0; lv <= maxLevel; lv++) {
    // In that order, each bus takes the row below every earlier bus it overlaps
    const ordered = [...buses.values()].filter(bus => bus.level === lv).sort(higherFirst)
    let rows = 0
    ordered.forEach((bus, i) => {
      const row = Math.max(-1, ...ordered.slice(0, i).filter(other => overlap(other, bus)).map(other => rowOf.get(other.key)!)) + 1
      rowOf.set(bus.key, row)
      rows = Math.max(rows, row + 1)
    })
    levelRows[lv] = rows
  }

  // Vertical positions: a gap holds a row for the markers under the upper level, the
  // lines' rows, and a row for the markers over the lower level
  const levelY: number[] = []
  const placed = new Map<string, PlacedClass>()
  let currentY = 0

  for (let lv = 0; lv <= maxLevel; lv++) {
    const group = levelGroups[lv]!
    if (group.length === 0) continue

    levelY[lv] = currentY
    for (const id of group) {
      placed.set(id, {
        cls: classById.get(id)!,
        sections: classSections.get(id)!,
        x: xOf.get(id)!,
        y: currentY,
        width: classBoxW.get(id)!,
        height: classBoxH.get(id)!,
      })
    }

    currentY += levelMaxH[lv]! + Math.max(vGap, levelRows[lv]! + 2)
  }

  // --- Create canvas ---
  let totalW = 0
  let totalH = 0
  for (const p of placed.values()) {
    totalW = Math.max(totalW, p.x + p.width)
    totalH = Math.max(totalH, p.y + p.height)
  }

  // Extra space for relationship lines that may go below/beside
  totalW += 4
  totalH += 2

  const canvas = mkCanvas(totalW - 1, totalH - 1)
  const rc = mkRoleCanvas(totalW - 1, totalH - 1)

  /** Set a character on the canvas and track its role. */
  function setC(x: number, y: number, ch: string, role: CharRole): void {
    if (x >= 0 && x < canvas.length && y >= 0 && y < (canvas[0]?.length ?? 0)) {
      canvas[x]![y] = ch
      setRole(rc, x, y, role)
    }
  }

  // --- Draw class boxes ---
  for (const p of placed.values()) {
    const boxCanvas = drawMultiBox(p.sections, useAscii)
    // Copy box onto main canvas at (p.x, p.y) with role tracking
    for (let bx = 0; bx < boxCanvas.length; bx++) {
      for (let by = 0; by < boxCanvas[0]!.length; by++) {
        const ch = boxCanvas[bx]![by]!
        if (ch !== ' ') {
          const cx = p.x + bx
          const cy = p.y + by
          if (cx < totalW && cy < totalH) {
            setC(cx, cy, ch, classifyBoxChar(ch))
          }
        }
      }
    }
  }

  // --- Build occupancy map for collision avoidance ---
  // Track which x positions are occupied at each y level (to avoid routing through boxes)
  const boxOccupancy: { x1: number; x2: number; y1: number; y2: number }[] = []
  for (const p of placed.values()) {
    boxOccupancy.push({
      x1: p.x,
      x2: p.x + p.width - 1,
      y1: p.y,
      y2: p.y + p.height - 1,
    })
  }

  /** Check if a point (x, y) is inside any class box */
  function isInsideBox(x: number, y: number, excludeIds?: Set<string>): boolean {
    for (const [id, p] of placed.entries()) {
      if (excludeIds?.has(id)) continue
      if (x >= p.x && x <= p.x + p.width - 1 && y >= p.y && y <= p.y + p.height - 1) {
        return true
      }
    }
    return false
  }

  /** Find a clear vertical column for routing that doesn't pass through any boxes */
  function findClearColumn(startX: number, y1: number, y2: number, excludeIds: Set<string>): number {
    // Try the original column first
    let clear = true
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
      if (isInsideBox(startX, y, excludeIds)) {
        clear = false
        break
      }
    }
    if (clear) return startX

    // Try columns to the left and right, alternating
    for (let offset = 1; offset < totalW + 10; offset++) {
      // Try right
      const rightX = startX + offset
      clear = true
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        if (isInsideBox(rightX, y, excludeIds)) {
          clear = false
          break
        }
      }
      if (clear) return rightX

      // Try left
      const leftX = startX - offset
      if (leftX >= 0) {
        clear = true
        for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
          if (isInsideBox(leftX, y, excludeIds)) {
            clear = false
            break
          }
        }
        if (clear) return leftX
      }
    }

    // Fallback to right edge of canvas + some extra space
    return totalW + 2
  }

  // --- Draw relationship lines ---
  const H = useAscii ? '-' : '─'
  const V = useAscii ? '|' : '│'
  const dashH = useAscii ? '.' : '╌'
  const dashV = useAscii ? ':' : '┊'

  // Lines to the next level are kept as the directions each cell connects to, and
  // drawn once all are known, so where lines meet or branch the cell shows the
  // junction (├, ┬, ┼…) rather than whichever line was drawn last.
  const UP = 1
  const DOWN = 2
  const LEFT = 4
  const RIGHT = 8
  const links = new Map<string, { x: number; y: number; bits: number; solid: boolean }>()
  const link = (x: number, y: number, bits: number, dashed: boolean): void => {
    const key = `${x},${y}`
    const cell = links.get(key) ?? { x, y, bits: 0, solid: false }
    cell.bits |= bits
    // A cell any solid line passes through is drawn solid
    cell.solid ||= !dashed
    links.set(key, cell)
  }
  /** A vertical run from y1 down to y2; its ends reach out only where they join a box or a marker. */
  const linkV = (x: number, y1: number, y2: number, joinTop: boolean, joinBottom: boolean, dashed: boolean): void => {
    for (let y = y1; y <= y2; y++) {
      link(x, y, (y > y1 || joinTop ? UP : 0) | (y < y2 || joinBottom ? DOWN : 0), dashed)
    }
  }
  const linkH = (x1: number, x2: number, y: number, dashed: boolean): void => {
    for (let x = x1; x <= x2; x++) {
      link(x, y, (x > x1 ? LEFT : 0) | (x < x2 ? RIGHT : 0), dashed)
    }
  }
  /** The character for a cell's directions. ASCII draws corners as '-', as the lines were drawn before. */
  const linkChar = (bits: number, solid: boolean): string => {
    const v = bits & (UP | DOWN)
    const h = bits & (LEFT | RIGHT)
    if (!h) return solid ? V : dashV
    if (!v) return solid ? H : dashH
    if (useAscii) return (v === (UP | DOWN) || h === (LEFT | RIGHT)) ? '+' : H
    const table: Record<number, string> = {
      [UP | RIGHT]: '└', [UP | LEFT]: '┘', [DOWN | RIGHT]: '┌', [DOWN | LEFT]: '┐',
      [UP | DOWN | RIGHT]: '├', [UP | DOWN | LEFT]: '┤', [LEFT | RIGHT | DOWN]: '┬', [LEFT | RIGHT | UP]: '┴',
    }
    return table[bits] ?? '┼'
  }

  // Markers and labels are drawn after every line, so no later line covers them
  const markers: Array<{ x: number; y: number; ch: string }> = []
  const labels: Array<() => void> = []
  // Multiplicities, written beside their ends last of all: the end's cell, and the
  // direction away from its box (1 down, -1 up) to move to if the row is taken.
  // Lines that share a point share its multiplicity, which is written once.
  const cards = new Map<string, { x: number; y: number; text: string; away: number }>()
  const card = (x: number, y: number, text: string | undefined, away: number): void => {
    if (text) cards.set(`${x},${y}`, { x, y, text: text.replace(/\n/g, ' '), away })
  }
  /** The cells label text (with its padding) is written to, which multiplicities keep a space from */
  const textCells = new Set<string>()

  for (const [relIndex, rel] of diagram.relationships.entries()) {
    const fromP = placed.get(rel.from)
    const toP = placed.get(rel.to)
    if (!fromP || !toP) continue

    const dashed = relationshipEnds(rel).dashed
    const lineH = dashed ? dashH : H
    const lineV = dashed ? dashV : V
    const ends = relEnds[relIndex]!

    // Exclude source and target boxes from collision detection
    const excludeIds = new Set([rel.from, rel.to])

    // Connection points: the source's and the target's points along their sides
    const fromCX = pointX.get(ends.fromKey)!
    const fromBY = fromP.y + fromP.height - 1
    const toCX = pointX.get(ends.toKey)!
    const toTY = toP.y

    // Route: Manhattan routing with collision avoidance
    // If target is on a neighboring level: down from the upper box, across on the line's row of the gap, down to the lower box
    // If target is further below: vertical down from source, horizontal if needed, vertical down to target
    // If same row: horizontal line with a small vertical detour above or below
    if (ends.neighbor) {
      const down = ends.dir === 'down'
      const upperP = down ? fromP : toP
      const lowerP = down ? toP : fromP
      const upperX = pointX.get(ends.upperKey)!
      const lowerX = pointX.get(ends.lowerKey)!
      const upperBY = upperP.y + upperP.height - 1
      const lowerTY = lowerP.y
      const lv = levelOf(down ? rel.from : rel.to)
      const rowY = levelY[lv]! + levelMaxH[lv]! + 1 + rowOf.get(ends.upperKey)!
      linkV(upperX, upperBY + 1, rowY, true, false, dashed)
      linkH(Math.min(upperX, lowerX), Math.max(upperX, lowerX), rowY, dashed)
      linkV(lowerX, rowY, lowerTY - 1, false, true, dashed)
      const upperMarker = down ? ends.fromMarker : ends.toMarker
      const lowerMarker = down ? ends.toMarker : ends.fromMarker
      if (upperMarker) markers.push({ x: upperX, y: upperBY + 1, ch: upperMarker })
      if (lowerMarker) markers.push({ x: lowerX, y: lowerTY - 1, ch: lowerMarker })
      card(upperX, upperBY + 1, down ? rel.fromCardinality : rel.toCardinality, 1)
      card(lowerX, lowerTY - 1, down ? rel.toCardinality : rel.fromCardinality, -1)
    } else if (fromBY < toTY) {
      // Target is below source — routing with collision avoidance
      // Find a clear vertical column for the ENTIRE path from source to target
      const routeX = findClearColumn(fromCX, fromBY + 1, toTY - 1, excludeIds)
      const needsDetour = routeX !== fromCX

      // Expand canvas if needed to accommodate routing column
      if (routeX >= totalW) {
        increaseSize(canvas, routeX + 2, totalH)
      }

      if (needsDetour) {
        // COLLISION CASE: Route around intermediate boxes
        // Path: source center → horizontal to routeX → vertical to entry → horizontal to target center

        const exitY = fromBY + 1
        const entryY = toTY - 1

        // 1. Horizontal from source center to route column
        const lx1 = Math.min(fromCX, routeX)
        const rx1 = Math.max(fromCX, routeX)
        for (let x = lx1; x <= rx1; x++) {
          setC(x, exitY, lineH, 'line')
        }
        if (!useAscii && exitY < (canvas[0]?.length ?? 0)) {
          if (fromCX < routeX) {
            setC(fromCX, exitY, '└', 'corner')
            setC(routeX, exitY, '┐', 'corner')
          } else {
            setC(fromCX, exitY, '┘', 'corner')
            setC(routeX, exitY, '┌', 'corner')
          }
        }

        // 2. Vertical at routeX from exit to entry
        for (let y = exitY + 1; y <= entryY; y++) {
          setC(routeX, y, lineV, 'line')
        }

        // 3. Horizontal from routeX to target center at entry
        if (routeX !== toCX) {
          const lx2 = Math.min(routeX, toCX)
          const rx2 = Math.max(routeX, toCX)
          for (let x = lx2; x <= rx2; x++) {
            setC(x, entryY, lineH, 'line')
          }
          if (!useAscii && entryY < (canvas[0]?.length ?? 0)) {
            if (routeX < toCX) {
              setC(routeX, entryY, '└', 'corner')
              setC(toCX, entryY, '┐', 'corner')
            } else {
              setC(routeX, entryY, '┘', 'corner')
              setC(toCX, entryY, '┌', 'corner')
            }
          }
        }

        // Markers for detour case
        if (ends.toMarker) markers.push({ x: toCX, y: entryY, ch: ends.toMarker })
        if (ends.fromMarker) markers.push({ x: fromCX, y: fromBY + 1, ch: ends.fromMarker })
        card(toCX, entryY, rel.toCardinality, -1)
        card(fromCX, fromBY + 1, rel.fromCardinality, 1)
      } else {
        // NO COLLISION CASE: Use original midpoint-based routing
        // Path: source center → vertical to midY → horizontal at midY → vertical to target

        const midY = fromBY + Math.floor((toTY - fromBY) / 2)

        // 1. Vertical from source bottom to midY
        for (let y = fromBY + 1; y <= midY; y++) {
          setC(fromCX, y, lineV, 'line')
        }

        // 2. Horizontal from fromCX to toCX at midY (if needed)
        if (fromCX !== toCX && midY < (canvas[0]?.length ?? 0)) {
          const lx = Math.min(fromCX, toCX)
          const rx = Math.max(fromCX, toCX)
          for (let x = lx; x <= rx; x++) {
            setC(x, midY, lineH, 'line')
          }
          if (!useAscii) {
            setC(fromCX, midY, fromCX < toCX ? '└' : '┘', 'corner')
            setC(toCX, midY, fromCX < toCX ? '┐' : '┌', 'corner')
          }
        }

        // 3. Vertical from midY to target top
        for (let y = midY + 1; y < toTY; y++) {
          setC(toCX, y, lineV, 'line')
        }

        // Markers for no-collision case
        if (ends.toMarker) markers.push({ x: toCX, y: toTY - 1, ch: ends.toMarker })
        if (ends.fromMarker) markers.push({ x: fromCX, y: fromBY + 1, ch: ends.fromMarker })
        card(toCX, toTY - 1, rel.toCardinality, -1)
        card(fromCX, fromBY + 1, rel.fromCardinality, 1)
      }
    } else if (toP.y + toP.height - 1 < fromP.y) {
      // Target is ABOVE source — draw upward from source top to target bottom
      const fromTY = fromP.y
      const toBY = toP.y + toP.height - 1
      const midY = toBY + Math.floor((fromTY - toBY) / 2)

      for (let y = fromTY - 1; y >= midY; y--) {
        setC(fromCX, y, lineV, 'line')
      }

      if (fromCX !== toCX) {
        const lx = Math.min(fromCX, toCX)
        const rx = Math.max(fromCX, toCX)
        for (let x = lx; x <= rx; x++) {
          setC(x, midY, lineH, 'line')
        }
        if (!useAscii && midY >= 0 && midY < totalH) {
          setC(fromCX, midY, fromCX < toCX ? '┌' : '┐', 'corner')
          setC(toCX, midY, fromCX < toCX ? '┘' : '└', 'corner')
        }
      }

      for (let y = midY - 1; y > toBY; y--) {
        setC(toCX, y, lineV, 'line')
      }

      // Draw markers - arrows point in the direction of the vertical segment (upward)
      if (ends.fromMarker) markers.push({ x: fromCX, y: fromTY - 1, ch: ends.fromMarker })
      if (ends.toMarker) markers.push({ x: toCX, y: toBY + 1, ch: ends.toMarker })
      card(fromCX, fromTY - 1, rel.fromCardinality, -1)
      card(toCX, toBY + 1, rel.toCardinality, 1)
    } else {
      // Same level — draw horizontal line with a detour below both boxes
      const detourY = Math.max(fromBY, toP.y + toP.height - 1) + 2
      increaseSize(canvas, totalW, detourY + 1)
      increaseRoleCanvasSize(rc, totalW, detourY + 1)

      // Vertical down from source
      for (let y = fromBY + 1; y <= detourY; y++) {
        setC(fromCX, y, lineV, 'line')
      }
      // Horizontal
      const lx = Math.min(fromCX, toCX)
      const rx = Math.max(fromCX, toCX)
      for (let x = lx; x <= rx; x++) {
        setC(x, detourY, lineH, 'line')
      }
      // Vertical up to target
      for (let y = detourY - 1; y >= toP.y + toP.height; y--) {
        setC(toCX, y, lineV, 'line')
      }

      // Draw markers - same-level routing uses vertical segments at both ends
      if (ends.fromMarker) markers.push({ x: fromCX, y: fromBY + 1, ch: ends.fromMarker })
      if (ends.toMarker) markers.push({ x: toCX, y: toP.y + toP.height, ch: ends.toMarker })
      card(fromCX, fromBY + 1, rel.fromCardinality, 1)
      card(toCX, toP.y + toP.height, rel.toCardinality, 1)
    }

    // Draw relationship label at midpoint if present (supports multi-line)
    // Add padding around the label for readability. Labels are drawn last, over the lines and markers.
    const label = rel.label
    if (label) labels.push(() => {
      const lines = splitLines(label)
      const maxLabelWidth = Math.max(...lines.map(l => l.length)) + 2 // +2 for padding

      // Calculate ideal label position based on routing direction
      let baseMidY: number
      let idealMidX: number

      if (fromBY < toTY) {
        // Target below source: place in gap between source bottom and target top
        baseMidY = Math.floor((fromBY + 1 + toTY - 1) / 2)
        idealMidX = Math.floor((fromCX + toCX) / 2)
      } else if (toP.y + toP.height - 1 < fromP.y) {
        // Target above source: place in gap between target bottom and source top
        const toBY = toP.y + toP.height - 1
        baseMidY = Math.floor((toBY + 1 + fromP.y - 1) / 2)
        idealMidX = Math.floor((fromCX + toCX) / 2)
      } else {
        // Same level: place label at midpoint of the detour line
        baseMidY = Math.max(fromBY, toP.y + toP.height - 1) + 2
        idealMidX = Math.floor((fromCX + toCX) / 2)
      }

      // Find a clear vertical position for the label (not inside any box)
      let labelY = baseMidY
      const halfHeight = Math.floor(lines.length / 2)

      // Check if any label line would be inside a box
      let labelInBox = false
      for (let i = 0; i < lines.length; i++) {
        const y = labelY - halfHeight + i
        const idealLabelStart = idealMidX - Math.floor(maxLabelWidth / 2)
        const labelStart = Math.max(0, idealLabelStart)
        // Check if this line overlaps any box
        for (let x = labelStart; x < labelStart + maxLabelWidth; x++) {
          if (isInsideBox(x, y, excludeIds)) {
            labelInBox = true
            break
          }
        }
        if (labelInBox) break
      }

      // If label is inside a box, find the gap between boxes
      if (labelInBox) {
        // Find the gap between source and target boxes
        const gapTop = fromBY + 1
        const gapBottom = toTY - 1

        // Place label in the middle of the gap, outside any intermediate box
        for (let y = gapTop; y <= gapBottom; y++) {
          let clearRow = true
          const idealLabelStart = idealMidX - Math.floor(maxLabelWidth / 2)
          const labelStart = Math.max(0, idealLabelStart)
          for (let x = labelStart; x < labelStart + maxLabelWidth; x++) {
            if (isInsideBox(x, y, excludeIds)) {
              clearRow = false
              break
            }
          }
          if (clearRow) {
            labelY = y
            break
          }
        }
      }

      // Center lines vertically around labelY
      const startY = labelY - halfHeight

      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const paddedLine = ` ${lines[lineIdx]!} `  // Add space padding on both sides
        // Calculate label start, but ensure it doesn't go negative
        const idealLabelStart = idealMidX - Math.floor(paddedLine.length / 2)
        const labelStart = Math.max(0, idealLabelStart)
        const y = startY + lineIdx
        // Ensure canvas is wide enough for the label
        const labelEnd = labelStart + paddedLine.length
        if (labelEnd > 0 && y >= 0) {
          increaseSize(canvas, Math.max(labelEnd, 1), Math.max(y + 1, 1))
          increaseRoleCanvasSize(rc, Math.max(labelEnd, 1), Math.max(y + 1, 1))
        }
        // Clear the area first (overwrite line characters) then draw the padded label
        for (let i = 0; i < paddedLine.length; i++) {
          const lx = labelStart + i
          if (lx >= 0 && y >= 0) {
            setC(lx, y, paddedLine[i]!, 'text')
            textCells.add(`${lx},${y}`)
          }
        }
      }
    })
  }

  for (const cell of links.values()) {
    const ch = linkChar(cell.bits, cell.solid)
    setC(cell.x, cell.y, ch, ch === H || ch === V || ch === dashH || ch === dashV ? 'line' : 'corner')
  }
  for (const m of markers) setC(m.x, m.y, m.ch, 'arrow')
  for (const draw of labels) draw()

  // --- Multiplicities ---
  // Each is written right of its end's marker, a space away, or else left of it, on
  // the marker's row or, if that is taken, on a row further from the box. The cells
  // and one on each side must be empty, so it never runs into a line or a label.
  const isFree = (x: number, y: number): boolean => {
    if (x < 0 || y < 0) return false
    if (isInsideBox(x, y) || textCells.has(`${x},${y}`)) return false
    return (canvas[x]?.[y] ?? ' ') === ' '
  }
  const fits = (x0: number, y: number, len: number): boolean => {
    for (let x = x0 - 1; x <= x0 + len; x++) {
      if (!isFree(x, y)) return false
    }
    return true
  }
  for (const { x, y, text, away } of cards.values()) {
    let at: { x: number; y: number } | null = null
    for (let k = 0; k < 3 && !at; k++) {
      const row = y + away * k
      for (const x0 of [x + 2, x - 1 - text.length]) {
        if (fits(x0, row, text.length)) {
          at = { x: x0, y: row }
          break
        }
      }
    }
    // Nowhere free: right of the marker all the same, so the multiplicity is not lost
    at ??= { x: x + 2, y }
    increaseSize(canvas, at.x + text.length + 1, at.y + 1)
    increaseRoleCanvasSize(rc, at.x + text.length + 1, at.y + 1)
    for (let i = 0; i < text.length; i++) {
      setC(at.x + i, at.y, text[i]!, 'text')
      textCells.add(`${at.x + i},${at.y}`)
    }
  }

  const art = canvasToString(canvas, { roleCanvas: rc, colorMode, theme })
  // Namespaces are listed under the drawing, one line each, as frames would need the classes
  // laid out by namespace (pictures frame them). A namespace without classes is left out
  const labelOf = new Map(diagram.classes.map(c => [c.id, c.label]))
  const namespaces = diagram.namespaces
    .filter(ns => ns.classIds.length > 0)
    .map(ns => `namespace ${ns.name}: ${ns.classIds.map(id => labelOf.get(id) ?? id).join(', ')}`)
  return namespaces.length > 0 ? `${art.replace(/\s+$/, '')}\n\n${namespaces.join('\n')}` : art
}
