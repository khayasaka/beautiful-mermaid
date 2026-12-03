// ============================================================================
// Quadrant chart — type definitions
// ============================================================================

export interface QuadrantAxis {
  /** Label at the low end of the axis */
  low?: string
  /** Label at the high end of the axis */
  high?: string
  min: number
  max: number
}

/** A point's styles, as Mermaid reads them: each one only when written. */
export interface QuadrantPointStyle {
  /** Radius in px (a whole number). */
  radius?: number
  /** Fill color, a hex code with its '#'. */
  color?: string
  /** Outline color, a hex code with its '#'. */
  strokeColor?: string
  /** Outline width, such as '5px'. */
  strokeWidth?: string
}

export interface QuadrantPoint {
  label: string
  x: number
  y: number
  /** The class written after the name (`Name:::class`), when there is one. */
  className?: string
  /** The styles written after the point, when there are any. */
  style?: QuadrantPointStyle
}

export interface QuadrantChart {
  title?: string
  xAxis?: QuadrantAxis
  yAxis?: QuadrantAxis
  /** Labels for quadrants 1-4 (top-right, top-left, bottom-left, bottom-right) */
  quadrantLabels: [string, string, string, string]
  /** In the order written. */
  points: QuadrantPoint[]
  /** The styles each `classDef` gives, by class name. */
  classDefs: Record<string, QuadrantPointStyle>
}
