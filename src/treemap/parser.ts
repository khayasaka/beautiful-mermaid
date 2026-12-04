import type { TreemapChart, TreemapNode } from './types.ts'

// ============================================================================
// Treemap parser
//
// Supported syntax (Mermaid's, without the frontmatter options):
//   treemap-beta                     — or `treemap`
//   title <text>
//   "Section"                        — a section; '…' quotes work too
//       "Leaf": 10                   — a leaf; `"Leaf", 10` works too
//       "Section 2":::cls            — a class on a section
//           "Leaf 2": 1,000:::cls    — a class on a leaf goes after its value
//   classDef cls fill:#f96,stroke:#333,stroke-width:2px;
//   accTitle / accDescr               — read and dropped
//
// Nesting follows Mermaid's buildHierarchy: each indentation character counts
// one, and a node's parent is the nearest section above it that is indented
// less. A leaf is never a parent.
//
// The checks follow Mermaid's treemap.langium and valueConverter.ts, as
// @mermaid-js/parser 2.0.1 reads them: keywords are lowercase, names are
// quoted, a value is digits, '_', '.' and ',' starting with a digit or '.'
// (the commas dropped, then parseFloat, so "1_000" is 1), a negative value
// fails, and a classDef's class name has two characters or more. A class no
// classDef defines is ignored, as in Mermaid.
//
// Unlike Mermaid, whitespace is read leniently: Mermaid's indentation token
// outranks its whitespace token, so trailing spaces, a line of spaces, an
// indented or trailing %% comment and an indented header all fail there.
// Here they are ignored, so a chart is not left as code for spaces no one
// sees. One item per line is read; Mermaid also takes a second item after a
// space on the same line, which fails here.
// ============================================================================

/** A quoted name, as Mermaid's STRING2 token reads it. */
const NAME = String.raw`"[^"]*"|'[^']*'`

/** A class name after `:::`, as Mermaid's ID2 token reads it. */
const CLASS = String.raw`[A-Za-z_]\w*`

/** Spaces and a %% comment at the end of a line, which are ignored. */
const LINE_END = String.raw`[\t ]*(?:%%.*)?$`

const SECTION = new RegExp(String.raw`^(${NAME})(?::::(${CLASS}))?${LINE_END}`)
const LEAF = new RegExp(String.raw`^(${NAME})[\t ]*[:,][\t ]*([0-9.][0-9_.,]*)(?::::(${CLASS}))?${LINE_END}`)
const CLASS_DEF = new RegExp(String.raw`^classDef[\t ]+([A-Za-z_]\w+)(?:[\t ]+((?:(?!%%)[^;])*?))?[\t ]*;?${LINE_END}`)
const TITLE = new RegExp(String.raw`^title(?:[\t ]+(.*?))?${LINE_END}`)
const HEADER = new RegExp(String.raw`^treemap(?:-beta)?${LINE_END}`)

/** A section's size, the sum of its leaves' values; a leaf's own value. */
export function nodeValue(node: TreemapNode): number {
  if (!node.children) return node.value ?? 0
  return node.children.reduce((sum, child) => sum + nodeValue(child), 0)
}

/** Splits a classDef's styles at commas, keeping "\," as a comma, as Mermaid's addClass does. */
function splitStyles(text: string): string[] {
  return text
    .replace(/\\,/g, '\u0000')
    .split(',')
    .map(style => style.replace(/\u0000/g, ',').trim())
    .filter(style => style.length > 0)
}

/**
 * Parses a treemap. The lines keep their indentation (the nesting depends on
 * it); empty lines and lines that start with %% may be left in or out.
 */
export function parseTreemapDiagram(lines: string[]): TreemapChart {
  const chart: TreemapChart = { roots: [], classDefs: {} }
  // The sections a later line may go under, outermost first
  const stack: Array<{ node: TreemapNode; indent: number }> = []
  let seenHeader = false
  let inAccDescr = false

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('%%')) continue

    // A multi-line accDescr { … } block
    if (inAccDescr) {
      if (line.includes('}')) inAccDescr = false
      continue
    }

    if (!seenHeader) {
      if (!HEADER.test(line)) throw new Error(`Treemap: expected "treemap-beta" but found "${line}"`)
      seenHeader = true
      continue
    }

    if (/^accDescr[\t ]*\{/.test(line)) {
      inAccDescr = !line.includes('}')
      continue
    }
    if (/^(?:accTitle|accDescr)[\t ]*:/.test(line)) continue

    const titleMatch = TITLE.exec(line)
    if (titleMatch) {
      // A later title replaces an earlier one, as in Mermaid
      chart.title = titleMatch[1] ?? ''
      continue
    }

    const classDefMatch = CLASS_DEF.exec(line)
    if (classDefMatch) {
      const [, className, styles] = classDefMatch
      // classDefs apply wherever they are written, and a second one adds to the first
      chart.classDefs[className!] = [...(chart.classDefs[className!] ?? []), ...splitStyles(styles ?? '')]
      continue
    }

    let node: TreemapNode
    const leafMatch = LEAF.exec(line)
    const sectionMatch = leafMatch ? null : SECTION.exec(line)
    if (leafMatch) {
      const [, name, valueText, className] = leafMatch
      const value = parseFloat(valueText!.replace(/,/g, ''))
      if (Number.isNaN(value)) throw new Error(`Treemap: "${valueText}" is not a number, in "${line}"`)
      node = { name: name!.slice(1, -1), value }
      if (className) node.className = className
    } else if (sectionMatch) {
      const [, name, className] = sectionMatch
      node = { name: name!.slice(1, -1), children: [] }
      if (className) node.className = className
    } else {
      throw new Error(`Invalid treemap line: "${line}"`)
    }

    // Each space or tab counts one, as in Mermaid's INDENTATION token
    const indent = rawLine.length - rawLine.trimStart().length
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent) parent.node.children!.push(node)
    else chart.roots.push(node)
    if (node.children) stack.push({ node, indent })
  }

  if (!seenHeader) throw new Error('Treemap: the chart is empty')
  return chart
}
