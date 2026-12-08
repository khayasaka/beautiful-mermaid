import type { IshikawaDiagram, IshikawaNode } from './types.ts'

// ============================================================================
// Ishikawa parser
//
// Supported syntax (Mermaid 12.4.1's ishikawa.jison and ishikawaDb.ts):
//
//   ishikawa-beta
//       Blurry Photo
//       Process
//           Out of focus
//       Equipment
//           LENS
//               Dirty lens
//
// - The header is `ishikawa-beta` or `ishikawa`, in any case. Text after it on the same line
//   is the first node.
// - The first node is the effect, whatever its indent. Every other line is a cause.
// - A cause's level is its indent (each blank character counts 1, a tab too) less the indent of
//   the first cause, plus 1; a level below 1 is 1. A cause goes under the nearest cause before it
//   with a lower level, or under the effect.
// - A line whose text starts with `%%` is a comment. A `%%` later in a line is part of the text,
//   as in Mermaid.
// - A text that starts with `ishikawa` (in any case) is an error, as Mermaid reads it as the
//   keyword. A header with no node is an error.
//
// Differences from Mermaid: blank lines and trailing blanks are skipped everywhere. Mermaid
// rejects a blank line right after the header, and trailing blanks on the header line.
// ============================================================================

const HEADER = /^ishikawa(?:-beta)?/i
/** Mermaid's lexer reads the keyword before any text, so a text starting with it cannot be lexed */
const KEYWORD_START = /^ishikawa/i

export function parseIshikawaDiagram(text: string): IshikawaDiagram {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const isSkipped = (line: string) => line.trim() === '' || line.trim().startsWith('%%')
  const headerIndex = lines.findIndex(line => !isSkipped(line))
  const headerLine = headerIndex < 0 ? '' : lines[headerIndex]!.trimStart()
  const header = HEADER.exec(headerLine)
  if (!header) {
    throw new Error(`Invalid ishikawa header: "${headerLine.trim()}". Expected "ishikawa-beta" or "ishikawa".`)
  }

  // The lines that hold nodes, with their indents; the rest of the header line comes first
  const entries: Array<{ indent: number; text: string; line: number }> = []
  const headerRest = headerLine.slice(header[0].length)
  if (!isSkipped(headerRest)) {
    entries.push({ indent: 0, text: headerRest.trim(), line: headerIndex + 1 })
  }
  lines.slice(headerIndex + 1).forEach((line, i) => {
    if (isSkipped(line)) return
    const indent = /^\s*/.exec(line)![0].length
    entries.push({ indent, text: line.trim(), line: headerIndex + 2 + i })
  })

  if (entries.length === 0) throw new Error('An ishikawa diagram needs at least the effect after the header')
  for (const entry of entries) {
    if (KEYWORD_START.test(entry.text)) {
      throw new Error(`Line ${entry.line}: a text cannot start with "ishikawa", which Mermaid reads as the keyword`)
    }
  }

  const [effect, ...causes] = entries
  const root: IshikawaNode = { text: effect!.text, children: [] }
  // The causes open above the next one, with their levels; the effect sits at level 0
  const stack: Array<{ node: IshikawaNode; level: number }> = [{ node: root, level: 0 }]
  // The levels count from the first cause's indent, so an effect indented more than the causes is fine
  const base = causes[0]?.indent ?? 0
  for (const cause of causes) {
    const level = Math.max(1, cause.indent - base + 1)
    while (stack.length > 1 && stack[stack.length - 1]!.level >= level) stack.pop()
    const node: IshikawaNode = { text: cause.text, children: [] }
    stack[stack.length - 1]!.node.children.push(node)
    stack.push({ node, level })
  }
  return { root }
}
