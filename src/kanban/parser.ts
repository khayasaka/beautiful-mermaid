import type { KanbanCard, KanbanChart, KanbanColumn } from './types.ts'

// ============================================================================
// Kanban parser
//
// Supported syntax (Mermaid's, without the frontmatter options):
//   kanban
//     todo[Todo]                     — a column: the least indented nodes
//       id1[Write the docs]          — a card: any node indented more
//       [Fix the build]              — a node without an id takes its text as its id
//       id2[Ship]@{ assigned: 'knsv', ticket: MC-1, priority: 'High' }
//     Done                           — an id alone is its own text
//
// The rules follow Mermaid's kanban.jison and kanbanDb.ts. The first node's
// indentation is the columns' (each space or tab counts one); every node
// indented differently goes into the last column, however deep, and a node
// indented less than the columns fails. The keyword is read in any case, and
// an id that starts with it fails, as Mermaid's lexer reads it as the keyword.
// A node's brackets may be any of mindmap's shapes ([…], (…), ((…)), {{…}},
// )…(, ))…((, (-…-)); the shape is not drawn. The text in them is anything
// but ( ) [ ] }, or "…" or "`…`" (markdown, kept as written), and may not be
// empty. Text after a node other than its @{ … } fails.
//
// @{ … } is YAML in Mermaid, read here as far as it is used: `key: value`
// pairs, comma separated on one line or one to a line over several, with
// '…' or "…" quotes. assigned, ticket, priority and label are kept; a shape
// in capitals or with '_' fails, as in Mermaid. A ^ outside quotes fails,
// as Mermaid's lexer has no rule for it.
//
// :::class and ::icon(…) lines are read and dropped: Mermaid's kanban draws
// neither. The frontmatter options (ticketBaseUrl, sectionWidth) are not read.
//
// Unlike Mermaid, whitespace and comments are read leniently: trailing
// spaces, indented lines of spaces and %% comments after a node are ignored,
// where Mermaid fails on some of them or reads the comment into an id. A
// node's text stays on its line. A column's cards stay with it when two
// columns share an id (Mermaid shows both columns' cards under each), and a
// node indented less than the columns fails also when it comes last.
// ============================================================================

/** The brackets that open a node's text, as Mermaid's lexer tries them. */
const OPENERS = ['-)', '(-', '))', ')', '((', '{{', '(', '[']
/** The brackets that close it, in the order Mermaid's lexer tries them. */
const CLOSERS = ['))', ')', ']', '}}', '(-', '-)', '((', '(']

/** A %% comment, and the spaces before it, at the end of a line. */
const TRAILING_COMMENT = /\s*(?:%%.*)?$/

function fail(message: string, line: string): never {
  throw new Error(`Kanban: ${message}, in "${line.trim()}"`)
}

/** Text in '…' (a doubled ' is one) or "…" (with backslash escapes) quotes. */
function unquote(text: string): string {
  if (text.startsWith("'")) return text.slice(1, -1).replace(/''/g, "'")
  return text.slice(1, -1).replace(/\\(["\\/])/g, '$1').replace(/\\n/g, '\n').replace(/\\t/g, '\t')
}

/**
 * Splits `text` at each `separator` outside quotes. A quote that is not
 * closed fails, as it does in YAML.
 */
function splitOutsideQuotes(text: string, separator: string, line: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote: string | undefined
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quote) {
      current += ch
      if (ch === '\\' && quote === '"') {
        current += text[++i] ?? ''
      } else if (ch === quote) {
        // A doubled ' inside '…' is an escaped quote
        if (quote === "'" && text[i + 1] === "'") current += text[++i]
        else quote = undefined
      }
      continue
    }
    // A quote opens a scalar where one starts: first in the part, or after a key's colon
    if ((ch === '"' || ch === "'") && /(?:^|:)$/.test(current.trimEnd())) quote = ch
    if (ch === separator) {
      parts.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (quote) fail('a quote in @{ … } is not closed', line)
  parts.push(current)
  return parts
}

/**
 * A YAML scalar's text as Mermaid's `.toString()` gives it, read with
 * js-yaml's JSON schema; undefined where Mermaid drops it as falsy
 * (null, false, 0 and the empty text).
 */
function scalar(raw: string): string | undefined {
  const text = raw.trim()
  if (text.startsWith('"') || text.startsWith("'")) return unquote(text) || undefined
  if (text === '' || text === 'null' || text === 'false') return undefined
  if (/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/.test(text)) {
    const n = Number(text)
    return n === 0 ? undefined : String(n)
  }
  return text
}

/** The `key: value` pairs of an @{ … } block. */
function readMetadata(raw: string, line: string): Record<string, string | undefined> {
  // On one line Mermaid reads `{ … }` (pairs separated by commas); over several, one pair to a line
  const entries = raw.includes('\n')
    ? raw.split('\n').map(entry => splitOutsideQuotes(entry, '#', line)[0]!)
    : splitOutsideQuotes(raw, ',', line)
  const data: Record<string, string | undefined> = {}
  for (const entry of entries) {
    if (entry.trim() === '') continue
    // A key ends at the first colon outside quotes; colons after it belong to the value
    const [keyText, ...rest] = splitOutsideQuotes(entry, ':', line)
    let key = keyText!.trim()
    if (key.startsWith('"') || key.startsWith("'")) key = unquote(key)
    if (key in data) fail(`"${key}" is given twice in @{ … }`, line)
    data[key] = rest.length > 0 ? scalar(rest.join(':')) : undefined
  }
  return data
}

/**
 * Reads the brackets that open at the start of `text`: the node's text and
 * what follows the closing bracket, or undefined where no bracket opens.
 */
function readBrackets(text: string, line: string): { text: string; rest: string } | undefined {
  const opener = OPENERS.find(o => text.startsWith(o))
  if (!opener) return undefined
  let rest = text.slice(opener.length)

  let body: string
  if (rest.startsWith('"`')) {
    const end = rest.indexOf('`"', 2)
    if (end < 0) fail('a "` … `" text is not closed', line)
    body = rest.slice(2, end)
    rest = rest.slice(end + 2)
  } else if (rest.startsWith('"')) {
    const end = rest.indexOf('"', 1)
    if (end < 0) fail('a "…" text is not closed', line)
    body = rest.slice(1, end)
    rest = rest.slice(end + 1)
  } else {
    body = /^[^)\](}]*/.exec(rest)![0]
    rest = rest.slice(body.length)
  }
  if (body === '') fail('a node has no text in its brackets', line)

  const closer = CLOSERS.find(c => rest.startsWith(c))
  if (!closer) fail('a node\'s brackets are not closed', line)
  return { text: body, rest: rest.slice(closer.length) }
}

/**
 * Parses a kanban. The lines keep their indentation (the columns depend on
 * it); empty lines and %% comments may be left in.
 */
export function parseKanbanDiagram(lines: string[]): KanbanChart {
  const chart: KanbanChart = { columns: [] }
  let seenHeader = false
  let columnIndent: number | undefined
  let lastNode: KanbanCard | KanbanColumn | undefined

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!.trimEnd()
    const trimmed = rawLine.trim()
    if (trimmed === '' || trimmed.startsWith('%%')) continue

    if (!seenHeader) {
      if (!/^kanban(?:\s*%%.*)?$/i.test(trimmed)) fail('expected "kanban"', rawLine)
      seenHeader = true
      continue
    }

    // Each space or tab counts one, as in Mermaid's SPACELIST token
    const indent = rawLine.length - rawLine.trimStart().length

    // Decorations for the node before; Mermaid's kanban draws neither
    if (trimmed.startsWith(':::') || trimmed.startsWith('::icon(')) {
      if (!lastNode) fail('a decoration comes before any node', rawLine)
      continue
    }

    // The id: what Mermaid's NODE_ID token takes
    const idText = /^[^([){}@]*/.exec(trimmed)![0]
    if (/^kanban/i.test(idText)) fail('an id may not start with "kanban"', rawLine)
    let rest = trimmed.slice(idText.length)
    let id = idText.replace(TRAILING_COMMENT, '').trim()

    let text = id
    const brackets = readBrackets(rest, rawLine)
    if (brackets) {
      text = brackets.text
      if (id === '') id = text
      rest = brackets.rest
    } else if (id === '') {
      fail('a line is not a node', rawLine)
    }

    let metadata: Record<string, string | undefined> = {}
    if (rest.startsWith('@{')) {
      // The block may run over lines, to the first } outside "…" quotes
      let raw = rest.slice(2)
      let end = -1
      for (;;) {
        let inQuote = false
        for (let j = 0; j < raw.length; j++) {
          const ch = raw[j]!
          if (ch === '"') inQuote = !inQuote
          else if (!inQuote && ch === '^') fail('a "^" in @{ … } is outside quotes', rawLine)
          else if (!inQuote && ch === '}') {
            end = j
            break
          }
        }
        if (end >= 0 || i + 1 >= lines.length) break
        raw += '\n' + lines[++i]!
      }
      if (end < 0) fail('@{ … } is not closed', rawLine)
      rest = raw.slice(end + 1)
      metadata = readMetadata(raw.slice(0, end), rawLine)
      if (metadata.shape && (metadata.shape !== metadata.shape.toLowerCase() || metadata.shape.includes('_'))) {
        fail(`no such shape: ${metadata.shape}`, rawLine)
      }
    }
    if (rest.replace(TRAILING_COMMENT, '') !== '') fail('text follows a node', rawLine)

    if (metadata.label) text = metadata.label

    columnIndent ??= indent
    if (indent < columnIndent) fail('a node is indented less than the columns', rawLine)
    if (indent === columnIndent) {
      const column: KanbanColumn = { id, text, cards: [] }
      chart.columns.push(column)
      lastNode = column
    } else {
      const card: KanbanCard = { id, text }
      if (metadata.assigned) card.assigned = metadata.assigned
      if (metadata.ticket) card.ticket = metadata.ticket
      if (metadata.priority) card.priority = metadata.priority
      // A card is indented differently from the columns, so a column is already there
      chart.columns[chart.columns.length - 1]!.cards.push(card)
      lastNode = card
    }
  }

  if (!seenHeader) throw new Error('Kanban: the chart is empty')
  return chart
}
