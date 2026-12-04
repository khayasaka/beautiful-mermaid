import type { TreemapChart, TreemapNode } from './types.ts'
import type { PositionedTreemap, PositionedTreemapNode, PositionedTreemapText, TreemapNodeStyle } from './renderer.ts'
import type { RenderOptions } from '../types.ts'
import { nodeValue } from './parser.ts'
import { measureTextWidth } from '../text-metrics.ts'

// ============================================================================
// Treemap layout
//
// Follows Mermaid's renderer.ts, which uses d3's treemap: the nodes on each
// level are sorted by value, largest first, and tiled with d3's squarify
// (golden ratio) into the area their parent leaves them. A section keeps a
// header band at its top for its name and total, and a margin on its other
// sides; its children are set apart by a gap. A leaf's name and value sit in
// its middle. Coordinates are rounded to whole pixels, as d3's round(true).
//
// Unlike Mermaid, which shrinks a leaf's name from 38px until it fits, a name
// starts at the size of the other diagrams' labels and shrinks only to 10px;
// one still too wide is shortened with an ellipsis, and the value, then the
// name, is left out where the leaf is too small for it. The nodes on the
// first level with more than one node are each a color group, holding all
// below them, so each one can take its own color, as Mermaid colors each
// section; a section above that level, which holds everything, takes none.
// ============================================================================

export const TREEMAP = {
  padding: 16,
  /** The area the nodes are tiled into. */
  width: 720,
  height: 440,
  titleSize: 18,
  titleWeight: 600,
  titlePad: 10,
  /** A section's header band, and its margins on the other sides. */
  headerHeight: 24,
  sectionPad: 6,
  /** The gap between the children of one section. */
  gap: 6,
  headerSize: 12,
  /** The smallest size a name is shrunk to before it is shortened. */
  minTextSize: 10,
  /** The smallest size of a value under a shrunk name. */
  minValueSize: 9,
  headerWeight: 600,
  headerValueSize: 11,
  headerValueWeight: 400,
  /** Space between a header's text and the section's sides. */
  headerInset: 6,
  labelSize: 13,
  labelWeight: 500,
  valueSize: 11,
  valueWeight: 400,
  /** Space kept between a leaf's text and its sides. */
  leafInset: 4,
  /** Space between a leaf's name and its value. */
  labelGap: 2,
} as const

const PHI = (1 + Math.sqrt(5)) / 2

interface Rect { x0: number; y0: number; x1: number; y1: number }

/** A node with its total, its children sorted largest first, as d3's hierarchy().sum().sort(). */
interface Sized {
  node: TreemapNode
  value: number
  children?: Sized[]
}

function size(node: TreemapNode): Sized {
  if (!node.children) return { node, value: node.value ?? 0 }
  const children = node.children.map(size).sort((a, b) => b.value - a.value)
  return { node, value: nodeValue(node), children }
}

/**
 * Tiles the items into the rectangle as d3's treemapSquarify does: rows of
 * items are laid along the rectangle's shorter side, each row taking items
 * while its worst aspect ratio does not get worse.
 */
function squarify(items: Sized[], total: number, area: Rect): Rect[] {
  const out: Rect[] = []
  let { x0, y0, x1, y1 } = area
  let value = total
  let i0 = 0
  let i1 = 0
  const n = items.length

  while (i0 < n) {
    const dx = x1 - x0
    const dy = y1 - y0

    // The next non-empty item starts the row
    let sumValue = 0
    do sumValue = items[i1++]!.value
    while (!sumValue && i1 < n)
    let minValue = sumValue
    let maxValue = sumValue
    const alpha = Math.max(dy / dx, dx / dy) / (value * PHI)
    let beta = sumValue * sumValue * alpha
    let minRatio = Math.max(maxValue / beta, beta / minValue)

    // Keep adding items while the row's worst aspect ratio stays or improves
    for (; i1 < n; ++i1) {
      const itemValue = items[i1]!.value
      sumValue += itemValue
      if (itemValue < minValue) minValue = itemValue
      if (itemValue > maxValue) maxValue = itemValue
      beta = sumValue * sumValue * alpha
      const newRatio = Math.max(maxValue / beta, beta / minValue)
      if (newRatio > minRatio) {
        sumValue -= itemValue
        break
      }
      minRatio = newRatio
    }

    // A row across a tall rectangle is laid left to right (d3's dice), along a wide one top to bottom (slice)
    const row = items.slice(i0, i1)
    if (dx < dy) {
      const rowY1 = value ? y0 + (dy * sumValue) / value : y1
      let x = x0
      for (const item of row) {
        const w = sumValue ? ((x1 - x0) * item.value) / sumValue : 0
        out.push({ x0: x, y0, x1: x + w, y1: rowY1 })
        x += w
      }
      y0 = rowY1
    } else {
      const rowX1 = value ? x0 + (dx * sumValue) / value : x1
      let y = y0
      for (const item of row) {
        const h = sumValue ? ((y1 - y0) * item.value) / sumValue : 0
        out.push({ x0, y0: y, x1: rowX1, y1: y + h })
        y += h
      }
      x0 = rowX1
    }
    value -= sumValue
    i0 = i1
  }
  return out
}

/** Shortens a text with an ellipsis until it fits the width; '' when not even one letter fits. */
function fit(text: string, width: number, fontSize: number, fontWeight: number): string {
  if (measureTextWidth(text, fontSize, fontWeight) <= width) return text
  const letters = [...text]
  for (let n = letters.length - 1; n > 0; n--) {
    const shortened = letters.slice(0, n).join('').trimEnd() + '…'
    if (measureTextWidth(shortened, fontSize, fontWeight) <= width) return shortened
  }
  return ''
}

/**
 * A name at the largest size from `size` down to minTextSize that fits the
 * width, shortened at the smallest size where none does; undefined when not
 * even one letter fits.
 */
function fitSized(text: string, width: number, size: number, fontWeight: number): { text: string; size: number } | undefined {
  for (let s = size; s >= TREEMAP.minTextSize; s--) {
    if (measureTextWidth(text, s, fontWeight) <= width) return { text, size: s }
  }
  const shortened = fit(text, width, TREEMAP.minTextSize, fontWeight)
  return shortened ? { text: shortened, size: TREEMAP.minTextSize } : undefined
}

/** A value with thousands separators, as d3's format(',') writes it. */
export function formatValue(value: number): string {
  return value.toLocaleString('en-US', { maximumSignificantDigits: 12 })
}

/** The styles of a node's class, read from its classDef's `key:value` texts. */
function styleOf(chart: TreemapChart, node: TreemapNode): TreemapNodeStyle | undefined {
  const styles = node.className ? chart.classDefs[node.className] : undefined
  if (!styles) return undefined
  const style: TreemapNodeStyle = {}
  for (const entry of styles) {
    const at = entry.indexOf(':')
    if (at < 0) continue
    const key = entry.slice(0, at).trim()
    const value = entry.slice(at + 1).trim()
    if (key === 'fill') style.fill = value
    else if (key === 'stroke') style.stroke = value
    else if (key === 'stroke-width') style.strokeWidth = value
    else if (key === 'color') style.color = value
  }
  return Object.keys(style).length > 0 ? style : undefined
}

export function layoutTreemapDiagram(chart: TreemapChart, _options: RenderOptions = {}): PositionedTreemap {
  const T = TREEMAP
  const titleSpace = chart.title ? T.titleSize + T.titlePad * 2 : 0
  const area: Rect = {
    x0: T.padding,
    y0: T.padding + titleSpace,
    x1: T.padding + T.width,
    y1: T.padding + titleSpace + T.height,
  }
  const roots = chart.roots.map(size).sort((a, b) => b.value - a.value)
  const total = roots.reduce((sum, root) => sum + root.value, 0)
  const nodes: PositionedTreemapNode[] = []

  // Lays out one node in its tile, then its children inside it; each one's own group is its top-level ancestor's
  const place = (item: Sized, tile: Rect, depth: number, group: number): void => {
    const x0 = Math.round(tile.x0)
    const y0 = Math.round(tile.y0)
    const x1 = Math.round(tile.x1)
    const y1 = Math.round(tile.y1)
    const width = x1 - x0
    const height = y1 - y0
    // A node with no size (a value of 0, or a section with no leaves) is not drawn
    if (width <= 0 || height <= 0) return

    const isSection = item.children !== undefined
    const positioned: PositionedTreemapNode = {
      name: item.node.name, value: item.value, depth, group, isSection, x: x0, y: y0, width, height,
    }
    const style = styleOf(chart, item.node)
    if (style) positioned.style = style
    const valueText = formatValue(item.value)

    // The size of a value under or beside a name shrunk to fit, a little smaller than the name
    const valueSizeFor = (nameSize: number, usual: number): number => Math.max(T.minValueSize, Math.min(usual, nameSize - 2))

    if (isSection) {
      // The header: the name at the left, the total at the right; without the total where both do not fit
      const inner = width - T.headerInset * 2
      const headerY = y0 + T.headerHeight / 2
      const valueW = measureTextWidth(valueText, T.headerValueSize, T.headerValueWeight)
      if (T.headerHeight <= height) {
        const withValue = fitSized(item.node.name, inner - valueW - T.headerInset, T.headerSize, T.headerWeight)
        // A name shortened to make room for the total gives way to the whole name alone
        if (withValue && withValue.text === item.node.name) {
          const size = withValue.size < T.headerSize ? { size: withValue.size } : {}
          positioned.label = { text: withValue.text, x: x0 + T.headerInset, y: headerY, anchor: 'start', ...size }
          const valueSize = valueSizeFor(withValue.size, T.headerValueSize)
          positioned.valueLabel = {
            text: valueText, x: x1 - T.headerInset, y: headerY, anchor: 'end',
            ...(valueSize < T.headerValueSize ? { size: valueSize } : {}),
          }
        } else {
          const alone = fitSized(item.node.name, inner, T.headerSize, T.headerWeight)
          if (alone) {
            positioned.label = {
              text: alone.text, x: x0 + T.headerInset, y: headerY, anchor: 'start',
              ...(alone.size < T.headerSize ? { size: alone.size } : {}),
            }
          }
        }
      }
      nodes.push(positioned)

      // The children's area: below the header, inside the margins; each gets half the gap on each side
      const half = T.gap / 2
      const childArea: Rect = {
        x0: x0 + T.sectionPad - half,
        y0: y0 + T.headerHeight - half,
        x1: x1 - T.sectionPad + half,
        y1: y1 - T.sectionPad + half,
      }
      if (childArea.x1 <= childArea.x0 || childArea.y1 <= childArea.y0 || item.value <= 0) return
      const tiles = squarify(item.children!, item.value, childArea)
      // Below a section that holds everything, the first level with more than one node starts the color groups
      const groupOf = (i: number): number => (group >= 0 ? group : item.children!.length > 1 ? i : -1)
      item.children!.forEach((child, i) => {
        const t = tiles[i]!
        place(child, { x0: t.x0 + half, y0: t.y0 + half, x1: t.x1 - half, y1: t.y1 - half }, depth + 1, groupOf(i))
      })
      return
    }

    // A leaf: the name in the middle, the value below it; the name shrinks, then is shortened, to fit,
    // and the value, then the name, is left out where the leaf is too small
    const inner = width - T.leafInset * 2
    const cx = x0 + width / 2
    const cy = y0 + height / 2
    const label = height >= T.minTextSize + T.leafInset * 2 ? fitSized(item.node.name, inner, T.labelSize, T.labelWeight) : undefined
    if (label && height >= label.size + T.leafInset * 2) {
      const labelSize = label.size < T.labelSize ? { size: label.size } : {}
      const valueSize = valueSizeFor(label.size, T.valueSize)
      const bothH = label.size + T.labelGap + valueSize
      const valueFits = height >= bothH + T.leafInset * 2 && measureTextWidth(valueText, valueSize, T.valueWeight) <= inner
      if (valueFits) {
        const top = cy - bothH / 2
        positioned.label = { text: label.text, x: cx, y: top + label.size / 2, anchor: 'middle', ...labelSize }
        positioned.valueLabel = {
          text: valueText, x: cx, y: top + label.size + T.labelGap + valueSize / 2, anchor: 'middle',
          ...(valueSize < T.valueSize ? { size: valueSize } : {}),
        }
      } else {
        positioned.label = { text: label.text, x: cx, y: cy, anchor: 'middle', ...labelSize }
      }
    }
    nodes.push(positioned)
  }

  if (total > 0) {
    const half = T.gap / 2
    const tiles = squarify(roots, total, { x0: area.x0 - half, y0: area.y0 - half, x1: area.x1 + half, y1: area.y1 + half })
    roots.forEach((root, i) => {
      const t = tiles[i]!
      place(root, { x0: t.x0 + half, y0: t.y0 + half, x1: t.x1 - half, y1: t.y1 - half }, 1, roots.length > 1 ? i : -1)
    })
  }

  const width = T.padding * 2 + T.width
  // A chart with nothing to tile keeps only its title
  const height = total > 0 ? area.y1 + T.padding : T.padding * 2 + titleSpace
  const title: PositionedTreemapText | undefined = chart.title
    ? { text: chart.title, x: width / 2, y: T.padding + T.titlePad + T.titleSize / 2, anchor: 'middle' }
    : undefined
  return { width, height, ...(title ? { title } : {}), nodes }
}
