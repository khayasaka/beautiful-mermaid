import type { MermaidGraph } from '../types.ts'

// ============================================================================
// Swimlane diagram types
//
// A swimlane diagram is a flowchart whose top-level subgraphs are lanes.
// The flowchart part (nodes, edges, classes, styles) is kept as a MermaidGraph
// so the shapes and edge styles can be drawn the way flowcharts draw them.
// ============================================================================

export type SwimlaneDirection = 'TB' | 'BT' | 'LR' | 'RL'

/** The id of the lane that holds the nodes outside every subgraph, as Mermaid names it */
export const DEFAULT_LANE_ID = '__swimlane_default__'

export interface SwimlaneLane {
  id: string
  /** The lane title; empty for the default lane */
  label: string
  /** The nodes drawn in this lane, in the order they were first listed */
  nodeIds: string[]
}

export interface SwimlaneDiagram {
  direction: SwimlaneDirection
  /**
   * The flowchart part. Its subgraphs are empty: the lanes take their place,
   * and subgraphs nested in a lane are not drawn (their nodes belong to the lane).
   */
  graph: MermaidGraph
  /** The lanes in the order they are drawn: the default lane (if any) first, then as declared */
  lanes: SwimlaneLane[]
}
