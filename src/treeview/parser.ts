import type { TreeViewDiagram, TreeViewNode } from './types.ts'

// ============================================================================
// TreeView parser
//
// Supported syntax (Mermaid's, without the frontmatter options), one node to a line:
//
//   treeView-beta
//       my-project/
//           src/
//               index.js :::highlight ## entry point
//           "folder with spaces"
//
// - The header is exactly `treeView-beta` (case-sensitive), alone on its line.
// - A node goes under the nearest node before it with a shorter indent (a tab counts 1).
// - A name is quoted (`"…"` or `'…'`, no escapes) or bare: the rest of the line up to a blank
//   run before ` :::`, ` icon(` or ` ##`, trailing blanks off and inner runs kept. A trailing
//   `/` makes a directory. A quoted name wholly in backticks loses them (its markdown is not read).
// - Annotations follow in any order: ` :::name` (the last one wins; `highlight` highlights the
//   row), ` icon(…)` (read and not drawn), ` ## text` (the rest of the line; the last one wins).
// - `title`, `accTitle:` and `accDescr:` / `accDescr { … }` before the first node are skipped,
//   and so are blank lines and `%%` comment lines.
// - A tree drawn with `├──`, `└──` and `│` (or `┣━━`, `┗━━`, `┃`) is read as Mermaid reads it:
//   the column of the first branch past column 0 is one level (4 where there is none, tabs
//   counting four), each branch line goes `round(column / level) + 1` levels in, `│`-only lines
//   are dropped, and a line without a branch is a node at the top. A line that starts with a
//   blank but holds no branch, or a branch with no name after it, is an error, as in Mermaid.
// ============================================================================

const HEADER = 'treeView-beta'
/** Branch glyphs, which start a node in a drawn tree */
const BRANCH = /[├└┣┗]/
/** Any box glyph of a drawn tree */
const BOX_GLYPH = /[─━│┃└┗├┣]/
/** Where a bare name ends: a blank run before an annotation */
const ANNOTATION_START = /[\t ]+(?=:::[\t ]*[A-Za-z_]|icon\(|##)/

export function parseTreeViewDiagram(text: string): TreeViewDiagram {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !line.trim().startsWith('%%'))
  if (headerIndex < 0 || lines[headerIndex]!.trim() !== HEADER) {
    throw new Error(`Invalid treeView header: "${lines[headerIndex]?.trim() ?? ''}". Expected "treeView-beta".`)
  }

  // The lines after the header that hold nodes, each with its indent; metadata before the first node is skipped
  const entries: Array<{ indent: number; rest: string; line: number }> = []
  const body = lines.slice(headerIndex + 1)
  let inDescrBlock = false
  const content: Array<{ text: string; line: number }> = []
  body.forEach((line, i) => {
    const trimmed = line.trim()
    if (inDescrBlock) {
      if (trimmed.includes('}')) inDescrBlock = false
      return
    }
    if (trimmed === '' || trimmed.startsWith('%%')) return
    if (content.length === 0) {
      if (/^accDescr\s*\{/.test(trimmed)) {
        inDescrBlock = !trimmed.includes('}')
        return
      }
      if (/^(?:title(?:[\t ]|$)|accTitle[\t ]*:|accDescr[\t ]*:)/.test(trimmed)) return
    }
    content.push({ text: line, line: headerIndex + 2 + i })
  })

  if (content.some(c => BOX_GLYPH.test(c.text))) {
    for (const c of drawnTree(content)) entries.push(c)
  } else {
    for (const c of content) {
      const indent = /^[\t ]*/.exec(c.text)![0].length
      entries.push({ indent, rest: c.text.slice(indent), line: c.line })
    }
  }

  const roots: TreeViewNode[] = []
  // The nodes open above the next one, each with its indent
  const stack: Array<{ node: TreeViewNode; indent: number }> = []
  for (const entry of entries) {
    const node = parseNode(entry.rest, entry.line)
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= entry.indent) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent) parent.node.children.push(node)
    else roots.push(node)
    stack.push({ node, indent: entry.indent })
  }
  return { roots }
}

/** A drawn tree's lines as indents of four per level, as Mermaid rewrites them */
function drawnTree(content: Array<{ text: string; line: number }>): Array<{ indent: number; rest: string; line: number }> {
  const columns = (line: string, upTo: number) => {
    let col = 0
    for (const ch of line.slice(0, upTo)) col += ch === '\t' ? 4 : 1
    return col
  }
  // One level: the column of the first branch past column 0, else 4
  let level = 4
  for (const c of content) {
    const at = c.text.search(BRANCH)
    if (at > 0 && columns(c.text, at) > 0) {
      level = columns(c.text, at)
      break
    }
  }
  const out: Array<{ indent: number; rest: string; line: number }> = []
  for (const c of content) {
    const at = c.text.search(BRANCH)
    if (at < 0) {
      // A line of continuation glyphs and blanks is dropped
      if (/^[\s│┃]+$/.test(c.text)) continue
      if (/^[\t ]/.test(c.text)) throw new Error(`Line ${c.line}: an indented line in a drawn tree has no branch (├── or └──)`)
      out.push({ indent: 0, rest: c.text.trimEnd(), line: c.line })
      continue
    }
    const rest = c.text.slice(at + 1).replace(/^[─━]*[\t ]*/, '').replace(/\t/g, '    ').trimEnd()
    if (rest === '') throw new Error(`Line ${c.line}: a branch has no name after it`)
    out.push({ indent: 4 * (Math.round(columns(c.text, at) / level) + 1), rest, line: c.line })
  }
  return out
}

/** A node's name and annotations, from the text after its indent */
function parseNode(text: string, line: number): TreeViewNode {
  let name: string
  let rest: string
  const quoted = /^(["'])([^]*?)\1/.exec(text)
  if (quoted) {
    name = quoted[2]!
    rest = text.slice(quoted[0].length)
    // A markdown string's backticks are dropped; its markdown is not read
    if (/^`[^`]*`\/?$/.test(name)) name = name.replace(/`/g, '')
  } else {
    const end = text.search(ANNOTATION_START)
    name = (end < 0 ? text : text.slice(0, end)).trimEnd()
    rest = end < 0 ? '' : text.slice(end)
  }

  let cssClass: string | undefined
  let description: string | undefined
  while (rest.trim() !== '') {
    const annotation = /^[\t ]+(?::::[\t ]*([A-Za-z_][\w-]*)|icon\([\w-]*(?::[\w-]+)?\)|##(.*))/.exec(rest)
    if (!annotation) throw new Error(`Line ${line}: unexpected "${rest.trim()}" after the name`)
    if (annotation[1] !== undefined) cssClass = annotation[1]
    if (annotation[2] !== undefined) description = annotation[2].trim()
    rest = rest.slice(annotation[0].length)
  }

  const directory = name.endsWith('/')
  return {
    name: directory ? name.slice(0, -1) : name,
    directory,
    ...(description ? { description } : {}),
    highlight: cssClass === 'highlight',
    children: [],
  }
}
