// ============================================================================
// Git graph — type definitions
// ============================================================================

export type GitGraphDirection = 'LR' | 'TB' | 'BT'

/** How a commit is drawn: the `type:` written, or the kind of commit a command makes. */
export type GitCommitType = 'NORMAL' | 'REVERSE' | 'HIGHLIGHT' | 'MERGE' | 'CHERRY_PICK'

export interface GitCommit {
  id: string
  /** Whether the id was written: an id the parser made up gets no label. */
  hasLabel: boolean
  /** Position in the order written, from 0. */
  seq: number
  branch: string
  /** The commit before on its branch, then for a merge or a cherry-pick the one brought in. */
  parents: string[]
  /** The kind of commit (MERGE, CHERRY_PICK) or the `type:` written. */
  kind: 'COMMIT' | 'MERGE' | 'CHERRY_PICK'
  /** How it is drawn: `type:` when written, else NORMAL, MERGE or CHERRY_PICK by its kind. */
  type: GitCommitType
  tags: string[]
}

export interface GitBranch {
  name: string
  /** The commit it was made from, or undefined when it was made before any commit. */
  from: string | undefined
}

export interface GitGraph {
  direction: GitGraphDirection
  /** In the order they are drawn: main first, branches without `order` as written, then by `order`. */
  branches: GitBranch[]
  /** In the order written. */
  commits: GitCommit[]
}
