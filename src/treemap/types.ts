// ============================================================================
// Treemap — type definitions
// ============================================================================

export interface TreemapNode {
  name: string
  /** A leaf's value as written. A section has none: its size is the sum of its leaves. */
  value?: number
  /** A section's children in the order written (empty for a section with none). A leaf has none. */
  children?: TreemapNode[]
  /** The class written after the node (`:::class`), when there is one. */
  className?: string
}

export interface TreemapChart {
  title?: string
  /** The nodes written with the least indentation, in the order written. */
  roots: TreemapNode[]
  /**
   * The styles each `classDef` gives, by class name, as Mermaid keeps them:
   * `key:value` texts, split at commas. A class defined twice has both lists.
   */
  classDefs: Record<string, string[]>
}
