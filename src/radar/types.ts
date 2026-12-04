// ============================================================================
// Radar — type definitions
// ============================================================================

export interface RadarAxis {
  id: string
  /** The label in brackets, or the id where there is none. */
  label: string
}

export interface RadarCurve {
  id: string
  /** The label in brackets, or the id where there is none. */
  label: string
  /**
   * The values in the axes' order. Values written with their axes' names are
   * put in that order; values written without them are kept as written, so
   * there may be more or fewer than there are axes.
   */
  values: number[]
}

export interface RadarOptions {
  showLegend: boolean
  /** The number of graticule rings, at most 32. */
  ticks: number
  /** The value at the rim; the largest value of the curves where not given. */
  max?: number
  /** The value at the center. */
  min: number
  graticule: 'circle' | 'polygon'
}

export interface RadarChart {
  title?: string
  /** The axes in the order written, clockwise from the top. */
  axes: RadarAxis[]
  /** The curves in the order written. */
  curves: RadarCurve[]
  options: RadarOptions
}
