import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { TreeViewNode } from '../treeview/types.ts'
import { parseTreeViewDiagram } from '../treeview/parser.ts'
import { cellWidth, wrapLines } from '../kanban/wrap.ts'

// ============================================================================
// ASCII renderer — TreeView
//
// Mermaid's own drawing of a tree view in text: a node at the top is a line of
// its own at column 0, a node under it hangs from its parent by `├── ` (`└── `
// for the last child), each ancestor below the top adding `│   ` while it has
// siblings still to come, else four blanks. Directories keep their `/`. The
// descriptions sit in one column, two cells past the longest line, and a
// highlighted row is marked `▶` in a one-cell gutter, there only when a row is
// highlighted:
//
//    my-project/
//    ├── src/
//   ▶│   ├── App.tsx   main component
//    │   └── index.js  entry point
//    └── package.json
//
// Unlike Mermaid's, the lines are kept within 80 columns, counted in terminal
// cells (CJK letters taking two): a description that would run past them wraps
// within its column, by the kanban rules (wrap.ts), Japanese line breaking
// rules included, or, where the column leaves too little room, goes on lines of
// its own under its row. Its later lines carry on the connectors running down
// to the next row. A name is never wrapped.
// ============================================================================

/** The width the lines are kept within. */
const MAX_LINE_WIDTH = 80
/** Cells between the longest line and the description column, as in Mermaid. */
const DESCRIPTION_GAP = 2
/** The least room a description wraps in, in its column or under its row. */
const MIN_DESCRIPTION_WIDTH = 20

interface Glyphs {
  tee: string
  last: string
  bar: string
  blank: string
  mark: string
}

const GLYPHS: Record<'unicode' | 'ascii', Glyphs> = {
  unicode: { tee: '├── ', last: '└── ', bar: '│   ', blank: '    ', mark: '▶' },
  ascii: { tee: '|-- ', last: '`-- ', bar: '|   ', blank: '    ', mark: '>' },
}

interface Row {
  node: TreeViewNode
  /** The prefix and the name as written */
  text: string
  /** The connectors running down from the line above it to it, as Mermaid's `roomy` draws them */
  above: string
}

/** The rows in preorder, each with its prefix (iterative, as Mermaid's: a deep tree cannot overflow the stack) */
function treeRows(roots: TreeViewNode[], glyphs: Glyphs): Row[] {
  const out: Row[] = []
  const stem = glyphs.bar.trimEnd()
  const todo: Array<[TreeViewNode, string, string, string]> = []
  for (let i = roots.length - 1; i >= 0; i--) todo.push([roots[i]!, '', '', ''])
  while (todo.length > 0) {
    const [node, own, under, above] = todo.pop()!
    out.push({ node, text: own + (node.directory ? `${node.name}/` : node.name), above })
    for (let i = node.children.length - 1; i >= 0; i--) {
      const lastChild = i === node.children.length - 1
      todo.push([
        node.children[i]!,
        under + (lastChild ? glyphs.last : glyphs.tee),
        under + (lastChild ? glyphs.blank : glyphs.bar),
        under + stem,
      ])
    }
  }
  return out
}

export function renderTreeViewAscii(
  text: string,
  config: AsciiConfig,
  _colorMode: ColorMode = 'none',
  _theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const chart = parseTreeViewDiagram(text)
  const glyphs = GLYPHS[config.useAscii ? 'ascii' : 'unicode']
  const rows = treeRows(chart.roots, glyphs)
  const marked = rows.some(row => row.node.highlight)
  const gutter = (row?: Row) => (!marked ? '' : row?.node.highlight ? glyphs.mark : ' ')
  const gutterWidth = marked ? 1 : 0
  const column = Math.max(0, ...rows.map(row => cellWidth(row.text))) + gutterWidth + DESCRIPTION_GAP

  const out: string[] = []
  rows.forEach((row, i) => {
    const line = gutter(row) + row.text
    const description = row.node.description
    if (description === undefined) {
      out.push(line.trimEnd())
      return
    }
    // The connectors that run on from this row to the next, for the description's later lines
    const below = gutter() + (rows[i + 1]?.above ?? '')
    const pad = (s: string, width: number) => s + ' '.repeat(Math.max(0, width - cellWidth(s)))
    if (MAX_LINE_WIDTH - column >= MIN_DESCRIPTION_WIDTH || column + cellWidth(description) <= MAX_LINE_WIDTH) {
      // In its column, wrapped there
      const lines = wrapLines(description, MAX_LINE_WIDTH - column, cellWidth)
      lines.forEach((part, j) => out.push(`${pad(j === 0 ? line : below, column)}${part}`.trimEnd()))
      return
    }
    // Too little room in the column: under the row, past the connectors, wrapped there
    out.push(line.trimEnd())
    // Past the name's start and past the connectors below it (a child's `│` stands at the name's start)
    const name = row.node.directory ? `${row.node.name}/` : row.node.name
    const nameStart = gutterWidth + cellWidth(row.text) - cellWidth(name)
    const start = Math.max(nameStart, cellWidth(below)) + DESCRIPTION_GAP
    const width = Math.max(MIN_DESCRIPTION_WIDTH, MAX_LINE_WIDTH - start)
    for (const part of wrapLines(description, width, cellWidth)) out.push(`${pad(below, start)}${part}`.trimEnd())
  })
  return out.join('\n')
}
