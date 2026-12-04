import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { TreemapNode } from '../treemap/types.ts'
import { parseTreemapDiagram, nodeValue } from '../treemap/parser.ts'
import { formatValue } from '../treemap/layout.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Treemap
//
// Nested boxes cannot be drawn in text without cutting small items' names,
// so the nesting is a tree, and each item's size is its value, a bar of its
// share of the whole, and that share in percent:
//
//   Products           180  ████████████████████ 100%
//   ├─ Electronics     100  ███████████░░░░░░░░░  56%
//   │  ├─ Phones        50  ██████░░░░░░░░░░░░░░  28%
//   │  └─ Computers     50  ██████░░░░░░░░░░░░░░  28%
//   └─ Clothing         80  █████████░░░░░░░░░░░  44%
//
// Each level is in descending order of value, as in the picture. Items with
// nothing in them (a leaf of 0, a section without leaves) are left out, as in
// the picture. Names are never cut, so a caller that stands two-cell letters
// in for wide ones keeps each pair whole: long names take columns from the
// bar instead, and where even the shortest bar does not fit, it is left out.
// ============================================================================

/** Columns the bar takes, at most: with names of about 30 columns, a line fits 80 columns. */
const BAR_WIDTH = 20
/** Columns the bar takes, at least, when it is drawn. */
const MIN_BAR_WIDTH = 10
/** The terminal width the bar shrinks to fit. */
const MAX_LINE_WIDTH = 80

/** The nodes with something in them, in descending order of value (the sort is stable, so ties keep their order). */
function shown(nodes: TreemapNode[]): TreemapNode[] {
  return nodes.filter(node => nodeValue(node) > 0).sort((a, b) => nodeValue(b) - nodeValue(a))
}

/** A share of the whole in whole percent; a share that rounds to 0 is "<1%", so it is not mistaken for nothing. */
function percent(share: number): string {
  const rounded = Math.round(share * 100)
  return rounded === 0 ? '<1%' : `${rounded}%`
}

export function renderTreemapAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  // The nesting depends on the indentation, so the lines are passed untrimmed
  const lines = text.split('\n').filter(l => l.trim().length > 0 && !l.trim().startsWith('%%'))
  const chart = parseTreemapDiagram(lines)

  const branch = config.useAscii ? '+-' : '├─'
  const lastBranch = config.useAscii ? '`-' : '└─'
  // A child's prefix is as wide as the connector and its space ("├─ "), so
  // children line up whether their parent is the last child or not
  const pipe = config.useAscii ? '|  ' : '│  '
  const space = '   '
  const filled = config.useAscii ? '#' : '█'
  const empty = config.useAscii ? '.' : '░'

  // Each row's tree part (prefix and name) and value, in the order drawn
  const rows: Array<{ tree: string; value: number }> = []
  const walk = (node: TreemapNode, prefix: string, connector: string, childPrefix: string): void => {
    rows.push({ tree: `${prefix}${connector}${node.name}`, value: nodeValue(node) })
    const children = shown(node.children ?? [])
    children.forEach((child, i) => {
      const isLast = i === children.length - 1
      walk(child, childPrefix, `${isLast ? lastBranch : branch} `, `${childPrefix}${isLast ? space : pipe}`)
    })
  }
  // The outermost nodes stand at the left edge, each the root of its own tree
  const roots = shown(chart.roots)
  for (const root of roots) walk(root, '', '', '')

  const out: string[] = []
  if (chart.title) out.push(chart.title)
  if (rows.length === 0) return out.join('\n')
  if (chart.title) out.push('')

  const total = roots.reduce((sum, root) => sum + nodeValue(root), 0)
  const treeWidth = Math.max(...rows.map(row => row.tree.length))
  const valueWidth = Math.max(...rows.map(row => formatValue(row.value).length))
  // "100%" is the widest share
  const percentWidth = 4
  // Long names take columns from the bar, so the line still fits the terminal where it can.
  // Where even the shortest bar does not fit, the bar is left out, as names are never cut.
  const fixedWidth = treeWidth + 2 + valueWidth + 2 + 1 + percentWidth
  const roomForBar = MAX_LINE_WIDTH - fixedWidth
  const barWidth = roomForBar < MIN_BAR_WIDTH ? 0 : Math.min(BAR_WIDTH, roomForBar)

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  for (const row of rows) {
    const share = row.value / total
    const value = formatValue(row.value).padStart(valueWidth)
    const shareText = percent(share).padStart(percentWidth)
    if (barWidth === 0) {
      out.push(`${row.tree.padEnd(treeWidth)}  ${value}  ${shareText}`)
      continue
    }
    // An item with anything in it gets at least one cell, so it is not mistaken for nothing
    const cells = Math.max(1, Math.round(share * barWidth))
    const done = filled.repeat(cells)
    const bar = (colorMode === 'none' ? done : colorizeText(done, accent, colorMode)) + empty.repeat(barWidth - cells)
    out.push(`${row.tree.padEnd(treeWidth)}  ${value}  ${bar} ${shareText}`)
  }
  return out.join('\n')
}
