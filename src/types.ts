// ============================================================================
// Parsed graph — logical structure extracted from Mermaid text
// ============================================================================

export interface MermaidGraph {
  direction: Direction
  nodes: Map<string, MermaidNode>
  edges: MermaidEdge[]
  subgraphs: MermaidSubgraph[]
  classDefs: Map<string, Record<string, string>>
  /** Maps node IDs to their class names (from `class X className` or `:::className` shorthand) */
  classAssignments: Map<string, string>
  /** Maps node IDs to inline styles (from `style X fill:#f00,stroke:#333`) */
  nodeStyles: Map<string, Record<string, string>>
  /** Maps edge indices (or 'default') to inline styles from `linkStyle` directives */
  linkStyles: Map<number | 'default', Record<string, string>>
  /**
   * Room laid out around nodes, with the node at least `minWidth` wide and `minHeight` high
   * inside it: where a state diagram's notes go after layout (note-placement.ts)
   */
  nodeRoom?: Map<string, NodeRoom>
}

export type Direction = 'TD' | 'TB' | 'LR' | 'BT' | 'RL'

/** Room laid out around a node (MermaidGraph.nodeRoom) */
export interface NodeRoom {
  left: number
  right: number
  top: number
  bottom: number
  minWidth: number
  minHeight: number
}

export interface MermaidNode {
  id: string
  label: string
  shape: NodeShape
}

export type NodeShape =
  | 'rectangle'
  | 'rounded'
  | 'diamond'
  | 'stadium'
  | 'circle'
  // Batch 1 additions
  | 'subroutine'     // [[text]]  — double-bordered rectangle
  | 'doublecircle'   // (((text))) — concentric circles
  | 'hexagon'        // {{text}}  — six-sided polygon
  // Batch 2 additions
  | 'cylinder'       // [(text)]  — database cylinder
  | 'asymmetric'     // >text]    — flag/banner shape
  | 'trapezoid'      // [/text\]  — wider bottom
  | 'trapezoid-alt'  // [\text/]  — wider top
  // Batch 3 state diagram pseudostates
  | 'state-start'    // filled circle (start pseudostate)
  | 'state-end'      // bullseye circle (end pseudostate)
  | 'state-fork'     // filled bar (<<fork>> and <<join>> pseudostates)
  | 'state-choice'   // small diamond without a label (<<choice>> pseudostate)
  | 'note'           // a state diagram's note: a box with a folded corner

export interface MermaidEdge {
  source: string
  target: string
  label?: string
  style: EdgeStyle
  /** Whether to render an arrowhead at the start (source end) of the edge */
  hasArrowStart: boolean
  /** Whether to render an arrowhead at the end (target end) of the edge */
  hasArrowEnd: boolean
  /** The marker at the start where hasArrowStart is set: an arrow head (the default), a circle (o--o) or a cross (x--x) */
  startKind?: EdgeEnd
  /** The marker at the end where hasArrowEnd is set: an arrow head (the default), a circle (--o) or a cross (--x) */
  endKind?: EdgeEnd
}

export type EdgeStyle = 'solid' | 'dotted' | 'thick'

/** The shape of the marker at an end of a flowchart edge, as in Mermaid's arrow_point, arrow_circle and arrow_cross */
export type EdgeEnd = 'arrow' | 'circle' | 'cross'

export interface MermaidSubgraph {
  id: string
  label: string
  nodeIds: string[]
  children: MermaidSubgraph[]
  /** Optional direction override for this subgraph's internal layout */
  direction?: Direction
}

// ============================================================================
// Positioned graph — after ELK layout, ready for SVG rendering
// ============================================================================

export interface PositionedGraph {
  width: number
  height: number
  nodes: PositionedNode[]
  edges: PositionedEdge[]
  groups: PositionedGroup[]
}

export interface PositionedNode {
  id: string
  label: string
  shape: NodeShape
  x: number
  y: number
  width: number
  height: number
  /** Inline styles resolved from classDef + explicit `style` statements — override theme defaults */
  inlineStyle?: Record<string, string>
}

export interface PositionedEdge {
  source: string
  target: string
  label?: string
  style: EdgeStyle
  hasArrowStart: boolean
  hasArrowEnd: boolean
  startKind?: EdgeEnd
  endKind?: EdgeEnd
  /** Full path including bends — array of {x, y} points */
  points: Point[]
  /** Layout-computed label center position (avoids label-label collisions) */
  labelPosition?: Point
  /** Inline styles resolved from `linkStyle` directives — override theme defaults */
  inlineStyle?: Record<string, string>
}

export interface Point {
  x: number
  y: number
}

export interface PositionedGroup {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  children: PositionedGroup[]
}

// ============================================================================
// Render options — user-facing configuration
//
// Color theming uses CSS custom properties: --bg and --fg are required,
// optional enrichment variables (--line, --accent, --muted, --surface,
// --border) add richer color from Shiki themes or custom palettes.
// See src/theme.ts for the full variable system.
// ============================================================================

export interface RenderOptions {
  /** Background color → CSS variable --bg. Default: '#FFFFFF' */
  bg?: string
  /** Foreground / primary text color → CSS variable --fg. Default: '#27272A' */
  fg?: string

  // -- Optional enrichment colors (fall back to color-mix from bg/fg) --

  /** Edge/connector color → CSS variable --line */
  line?: string
  /** Arrow heads, highlights → CSS variable --accent */
  accent?: string
  /** Secondary text, edge labels → CSS variable --muted */
  muted?: string
  /** Node/box fill tint → CSS variable --surface */
  surface?: string
  /** Node/group stroke color → CSS variable --border */
  border?: string

  /** Font family for all text. Default: 'Inter' */
  font?: string
  /** Canvas padding in px. Default: 40 */
  padding?: number
  /** Horizontal spacing between sibling nodes. Default: 24 */
  nodeSpacing?: number
  /** Vertical spacing between layers. Default: 40 */
  layerSpacing?: number
  /** Spacing between disconnected components. Default: nodeSpacing (24) */
  componentSpacing?: number
  /** Render with transparent background (no background style on SVG). Default: false */
  transparent?: boolean
  /** Enable hover tooltips on chart data points (xychart only). Default: false */
  interactive?: boolean
  /**
   * Measures the width in px of one line of text in the font the SVG will be
   * drawn with. When omitted, widths are estimated from character classes
   * calibrated for Inter, which can be off by tens of percent for other fonts.
   * The result replaces only the estimate: the padding that keeps glyphs off
   * box edges is still added. Returning undefined keeps the estimate for that
   * text. Used for the duration of one render call.
   */
  measureText?: TextMeasurer
}

/** The style of the text passed to a TextMeasurer */
export interface TextMeasureStyle {
  /** Font size in px */
  fontSize: number
  /** Font weight (400, 500, 600, ...) */
  fontWeight: number
  /** True for code-like text drawn in the monospace font (class members, ER attributes) */
  mono: boolean
}

/** Returns the width in px of one line of text (no newlines), or undefined to keep the estimate */
export type TextMeasurer = (text: string, style: TextMeasureStyle) => number | undefined
