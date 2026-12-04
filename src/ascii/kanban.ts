import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { KanbanCard } from '../kanban/types.ts'
import { parseKanbanDiagram } from '../kanban/parser.ts'
import { plainText } from '../kanban/layout.ts'
import { cellWidth, wrapLines } from '../kanban/wrap.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Kanban
//
// Columns side by side do not fit a terminal once there are more than a few,
// so each column is a heading with its number of cards, and its cards hang
// under it on tree lines, each followed by its priority, ticket and person
// assigned:
//
//   Todo (2)
//   ├─ Write the docs  [High] MC-1 @knsv
//   └─ Fix the build
//   In progress (1)
//   └─ Create renderer so that it works in all cases. We also add some extra
//      text here for testing purposes.
//   Done (0)
//
// A card's text wraps to keep each line within 80 columns, its later lines
// under its first; the details go on a line of their own where they do not
// fit after the text. Widths are counted in terminal cells, CJK letters
// taking two, and the lines break by the same rules as in the picture
// (wrap.ts), Japanese line breaking rules included; a caller should pass
// two-cell letters as they are, rather than stand-ins for them. Markdown
// markers are dropped, and <br> breaks the line.
// ============================================================================

/** The width the lines are kept within. */
const MAX_LINE_WIDTH = 80

/** A card's priority, ticket and person assigned, as they follow its text. */
function details(card: KanbanCard): string {
  const parts: string[] = []
  if (card.priority) parts.push(`[${card.priority}]`)
  if (card.ticket) parts.push(card.ticket)
  if (card.assigned) parts.push(`@${card.assigned}`)
  return parts.join(' ')
}

export function renderKanbanAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  // The columns depend on the indentation, and @{ … } may run over lines, so the lines are passed as written
  const chart = parseKanbanDiagram(text.split('\n'))

  const branch = config.useAscii ? '+- ' : '├─ '
  const lastBranch = config.useAscii ? '`- ' : '└─ '
  // A card's later lines line up under its first
  const pipe = config.useAscii ? '|  ' : '│  '
  const space = '   '

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  const heading = (s: string): string => (colorMode === 'none' ? s : colorizeText(s, accent, colorMode))

  const rows: string[] = []
  for (const column of chart.columns) {
    rows.push(heading(`${plainText(column.text).replace(/\n/g, ' ')} (${column.cards.length})`))
    column.cards.forEach((card, i) => {
      const isLast = i === column.cards.length - 1
      const first = isLast ? lastBranch : branch
      const next = isLast ? space : pipe
      const width = MAX_LINE_WIDTH - first.length
      const lines = wrapLines(plainText(card.text), width, cellWidth)
      // The details follow the text on its last line where they fit, else on a line of their own
      const extra = details(card)
      if (extra) {
        const last = lines[lines.length - 1]!
        const joined = last === '' ? extra : `${last}  ${extra}`
        if (cellWidth(joined) <= width) lines[lines.length - 1] = joined
        else lines.push(extra)
      }
      lines.forEach((line, j) => rows.push(`${j === 0 ? first : next}${line}`.trimEnd()))
    })
  }
  return rows.join('\n')
}
