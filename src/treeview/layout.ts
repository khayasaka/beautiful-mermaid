import { FONT_SIZES } from '../styles.ts'
import { measureMultilineText, measureTextWidth } from '../text-metrics.ts'
import type { RenderOptions } from '../types.ts'
import type { TreeViewDiagram, TreeViewNode } from './types.ts'

// ============================================================================
// TreeView layout
//
// Mermaid's layout without its virtual root row (`/`): the rows go down in
// preorder, each indented by its depth, the nodes at the top at depth 0. A row's
// branch runs from its parent's stem to its indent at its middle, and a parent's
// stem from its row's bottom to its last child's middle. The descriptions stand
// in one column past the widest name, and a highlighted row is boxed out to the
// right of everything. Directories are bold and keep their trailing `/`. The
// lengths are Mermaid's (rowIndent, paddingX, paddingY, the description gap),
// the text the size of a flowchart node's.
// ============================================================================

export const TREEVIEW = {
  fontSize: FONT_SIZES.nodeLabel,
  weight: 400,
  directoryWeight: 700,
  /** Mermaid's rowIndent: from a parent's stem to its child's row */
  rowIndent: 10,
  /** Mermaid's paddingX and paddingY: around a name in its row */
  paddingX: 5,
  paddingY: 5,
  /** Between the widest name and the description column */
  descriptionGap: 16,
  /** A highlight box's inset from its row's top and bottom, how far it runs past everything, and its corner */
  highlightInset: 1,
  highlightOverhang: 8,
  highlightRadius: 3,
} as const

export interface PositionedTreeViewText {
  text: string
  /** The text's start, and its middle line */
  x: number
  y: number
}

export interface PositionedTreeViewRow {
  /** The name as drawn: a directory's with its `/` */
  label: PositionedTreeViewText
  directory: boolean
  description?: PositionedTreeViewText
  highlight?: { x: number; y: number; width: number; height: number }
}

export interface PositionedTreeViewLine {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** A node at the top with everything under it */
export interface PositionedTreeViewBranch {
  rows: PositionedTreeViewRow[]
  lines: PositionedTreeViewLine[]
}

export interface PositionedTreeView {
  width: number
  height: number
  branches: PositionedTreeViewBranch[]
}

export function layoutTreeViewDiagram(diagram: TreeViewDiagram, options: RenderOptions = {}): PositionedTreeView {
  const T = TREEVIEW
  const padding = options.padding ?? 40
  const rowHeight = measureMultilineText('M', T.fontSize, T.weight).height + 2 * T.paddingY
  let top = padding
  let right = padding

  // The rows and lines of each branch, the highlight boxes and descriptions placed once the widths are known
  const pending: Array<{ row: PositionedTreeViewRow; node: TreeViewNode; x: number; y: number }> = []
  const branches: PositionedTreeViewBranch[] = diagram.roots.map(root => {
    const branch: PositionedTreeViewBranch = { rows: [], lines: [] }
    // Preorder without recursion: a node, its depth and its row's place once placed
    const place = (node: TreeViewNode, depth: number): { x: number; y: number } => {
      const x = padding + depth * (T.rowIndent + T.paddingX)
      const y = top
      top += rowHeight
      const text = node.directory ? `${node.name}/` : node.name
      const width = measureTextWidth(text, T.fontSize, node.directory ? T.directoryWeight : T.weight)
      const row: PositionedTreeViewRow = { label: { text, x: x + T.paddingX, y: y + rowHeight / 2 }, directory: node.directory }
      branch.rows.push(row)
      pending.push({ row, node, x, y })
      right = Math.max(right, x + T.paddingX + width)
      let lastChildMiddle: number | undefined
      for (const child of node.children) {
        const at = place(child, depth + 1)
        const middle = at.y + rowHeight / 2
        branch.lines.push({ x1: at.x - T.rowIndent, y1: middle, x2: at.x, y2: middle })
        lastChildMiddle = middle
      }
      if (lastChildMiddle !== undefined) {
        const stem = x + T.paddingX
        branch.lines.push({ x1: stem, y1: y + rowHeight, x2: stem, y2: lastChildMiddle + 0.5 })
      }
      return { x, y }
    }
    place(root, 0)
    return branch
  })

  const column = right + T.descriptionGap
  let contentRight = right
  for (const { row, node } of pending) {
    if (!node.description) continue
    row.description = { text: node.description, x: column, y: row.label.y }
    contentRight = Math.max(contentRight, column + measureTextWidth(node.description, T.fontSize, T.weight))
  }
  contentRight += T.paddingX
  for (const { row, node, x, y } of pending) {
    if (!node.highlight) continue
    row.highlight = {
      x,
      y: y + T.highlightInset,
      width: contentRight + T.highlightOverhang - x,
      height: rowHeight - 2 * T.highlightInset,
    }
  }
  const anyHighlight = pending.some(p => p.node.highlight)
  const width = (anyHighlight ? contentRight + T.highlightOverhang : contentRight) + padding
  return { width, height: top + padding, branches }
}
