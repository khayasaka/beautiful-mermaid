// ============================================================================
// Ishikawa (fishbone) diagram types
// ============================================================================

export interface IshikawaNode {
  /** The text as written, trimmed; `<br>` is kept and splits the lines when drawn */
  text: string
  /** The causes under it, in source order */
  children: IshikawaNode[]
}

export interface IshikawaDiagram {
  /** The effect (the head); its children are the main causes (the bones off the spine) */
  root: IshikawaNode
}
