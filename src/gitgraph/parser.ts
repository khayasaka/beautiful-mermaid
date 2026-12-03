import type { GitBranch, GitCommit, GitCommitType, GitGraph, GitGraphDirection } from './types.ts'

// ============================================================================
// Git graph parser
//
// Supported syntax (Mermaid's, without the frontmatter options):
//   gitGraph [LR:|TB:|BT:]
//   commit [id: "x"] [type: NORMAL|REVERSE|HIGHLIGHT] [tag: "t"]... [msg: "m"]
//   branch <name> [order: n]          — a name may be quoted: branch "cherry-pick"
//   checkout <name> / switch <name>
//   merge <name> [id: "x"] [type: …] [tag: "t"]...
//   cherry-pick id: "x" [parent: "p"] [tag: "t"]...
//
// Commits go on the current branch, starting on `main`. The checks and the
// errors follow Mermaid's gitGraphAst.ts. Where Mermaid makes up an id from a
// random number, this numbers the commit instead and marks it as having no
// label, so the chart draws the same each time.
// ============================================================================

const MAIN = 'main'

const COMMIT_TYPES: ReadonlySet<string> = new Set(['NORMAL', 'REVERSE', 'HIGHLIGHT'])

/** The attributes after a command: `key: "quoted value"` or `key: VALUE`, in any order. */
function readAttributes(text: string, allowed: readonly string[], line: string): Map<string, string[]> {
  const attributes = new Map<string, string[]>()
  const pattern = /([A-Za-z]+)\s*:\s*(?:"([^"]*)"|(\S+))\s*/y
  let rest = text.trim()
  while (rest.length > 0) {
    pattern.lastIndex = 0
    const match = pattern.exec(rest)
    if (!match || !allowed.includes(match[1]!)) throw new Error(`Git graph: cannot read "${line}"`)
    const values = attributes.get(match[1]!) ?? []
    values.push(match[2] ?? match[3]!)
    attributes.set(match[1]!, values)
    rest = rest.slice(pattern.lastIndex)
  }
  return attributes
}

/** A branch name, quoted or not, and what follows it. */
function readName(text: string, line: string): { name: string; rest: string } {
  const match = /^(?:"([^"]+)"|([^\s"]+))(.*)$/.exec(text.trim())
  if (!match) throw new Error(`Git graph: cannot read "${line}"`)
  return { name: match[1] ?? match[2]!, rest: match[3]! }
}

function readType(values: string[] | undefined, line: string): GitCommitType | undefined {
  const value = values?.[values.length - 1]
  if (value === undefined) return undefined
  if (!COMMIT_TYPES.has(value)) throw new Error(`Git graph: unknown commit type in "${line}"`)
  return value as GitCommitType
}

export function parseGitGraph(lines: string[]): GitGraph {
  let direction: GitGraphDirection = 'LR'
  const commits = new Map<string, GitCommit>()
  const ordered: GitCommit[] = []
  // Each branch's head commit, or undefined before its first commit
  const heads = new Map<string, string | undefined>([[MAIN, undefined]])
  const branches: (GitBranch & { order: number | undefined })[] = [{ name: MAIN, from: undefined, order: 0 }]
  let current = MAIN
  let head: GitCommit | undefined
  let inAccDescr = false

  const add = (commit: Omit<GitCommit, 'seq' | 'branch' | 'parents'>, extraParent?: string): void => {
    const full: GitCommit = {
      ...commit,
      seq: ordered.length,
      branch: current,
      parents: head ? [head.id, ...(extraParent ? [extraParent] : [])] : [],
    }
    // A repeated id replaces the commit it names for later references, as in
    // Mermaid, which only warns about it
    commits.set(full.id, full)
    ordered.push(full)
    heads.set(current, full.id)
    head = full
  }
  // An id for a commit written without one: its position, unique among the
  // made-up ids, and unlabeled
  const madeUpId = (): string => {
    let id = `${ordered.length}`
    while (commits.has(id)) id = `${id}'`
    return id
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('%%')) continue

    // A multi-line accDescr { … } block
    if (inAccDescr) {
      if (line.includes('}')) inAccDescr = false
      continue
    }
    if (/^accDescr\s*\{/.test(line)) {
      inAccDescr = !line.includes('}')
      continue
    }
    if (/^(?:accTitle|accDescr)\s*:/.test(line)) continue

    const header = /^gitGraph\s*(?:(LR|TB|BT)\s*)?:?$/i.exec(line)
    if (header) {
      if (header[1]) direction = header[1].toUpperCase() as GitGraphDirection
      continue
    }

    const command = /^(commit|branch|checkout|switch|merge|cherry-pick)(?:\s+(.*))?$/.exec(line)
    if (!command) throw new Error(`Git graph: cannot read "${line}"`)
    const args = command[2] ?? ''

    switch (command[1]) {
      case 'commit': {
        const attributes = readAttributes(args, ['id', 'type', 'tag', 'msg'], line)
        const id = attributes.get('id')?.at(-1)
        add({
          id: id ?? madeUpId(),
          hasLabel: id !== undefined,
          kind: 'COMMIT',
          type: readType(attributes.get('type'), line) ?? 'NORMAL',
          tags: attributes.get('tag') ?? [],
        })
        break
      }

      case 'branch': {
        const { name, rest } = readName(args, line)
        const attributes = readAttributes(rest, ['order'], line)
        if (heads.has(name)) throw new Error(`Git graph: the branch "${name}" already exists`)
        const order = attributes.get('order')?.at(-1)
        if (order !== undefined && !/^\d+$/.test(order)) throw new Error(`Git graph: cannot read the order in "${line}"`)
        heads.set(name, head?.id)
        branches.push({ name, from: head?.id, order: order === undefined ? undefined : Number(order) })
        current = name
        break
      }

      case 'checkout':
      case 'switch': {
        const { name, rest } = readName(args, line)
        if (rest.trim()) throw new Error(`Git graph: cannot read "${line}"`)
        if (!heads.has(name)) throw new Error(`Git graph: no branch "${name}" to check out`)
        current = name
        const id = heads.get(name)
        head = id === undefined ? undefined : commits.get(id)
        break
      }

      case 'merge': {
        const { name, rest } = readName(args, line)
        const attributes = readAttributes(rest, ['id', 'type', 'tag'], line)
        const otherId = heads.get(name)
        const other = otherId === undefined ? undefined : commits.get(otherId)
        // The same checks as Mermaid's, in the same order
        if (head && other && head.branch === name) throw new Error(`Git graph: cannot merge "${name}" into itself`)
        if (current === name) throw new Error(`Git graph: cannot merge "${name}" into itself`)
        if (!head) throw new Error(`Git graph: the branch "${current}" has no commits to merge into`)
        if (!heads.has(name)) throw new Error(`Git graph: no branch "${name}" to merge`)
        if (!other) throw new Error(`Git graph: the branch "${name}" has no commits to merge`)
        if (other === head) throw new Error(`Git graph: "${name}" and "${current}" have the same head`)
        const id = attributes.get('id')?.at(-1)
        if (id !== undefined && commits.has(id)) throw new Error(`Git graph: a commit "${id}" already exists`)
        add(
          {
            id: id ?? madeUpId(),
            hasLabel: id !== undefined,
            kind: 'MERGE',
            type: readType(attributes.get('type'), line) ?? 'MERGE',
            tags: attributes.get('tag') ?? [],
          },
          other.id,
        )
        break
      }

      case 'cherry-pick': {
        const attributes = readAttributes(args, ['id', 'parent', 'tag'], line)
        const sourceId = attributes.get('id')?.at(-1)
        const source = sourceId === undefined ? undefined : commits.get(sourceId)
        if (!source) throw new Error(`Git graph: no commit "${sourceId ?? ''}" to cherry-pick`)
        const parent = attributes.get('parent')?.at(-1)
        if (parent !== undefined && !source.parents.includes(parent)) {
          throw new Error(`Git graph: "${parent}" is not a parent of "${source.id}"`)
        }
        if (source.kind === 'MERGE' && parent === undefined) {
          throw new Error(`Git graph: cherry-picking the merge "${source.id}" needs a parent`)
        }
        if (source.branch === current) throw new Error(`Git graph: "${source.id}" is already on "${current}"`)
        if (!head) throw new Error(`Git graph: the branch "${current}" has no commits to cherry-pick onto`)
        add(
          {
            id: madeUpId(),
            hasLabel: false,
            kind: 'CHERRY_PICK',
            type: 'CHERRY_PICK',
            // Tagged with where it came from unless tags are written, as in Mermaid
            tags: attributes.get('tag')?.filter(Boolean)
              ?? [`cherry-pick:${source.id}${source.kind === 'MERGE' ? `|parent:${parent}` : ''}`],
          },
          source.id,
        )
        break
      }
    }
  }

  // Mermaid's order: main (order 0) first, a branch without `order` by where
  // it was written (between 0 and 1), then the others by their `order`. The
  // sort is stable, so ties keep the order written
  const key = (branch: (typeof branches)[number], i: number): number => branch.order ?? i / branches.length
  const sorted = branches
    .map((branch, i) => ({ branch, key: key(branch, i) }))
    .sort((a, b) => a.key - b.key)
    .map(({ branch: { name, from } }) => ({ name, from }))

  return { direction, branches: sorted, commits: ordered }
}
