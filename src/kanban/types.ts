// ============================================================================
// Kanban — type definitions
// ============================================================================

export interface KanbanCard {
  id: string
  /** The text in the brackets, or the id where there are none; a `label` in `@{ … }` replaces it. */
  text: string
  /** Who is responsible (`assigned` in `@{ … }`). */
  assigned?: string
  /** The ticket it is linked to (`ticket` in `@{ … }`). */
  ticket?: string
  /** As written: Mermaid colors 'Very High', 'High', 'Low' and 'Very Low' (`priority` in `@{ … }`). */
  priority?: string
}

export interface KanbanColumn {
  id: string
  text: string
  /** The cards under the column, in the order written. */
  cards: KanbanCard[]
}

export interface KanbanChart {
  /** The columns in the order written. */
  columns: KanbanColumn[]
}
