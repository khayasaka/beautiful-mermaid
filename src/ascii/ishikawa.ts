import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { IshikawaNode } from '../ishikawa/types.ts'
import { parseIshikawaDiagram } from '../ishikawa/parser.ts'
import { cellWidth, wrapLines } from '../kanban/wrap.ts'

// ============================================================================
// ASCII renderer — Ishikawa
//
// A fishbone drawn in text runs wide and leaves little room for names, so the
// causes are a tree under the effect, in source order:
//
//   Blurry Photo
//   ├─ Process
//   │  └─ Out of focus
//   └─ Equipment
//      └─ LENS
//         └─ Dirty lens
//
// A name runs on lines of its own at `<br>`, and one that would run past 80
// columns (counted in terminal cells, CJK letters taking two) wraps by the
// kanban rules (wrap.ts), Japanese line breaking rules included. Its later
// lines start where the name does, with the connectors of its later siblings
// and its ancestors' running down beside them; its children's connectors start
// under its last line. Deep in the tree a name keeps 20 columns at least, and
// the line may then run past 80.
// ============================================================================

/** The width the lines are kept within. */
const MAX_LINE_WIDTH = 80
/** The least room a name wraps in. */
const MIN_NAME_WIDTH = 20

interface Glyphs {
  tee: string
  last: string
  bar: string
  blank: string
}

/** Three cells each, so children line up whether their parent is the last child or not (as in the treemap). */
const GLYPHS: Record<'unicode' | 'ascii', Glyphs> = {
  unicode: { tee: '├─ ', last: '└─ ', bar: '│  ', blank: '   ' },
  ascii: { tee: '+- ', last: '`- ', bar: '|  ', blank: '   ' },
}

export function renderIshikawaAscii(
  text: string,
  config: AsciiConfig,
  _colorMode: ColorMode = 'none',
  _theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const chart = parseIshikawaDiagram(text)
  const glyphs = GLYPHS[config.useAscii ? 'ascii' : 'unicode']
  const out: string[] = []

  /**
   * A node's lines: `own` stands before its first line, `under` before its later
   * lines and before its children's prefixes (the connectors of the rows still to come).
   * Iterative, so a deep tree cannot overflow the stack.
   */
  const todo: Array<[IshikawaNode, string, string]> = [[chart.root, '', '']]
  while (todo.length > 0) {
    const [node, own, under] = todo.pop()!
    const width = Math.max(MIN_NAME_WIDTH, MAX_LINE_WIDTH - cellWidth(own))
    const name = node.text.replace(/<br\s*\/?>/gi, '\n')
    // `under` is as wide as `own`, so the later lines start where the name does
    wrapLines(name, width, cellWidth).forEach((line, i) => out.push(`${i === 0 ? own : under}${line}`.trimEnd()))
    for (let i = node.children.length - 1; i >= 0; i--) {
      const lastChild = i === node.children.length - 1
      todo.push([
        node.children[i]!,
        under + (lastChild ? glyphs.last : glyphs.tee),
        under + (lastChild ? glyphs.blank : glyphs.bar),
      ])
    }
  }
  return out.join('\n')
}
