// ============================================================================
// beautiful-mermaid — ASCII renderer public API
//
// Renders Mermaid diagrams to ASCII or Unicode box-drawing art.
// No external dependencies — pure TypeScript.
//
// Supported diagram types:
//   - Flowcharts (graph TD / flowchart LR) — grid-based layout with A* pathfinding
//   - State diagrams (stateDiagram-v2) — same pipeline as flowcharts
//   - Sequence diagrams (sequenceDiagram) — column-based timeline layout
//   - Class diagrams (classDiagram) — level-based UML layout
//   - ER diagrams (erDiagram) — grid layout with crow's foot notation
//
// Usage:
//   import { renderMermaidASCII } from 'beautiful-mermaid'
//   const ascii = renderMermaidASCII('graph LR\n  A --> B')
// ============================================================================

import { parseMermaid } from '../parser.ts'
import { convertToAsciiGraph } from './converter.ts'
import { createMapping } from './grid.ts'
import { drawGraph } from './draw.ts'
import { canvasToString, flipCanvasVertically, flipRoleCanvasVertically } from './canvas.ts'
import { renderSequenceAscii } from './sequence.ts'
import { renderClassAscii } from './class-diagram.ts'
import { renderErAscii } from './er-diagram.ts'
import { renderXYChartAscii } from './xychart.ts'
import { renderPieAscii } from './pie.ts'
import { renderTimelineAscii } from './timeline.ts'
import { renderMindmapAscii } from './mindmap.ts'
import { renderQuadrantAscii } from './quadrant.ts'
import { renderGanttAscii } from './gantt.ts'
import { renderGitGraphAscii } from './gitgraph.ts'
import { renderTreemapAscii } from './treemap.ts'
import { renderKanbanAscii } from './kanban.ts'
import { renderRadarAscii } from './radar.ts'
import { renderSwimlaneAscii } from './swimlane.ts'
import { renderTreeViewAscii } from './treeview.ts'
import { renderIshikawaAscii } from './ishikawa.ts'
import { splitStateComposites, splitLinkedSubgraphs } from './sections.ts'
import { detectColorMode, DEFAULT_ASCII_THEME, diagramColorsToAsciiTheme } from './ansi.ts'
import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { MermaidGraph } from '../types.ts'

// Re-export types for external use
export type { AsciiTheme, ColorMode }
export { DEFAULT_ASCII_THEME, detectColorMode, diagramColorsToAsciiTheme }

export interface AsciiRenderOptions {
  /** true = ASCII chars (+,-,|,>), false = Unicode box-drawing (┌,─,│,►). Default: false */
  useAscii?: boolean
  /** Horizontal spacing between nodes. Default: 5 */
  paddingX?: number
  /** Vertical spacing between nodes. Default: 5 */
  paddingY?: number
  /** Padding inside node boxes. Default: 1 */
  boxBorderPadding?: number
  /**
   * Color mode for output.
   * - 'none': No colors (plain text)
   * - 'auto': Auto-detect (terminal ANSI capabilities, or HTML in browsers)
   * - 'ansi16': 16-color ANSI
   * - 'ansi256': 256-color xterm
   * - 'truecolor': 24-bit RGB
   * - 'html': HTML <span> tags with inline color styles (for browser rendering)
   * Default: 'auto'
   */
  colorMode?: ColorMode | 'auto'
  /** Theme colors for ASCII output. Uses default theme if not provided. */
  theme?: Partial<AsciiTheme>
}

/**
 * Detect the diagram type from the mermaid source text.
 * Mirrors the detection logic in src/index.ts for the SVG renderer.
 */
function detectDiagramType(text: string): 'flowchart' | 'sequence' | 'class' | 'er' | 'xychart' | 'pie' | 'timeline' | 'mindmap' | 'quadrant' | 'gantt' | 'gitgraph' | 'treemap' | 'kanban' | 'radar' | 'swimlane' | 'treeview' | 'ishikawa' {
  const firstLine = text.trim().split('\n')[0]?.trim().toLowerCase() ?? ''

  if (/^xychart(-beta)?\b/.test(firstLine)) return 'xychart'
  if (/^sequencediagram\s*$/.test(firstLine)) return 'sequence'
  if (/^classdiagram\s*$/.test(firstLine)) return 'class'
  if (/^erdiagram\s*$/.test(firstLine)) return 'er'
  if (/^pie(?:\s|$)/i.test(firstLine)) return 'pie'
  if (/^timeline(?:\s|$)/i.test(firstLine)) return 'timeline'
  if (/^mindmap(?:\s|$)/i.test(firstLine)) return 'mindmap'
  if (/^quadrantChart(?:\s|$)/i.test(firstLine)) return 'quadrant'
  if (/^gantt(?:\s|$)/i.test(firstLine)) return 'gantt'
  // gitGraph, gitGraph: or gitGraph LR: (the line is lowercased above)
  if (/^gitgraph(?:[\s:]|$)/.test(firstLine)) return 'gitgraph'
  // treemap-beta or treemap; the parser rejects what Mermaid rejects, such as a capitalized header
  if (/^treemap(?:-beta)?(?:\s|$)/.test(firstLine)) return 'treemap'
  // kanban, in any case (the line is lowercased above), as Mermaid reads it
  if (/^kanban(?:\s|$)/.test(firstLine)) return 'kanban'
  // radar-beta, radar-beta: or radar-beta followed by a statement; the parser rejects a capitalized header, as Mermaid does
  if (/^radar-beta(?:[\s:]|$)/.test(firstLine)) return 'radar'
  // swimlane-beta, optionally followed by a direction; the parser rejects a capitalized header
  if (/^swimlane-beta(?:\s|$)/.test(firstLine)) return 'swimlane'
  // treeView-beta; the parser rejects any other case, as Mermaid does
  if (/^treeview-beta(?:\s|$)/.test(firstLine)) return 'treeview'
  // ishikawa-beta or ishikawa, in any case, as Mermaid's detector reads it
  if (/^ishikawa(?:-beta)?\b/.test(firstLine)) return 'ishikawa'

  // Default: flowchart/state (handled by parseMermaid internally)
  return 'flowchart'
}

/**
 * Render Mermaid diagram text to an ASCII/Unicode string.
 *
 * Synchronous — no async layout engine needed (unlike the SVG renderer).
 * Auto-detects diagram type from the header line and dispatches to
 * the appropriate renderer.
 *
 * @param text - Mermaid source text (any supported diagram type)
 * @param options - Rendering options
 * @returns Multi-line ASCII/Unicode string
 *
 * @example
 * ```ts
 * const result = renderMermaidAscii(`
 *   graph LR
 *     A --> B --> C
 * `, { useAscii: true })
 *
 * // Output:
 * // +---+     +---+     +---+
 * // |   |     |   |     |   |
 * // | A |---->| B |---->| C |
 * // |   |     |   |     |   |
 * // +---+     +---+     +---+
 * ```
 */
export function renderMermaidASCII(
  text: string,
  options: AsciiRenderOptions = {},
): string {
  const config: AsciiConfig = {
    useAscii: options.useAscii ?? false,
    paddingX: options.paddingX ?? 5,
    paddingY: options.paddingY ?? 5,
    boxBorderPadding: options.boxBorderPadding ?? 1,
    graphDirection: 'TD', // default, overridden for flowcharts below
  }

  // Resolve color mode ('auto' or unset → detect environment, otherwise use specified mode)
  const colorMode: ColorMode = options.colorMode === 'auto' || options.colorMode === undefined
    ? detectColorMode()
    : options.colorMode

  // Merge user theme with defaults
  const theme: AsciiTheme = { ...DEFAULT_ASCII_THEME, ...options.theme }

  const diagramType = detectDiagramType(text)

  switch (diagramType) {
    case 'xychart':
      return renderXYChartAscii(text, config, colorMode, theme)

    case 'pie':
      return renderPieAscii(text, config, colorMode, theme)

    case 'sequence':
      return renderSequenceAscii(text, config, colorMode, theme)

    case 'class':
      return renderClassAscii(text, config, colorMode, theme)

    case 'er':
      return renderErAscii(text, config, colorMode, theme)

    case 'timeline':
      return renderTimelineAscii(text, config, colorMode, theme)

    case 'mindmap':
      return renderMindmapAscii(text, config, colorMode, theme)

    case 'quadrant':
      return renderQuadrantAscii(text, config, colorMode, theme)

    case 'gantt':
      return renderGanttAscii(text, config, colorMode, theme)

    case 'gitgraph':
      return renderGitGraphAscii(text, config, colorMode, theme)

    case 'treemap':
      return renderTreemapAscii(text, config, colorMode, theme)

    case 'kanban':
      return renderKanbanAscii(text, config, colorMode, theme)

    case 'radar':
      return renderRadarAscii(text, config, colorMode, theme)

    case 'swimlane':
      return renderSwimlaneAscii(text, config, colorMode, theme)

    case 'treeview':
      return renderTreeViewAscii(text, config, colorMode, theme)

    case 'ishikawa':
      return renderIshikawaAscii(text, config, colorMode, theme)

    case 'flowchart':
    default: {
      // Flowchart + state diagram pipeline (original)
      const parsed = parseMermaid(text)

      // A state diagram with composite states, or a flowchart with edges to subgraphs, is
      // drawn as sections: the top level, then each split subgraph's contents (see sections.ts)
      const isState = /^statediagram(-v2)?\s*$/.test(text.trim().split('\n')[0]?.trim().toLowerCase() ?? '')
      const sections = isState ? splitStateComposites(parsed) : splitLinkedSubgraphs(parsed)
      return sections
        .filter(section => section.nodes.size > 0 || sections.length === 1)
        .map(section => renderGraphAscii(section, { ...config }, colorMode, theme))
        .join('\n\n')
    }
  }
}

/** Draw a flowchart or state diagram graph with the grid layout. */
function renderGraphAscii(parsed: MermaidGraph, config: AsciiConfig, colorMode: ColorMode, theme: AsciiTheme): string {
  // Normalize direction for grid layout.
  // BT is laid out as TD then flipped vertically after drawing.
  // RL is treated as LR (full RL support not yet implemented).
  if (parsed.direction === 'LR' || parsed.direction === 'RL') {
    config.graphDirection = 'LR'
  } else {
    config.graphDirection = 'TD'
  }

  const graph = convertToAsciiGraph(parsed, config)
  createMapping(graph)
  drawGraph(graph)

  // BT: flip the finished canvas vertically so the flow runs bottom→top.
  // The grid layout ran as TD; flipping + character remapping produces BT.
  if (parsed.direction === 'BT') {
    flipCanvasVertically(graph.canvas)
    flipRoleCanvasVertically(graph.roleCanvas)
  }

  return canvasToString(graph.canvas, {
    roleCanvas: graph.roleCanvas,
    colorMode,
    theme,
  })
}

/** @deprecated Use `renderMermaidASCII` */
export const renderMermaidAscii = renderMermaidASCII
