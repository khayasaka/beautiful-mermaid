import { FONT_SIZES } from '../styles.ts'
import { measureTextWidth, LINE_HEIGHT_RATIO } from '../text-metrics.ts'
import { wrapText } from '../kanban/layout.ts'
import type { RenderOptions } from '../types.ts'
import type { IshikawaDiagram, IshikawaNode } from './types.ts'

// ============================================================================
// Ishikawa layout
//
// Mermaid 12.4.1's fishbone (ishikawaRenderer.ts): the head with the effect on
// the right, the spine running left from it, and the main causes off the spine
// in pairs, the first of a pair above and the second below, each a bone at 82°
// ending in its boxed name. Under a main cause, the causes go in turns: a
// horizontal bone off its parent's slanted one, then a slanted bone off its
// parent's horizontal one, and so on. Their rows are spread evenly along the
// main bone, in Mermaid's order (horizontal bones before their children, slanted
// ones after), which keeps each slanted bone inside its parent's wedge. Every
// bone points to what it comes off. The lengths are Mermaid's.
//
// Differences from Mermaid, so that no text runs over another or over a bone:
// - Names are wrapped to a width (with Japanese line breaking rules) rather
//   than at 15 letters between words, so a name without spaces is wrapped too,
//   and their lines are balanced.
// - A main cause's box has its edge at its bone's end, rather than its text
//   11px past the end, so a name of several lines does not cover the bone.
// - Each pair goes left of everything drawn for the pair before it, boxes
//   included, rather than left of its texts only.
// - A bone's rows are at least a name's height apart, and a cause's names
//   stand level with its bone's end, left of it.
// - A main cause without causes under it has a bone of 30 at least.
// ============================================================================

export const ISHIKAWA = {
  fontSize: FONT_SIZES.nodeLabel,
  headWeight: 600,
  causeWeight: 500,
  subWeight: 400,
  /** Mermaid's SPINE_BASE_LENGTH: a side's bone length to share out, halved */
  spineBase: 250,
  /** Mermaid's ANGLE: the main bones' slant from the spine */
  angle: (82 * Math.PI) / 180,
  /** Mermaid's BONE_STUB, BONE_BASE and BONE_PER_CHILD: a horizontal bone's length */
  boneStub: 30,
  boneBase: 60,
  bonePerChild: 5,
  /** The shortest bone of a main cause without causes under it */
  minBone: 30,
  /** Mermaid's gap between the head and the first pair */
  headGap: 20,
  /** Between a pair and the next one */
  pairGap: 12,
  /** Widths names are wrapped to; Mermaid wraps the head's at about 110px */
  headWrap: 110,
  labelWrap: 160,
  /** Mermaid's padding of a main cause's box, across and down */
  boxPadX: 20,
  boxPadY: 3,
  /** Between a name and the end of its bone */
  labelGap: 4,
  /** Between rows along a main bone, beyond the tallest name */
  rowGap: 8,
  /** An arrowhead's length and half its width, on a main bone and on the others */
  mainArrow: { length: 10, halfWidth: 4 },
  subArrow: { length: 7, halfWidth: 2.5 },
} as const

const COS_A = Math.cos(ISHIKAWA.angle)
const SIN_A = Math.sin(ISHIKAWA.angle)

export interface PositionedIshikawaText {
  lines: string[]
  /** Where the lines are anchored across, and the middle of the first line */
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  lineHeight: number
}

export interface PositionedIshikawaLine {
  x1: number
  y1: number
  x2: number
  y2: number
  /** 2 for the spine and the main bones, 1 for the others */
  width: number
}

export interface PositionedIshikawaArrow {
  /** Three corners, the tip first */
  points: Array<{ x: number; y: number }>
}

/** A main cause with everything under it */
export interface PositionedIshikawaCause {
  bones: PositionedIshikawaLine[]
  arrows: PositionedIshikawaArrow[]
  box: { x: number; y: number; width: number; height: number }
  label: PositionedIshikawaText
  subLabels: PositionedIshikawaText[]
}

export interface PositionedIshikawa {
  width: number
  height: number
  /** The head: its flat side at x, centered on y, and Mermaid's width and height for its curve */
  head: { x: number; y: number; width: number; height: number; label: PositionedIshikawaText }
  /** Absent when there is no cause */
  spine?: PositionedIshikawaLine
  causes: PositionedIshikawaCause[]
}

/**
 * The lines of a name: `<br>` breaks a line, and each is wrapped to the width.
 * The lines are then balanced: the narrowest width that gives as few lines is
 * used, so that a last line of one or two letters does not hang under a long one.
 * Every width measures the same words and letters, so mermaid-tint's measuring
 * of the first layout's texts still covers them.
 */
function nameLines(text: string, width: number, weight: number): string[] {
  const source = text.replace(/<br\s*\/?>/gi, '\n')
  const wrap = (w: number) => wrapText(source, w, ISHIKAWA.fontSize, weight)
  const lines = wrap(width)
  if (lines.length <= source.split('\n').length) return lines
  let low = width / lines.length
  let high = width
  // A pixel is close enough; the search stops after about ten steps
  while (high - low > 1) {
    const mid = (low + high) / 2
    if (wrap(mid).length <= lines.length) high = mid
    else low = mid
  }
  return wrap(high)
}

function textWidth(lines: string[], weight: number): number {
  return Math.max(0, ...lines.map(line => measureTextWidth(line, ISHIKAWA.fontSize, weight)))
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** An arrowhead with its tip at (x, y), pointing along (dx, dy) */
function arrow(x: number, y: number, dx: number, dy: number, size: { length: number; halfWidth: number }): PositionedIshikawaArrow {
  const length = Math.hypot(dx, dy) || 1
  const ux = dx / length
  const uy = dy / length
  const bx = x - ux * size.length
  const by = y - uy * size.length
  return {
    points: [
      { x, y },
      { x: bx - uy * size.halfWidth, y: by + ux * size.halfWidth },
      { x: bx + uy * size.halfWidth, y: by - ux * size.halfWidth },
    ],
  }
}

/** A cause under a main cause, flattened as Mermaid's flattenTree does */
interface Entry {
  node: IshikawaNode
  lines: string[]
  depth: number
  parentIndex: number
}

/** Mermaid's flattenTree: the entries, and their order along the main bone from the spine out */
function flatten(children: IshikawaNode[], direction: 1 | -1): { entries: Entry[]; order: number[] } {
  const entries: Entry[] = []
  const order: number[] = []
  const walk = (nodes: IshikawaNode[], parentIndex: number, depth: number) => {
    const ordered = direction === -1 ? [...nodes].reverse() : nodes
    for (const node of ordered) {
      const index = entries.length
      entries.push({ node, lines: nameLines(node.text, ISHIKAWA.labelWrap, ISHIKAWA.subWeight), depth, parentIndex })
      if (depth % 2 === 0) {
        // A horizontal bone comes before its children, nearer the spine
        order.push(index)
        walk(node.children, index, depth + 1)
      } else {
        // A slanted bone comes after its children, so they stay inside its wedge
        walk(node.children, index, depth + 1)
        order.push(index)
      }
    }
  }
  walk(children, -1, 2)
  return { entries, order }
}

function countUnder(node: IshikawaNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countUnder(child), 0)
}

/** The length of a side's main bones (Mermaid's), long enough for each cause's rows */
function sideLength(causes: IshikawaNode[], share: number, direction: 1 | -1): number {
  const minRow = ISHIKAWA.fontSize * 2
  let length = share
  for (const cause of causes) {
    const { entries } = flatten(cause.children, direction)
    if (entries.length === 0) continue
    const lineHeight = ISHIKAWA.fontSize * LINE_HEIGHT_RATIO
    const tallest = Math.max(...entries.map(e => e.lines.length * lineHeight))
    const row = Math.max(minRow, tallest + ISHIKAWA.rowGap)
    length = Math.max(length, ((entries.length + 1) * row) / SIN_A)
  }
  return length
}

/** A main cause's bone and everything under it, its bone starting at (startX, startY) */
function layoutCause(cause: IshikawaNode, startX: number, startY: number, direction: 1 | -1, length: number): PositionedIshikawaCause {
  const I = ISHIKAWA
  const lineHeight = I.fontSize * LINE_HEIGHT_RATIO
  const children = cause.children
  const lineLength = children.length > 0 ? length : Math.max(I.minBone, length * 0.2)
  const dx = -COS_A * lineLength
  const dy = SIN_A * lineLength * direction
  const endX = startX + dx
  const endY = startY + dy

  const bones: PositionedIshikawaLine[] = [{ x1: startX, y1: startY, x2: endX, y2: endY, width: 2 }]
  const arrows: PositionedIshikawaArrow[] = [arrow(startX, startY, -dx, -dy, I.mainArrow)]

  // The name's box, its edge at the bone's end
  const lines = nameLines(cause.text, I.labelWrap, I.causeWeight)
  const width = textWidth(lines, I.causeWeight) + 2 * I.boxPadX
  const height = lines.length * lineHeight + 2 * I.boxPadY
  const boxY = direction === 1 ? endY : endY - height
  const box = { x: endX - width / 2, y: boxY, width, height }
  const label: PositionedIshikawaText = { lines, x: endX, y: boxY + I.boxPadY + lineHeight / 2, anchor: 'middle', lineHeight }

  // The rows, spread evenly along the main bone from the spine out
  const { entries, order } = flatten(children, direction)
  const ys = new Array<number>(entries.length)
  order.forEach((entryIndex, slot) => {
    ys[entryIndex] = startY + dy * ((slot + 1) / (entries.length + 1))
  })

  // The bones that have causes under them, by entry index (-1: the main bone)
  const parents = new Map<number, { x0: number; y0: number; x1: number; y1: number; childCount: number; drawn: number }>()
  parents.set(-1, { x0: startX, y0: startY, x1: endX, y1: endY, childCount: children.length, drawn: 0 })

  const subLabels: PositionedIshikawaText[] = []
  entries.forEach((entry, i) => {
    const y = ys[i]!
    const parent = parents.get(entry.parentIndex)!
    const childCount = entry.node.children.length
    let x0: number
    let y0: number
    let x1: number
    if (entry.depth % 2 === 0) {
      // A horizontal bone: off its parent's slanted bone at its row, running left
      const parentDy = parent.y1 - parent.y0
      x0 = lerp(parent.x0, parent.x1, parentDy ? (y - parent.y0) / parentDy : 0.5)
      y0 = y
      x1 = x0 - (childCount > 0 ? I.boneBase + childCount * I.bonePerChild : I.boneStub)
      bones.push({ x1: x0, y1: y, x2: x1, y2: y, width: 1 })
      arrows.push(arrow(x0, y, 1, 0, I.subArrow))
    } else {
      // A slanted bone: off a point spread along its parent's horizontal bone, slanting to its row
      const k = parent.drawn++
      x0 = lerp(parent.x0, parent.x1, (parent.childCount - k) / (parent.childCount + 1))
      y0 = parent.y0
      x1 = x0 - COS_A * ((y - y0) / (SIN_A * direction))
      bones.push({ x1: x0, y1: y0, x2: x1, y2: y, width: 1 })
      arrows.push(arrow(x0, y0, x0 - x1, y0 - y, I.subArrow))
    }
    subLabels.push({
      lines: entry.lines,
      x: x1 - I.labelGap,
      y: y - ((entry.lines.length - 1) * lineHeight) / 2,
      anchor: 'end',
      lineHeight,
    })
    if (childCount > 0) parents.set(i, { x0, y0, x1, y1: y, childCount, drawn: 0 })
  })

  return { bones, arrows, box, label, subLabels }
}

/** The horizontal and vertical extents of a text */
function textBounds(t: PositionedIshikawaText, weight: number) {
  const width = textWidth(t.lines, weight)
  const left = t.anchor === 'end' ? t.x - width : t.anchor === 'middle' ? t.x - width / 2 : t.x
  return { left, right: left + width, top: t.y - t.lineHeight / 2, bottom: t.y + (t.lines.length - 0.5) * t.lineHeight }
}

function causeBounds(c: PositionedIshikawaCause) {
  const xs: number[] = [c.box.x, c.box.x + c.box.width]
  const ys: number[] = [c.box.y, c.box.y + c.box.height]
  for (const b of c.bones) xs.push(b.x1, b.x2), ys.push(b.y1, b.y2)
  for (const a of c.arrows) for (const p of a.points) xs.push(p.x), ys.push(p.y)
  for (const t of c.subLabels) {
    const b = textBounds(t, ISHIKAWA.subWeight)
    xs.push(b.left, b.right)
    ys.push(b.top, b.bottom)
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

function shiftText(t: PositionedIshikawaText, dx: number, dy: number): void {
  t.x += dx
  t.y += dy
}

function shiftCause(c: PositionedIshikawaCause, dx: number, dy: number): void {
  c.box.x += dx
  c.box.y += dy
  for (const b of c.bones) b.x1 += dx, b.x2 += dx, b.y1 += dy, b.y2 += dy
  for (const a of c.arrows) for (const p of a.points) p.x += dx, p.y += dy
  shiftText(c.label, dx, dy)
  for (const t of c.subLabels) shiftText(t, dx, dy)
}

export function layoutIshikawaDiagram(diagram: IshikawaDiagram, options: RenderOptions = {}): PositionedIshikawa {
  const I = ISHIKAWA
  const padding = options.padding ?? 40
  const lineHeight = I.fontSize * LINE_HEIGHT_RATIO
  const root = diagram.root

  // The head at x = 0 on the spine at y = 0, with Mermaid's width and height for its curve
  const headLines = nameLines(root.text, I.headWrap, I.headWeight)
  const headTextWidth = textWidth(headLines, I.headWeight)
  const headTextHeight = headLines.length * lineHeight
  const headWidth = Math.max(60, headTextWidth + 6)
  const headHeight = Math.max(40, headTextHeight * 2 + 40)
  const head = {
    x: 0,
    y: 0,
    width: headWidth,
    height: headHeight,
    label: {
      lines: headLines,
      x: headWidth / 2 + 3,
      y: -headTextHeight / 2 + lineHeight / 2,
      anchor: 'middle' as const,
      lineHeight,
    },
  }

  // Mermaid shares out the main bones' length between the sides by the causes under them
  const causes = root.children
  const upper = causes.filter((_, i) => i % 2 === 0)
  const lower = causes.filter((_, i) => i % 2 === 1)
  const upperCount = upper.reduce((sum, c) => sum + countUnder(c), 0)
  const lowerCount = lower.reduce((sum, c) => sum + countUnder(c), 0)
  let upperShare: number = I.spineBase
  let lowerShare: number = I.spineBase
  if (upperCount + lowerCount > 0) {
    const pool = I.spineBase * 2
    const least = I.spineBase * 0.3
    upperShare = Math.max(least, pool * (upperCount / (upperCount + lowerCount)))
    lowerShare = Math.max(least, pool * (lowerCount / (upperCount + lowerCount)))
  }
  const upperLength = sideLength(upper, upperShare, -1)
  const lowerLength = sideLength(lower, lowerShare, 1)

  // The pairs go left, each past everything drawn for the one before
  const positioned: PositionedIshikawaCause[] = []
  let boundary = -I.headGap
  let spineLeft = 0
  for (let p = 0; p * 2 < causes.length; p++) {
    const pair: PositionedIshikawaCause[] = []
    const above = causes[p * 2]!
    pair.push(layoutCause(above, 0, 0, -1, upperLength))
    const below = causes[p * 2 + 1]
    if (below) pair.push(layoutCause(below, 0, 0, 1, lowerLength))
    const bounds = pair.map(causeBounds)
    const right = Math.max(0, ...bounds.map(b => b.right))
    const shift = boundary - right
    for (const c of pair) shiftCause(c, shift, 0)
    const left = Math.min(...bounds.map(b => b.left)) + shift
    boundary = left - I.pairGap
    spineLeft = left
    positioned.push(...pair)
  }
  const spine = causes.length > 0 ? { x1: spineLeft, y1: 0, x2: 0, y2: 0, width: 2 } : undefined

  // The extent of everything: the head's curve reaches 1.2 times its width
  const all = positioned.map(causeBounds)
  const headText = textBounds(head.label, I.headWeight)
  const left = Math.min(0, spineLeft, ...all.map(b => b.left))
  const right = Math.max(headWidth * 1.2, headText.right, ...all.map(b => b.right))
  const top = Math.min(-headHeight / 2, ...all.map(b => b.top))
  const bottom = Math.max(headHeight / 2, ...all.map(b => b.bottom))

  const dx = padding - left
  const dy = padding - top
  head.x += dx
  head.y += dy
  shiftText(head.label, dx, dy)
  for (const c of positioned) shiftCause(c, dx, dy)
  if (spine) {
    spine.x1 += dx
    spine.x2 += dx
    spine.y1 += dy
    spine.y2 += dy
  }
  return { width: right - left + 2 * padding, height: bottom - top + 2 * padding, head, spine, causes: positioned }
}
