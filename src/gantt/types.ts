// ============================================================================
// Gantt — type definitions
// ============================================================================

/** The tags a task's metadata may open with. */
export type GanttTag = 'done' | 'active' | 'crit' | 'milestone'

/** The days `excludes` leaves out: weekdays as 0 (Sunday) to 6, dates as the UTC midnight of each. */
export interface GanttExcludes {
  weekdays: number[]
  dates: number[]
}

export interface GanttTask {
  id: string
  name: string
  tags: GanttTag[]
  /** UTC milliseconds. */
  start: number
  /** UTC milliseconds: where the next task `after` this one starts. */
  end: number
  /**
   * UTC milliseconds: where the bar is drawn to. Earlier than `end` when
   * excluded days at the end pushed `end` past them, as in Mermaid.
   */
  renderEnd: number
}

export interface GanttSection {
  /** Empty for the tasks written before the first `section`. */
  name: string
  tasks: GanttTask[]
}

/** A `tickInterval` unit, as d3's time intervals name them. */
export type GanttTickUnit = 'millisecond' | 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month'

/** A vertical marker: a task tagged `vert`, drawn as a line at its start rather than as a row. */
export interface GanttMarker {
  id: string
  name: string
  /** UTC milliseconds. */
  at: number
}

export interface GanttDiagram {
  title?: string
  dateFormat: string
  axisFormat: string
  excludes: GanttExcludes
  /** Set by `tickInterval`; ticks are picked to fit the labels when it is not. */
  tickInterval?: { count: number; unit: GanttTickUnit }
  /** The day weeks start on for ticks, 0 (Sunday) to 6: `weekday`, or Monday. */
  weekStart: number
  sections: GanttSection[]
  markers: GanttMarker[]
}
