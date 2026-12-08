import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { MermaidEdge } from '../types.ts'
import { parseSwimlaneDiagram } from '../swimlane/parser.ts'
import { plainText } from '../kanban/layout.ts'
import { cellWidth, wrapLines } from '../kanban/wrap.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Swimlane
//
// Lanes side by side do not fit a terminal once there are more than a few, so
// each lane is a heading, its steps hang under it on tree lines, and under each
// step go the edges leaving it, drawn with the flowchart's line and arrow
// characters, a label inside the line, and the target's lane in brackets where
// the edge crosses to another lane:
//
//   Customer
//   ├─ Browse catalogue
//   │    ──► Pay
//   └─ Pay
//        ─paid─► Pick items [Warehouse]
//        ┄┄► Raise invoice [Finance]
//   Warehouse
//   └─ Pick items
//
// The steps of a lane come in the order they were written. An edge to a lane
// itself points at the lane's name in brackets. The untitled lane of the nodes
// outside every lane is headed "(no lane)". Lines are kept within 80 columns,
// counted in terminal cells (CJK letters taking two), and wrap by the kanban
// rules (wrap.ts), Japanese line breaking rules included; a step's or a
// target's later lines go under its first.
// ============================================================================

/** The width the lines are kept within. */
const MAX_LINE_WIDTH = 80

/** The heading of the lane without a title, and its name in an edge's brackets */
const NO_LANE = '(no lane)'
const NO_LANE_TAG = 'no lane'

/** The line and ends of an edge, as the flowchart draws them, with its label inside the line. */
function arrow(edge: MermaidEdge, label: string, useAscii: boolean): string {
  const line = {
    solid: useAscii ? '-' : '─',
    dotted: useAscii ? '.' : '┄',
    thick: useAscii ? '=' : '━',
  }[edge.style]
  const head = (kind: MermaidEdge['endKind'], start: boolean) => {
    if (kind === 'circle') return useAscii ? 'o' : '●'
    if (kind === 'cross') return useAscii ? 'x' : '×'
    if (start) return useAscii ? '<' : '◄'
    return useAscii ? '>' : '►'
  }
  const start = edge.hasArrowStart ? head(edge.startKind, true) : ''
  const end = edge.hasArrowEnd ? head(edge.endKind, false) : ''
  // Without a label the line is two long, ends included, so that a plain line still shows (───)
  return label
    ? `${start}${line}${label}${line}${end}`
    : `${start || line}${line}${end || line}`
}

export function renderSwimlaneAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const chart = parseSwimlaneDiagram(text)
  const graph = chart.graph
  const useAscii = config.useAscii

  const branch = useAscii ? '+- ' : '├─ '
  const lastBranch = useAscii ? '`- ' : '└─ '
  const pipe = useAscii ? '|  ' : '│  '
  const space = '   '
  // The edges of a step go under its text, a little further in
  const edgeIndent = '  '

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  const heading = (s: string): string => (colorMode === 'none' ? s : colorizeText(s, accent, colorMode))
  const oneLine = (s: string) => plainText(s).replace(/\n/g, ' ')

  const laneOf = new Map<string, string>()
  for (const lane of chart.lanes) for (const id of lane.nodeIds) laneOf.set(id, lane.id)
  const laneTitle = new Map(chart.lanes.map(lane => [lane.id, lane.label ? oneLine(lane.label) : NO_LANE]))
  const laneTag = (id: string) => `[${chart.lanes.find(lane => lane.id === id)?.label ? laneTitle.get(id) : NO_LANE_TAG}]`

  const rows: string[] = []
  /** Push a text after a prefix, wrapped, its later lines under its first after `next` */
  const push = (first: string, next: string, body: string) => {
    const lines = wrapLines(body, Math.max(1, MAX_LINE_WIDTH - cellWidth(first)), cellWidth)
    lines.forEach((line, j) => rows.push(`${j === 0 ? first : next}${line}`.trimEnd()))
  }

  for (const lane of chart.lanes) {
    rows.push(heading(laneTitle.get(lane.id)!))
    lane.nodeIds.forEach((id, i) => {
      const isLast = i === lane.nodeIds.length - 1
      const next = isLast ? space : pipe
      push(isLast ? lastBranch : branch, next, oneLine(graph.nodes.get(id)?.label ?? id))

      for (const edge of graph.edges) {
        if (edge.source !== id) continue
        let target: string
        if (laneTitle.has(edge.target)) {
          // An edge to a lane points at the lane itself
          target = laneTag(edge.target)
        } else {
          target = oneLine(graph.nodes.get(edge.target)?.label ?? edge.target)
          const targetLane = laneOf.get(edge.target)
          if (targetLane !== undefined && targetLane !== lane.id) target += ` ${laneTag(targetLane)}`
        }
        const line = arrow(edge, edge.label ? oneLine(edge.label) : '', useAscii)
        // A target's later lines go under its first, past the arrow
        push(`${next}${edgeIndent}${line} `, `${next}${edgeIndent}${' '.repeat(cellWidth(line) + 1)}`, target)
      }
    })
  }
  return rows.join('\n')
}
