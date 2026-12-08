// ============================================================================
// TreeView diagram types
// ============================================================================

export interface TreeViewNode {
  /** The name as written, quotes and a directory's trailing `/` off */
  name: string
  /** Whether the name ended with `/` */
  directory: boolean
  /** The text of its `## …`, trimmed; absent when empty */
  description?: string
  /** Whether its class (`:::name`, the last one written) is `highlight` */
  highlight: boolean
  /** The nodes under it, in source order */
  children: TreeViewNode[]
}

export interface TreeViewDiagram {
  /** The nodes at the top, in source order */
  roots: TreeViewNode[]
}
