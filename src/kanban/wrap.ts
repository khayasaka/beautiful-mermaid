// ============================================================================
// Kanban — line wrapping, shared by the SVG and ASCII renderers
//
// A text breaks at spaces between words, between any two letters of a script
// written without spaces (CJK), and between the letters of a word wider than
// a line. Japanese line breaking rules (kinsoku) apply: a closing bracket,
// a punctuation mark, a small kana or a prolonged sound mark does not start a
// line, and an opening bracket does not end one. Where a break would do so,
// the letters before it go to the next line with it (oidashi), so no line is
// wider than asked, unless a single word is.
//
// Each word, space and letter is measured on its own and a line's width is
// their sum, so the texts measured are the same whatever the lines come to:
// a caller that measures the texts of a first layout in the drawing font
// (as `measureText` does) then has the width of every one the second asks for.
// ============================================================================

/** Letters that do not start a line. */
const NO_LINE_START = new Set([...'、。，．,.）)］]｝}〕〉》」』】〙〗〟’”！!？?‼⁇⁈⁉ー‐゠–〜～・：:；;…‥ゃゅょっぁぃぅぇぉゎゕゖャュョッァィゥェォヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻ゝゞヽヾ'])
/** Letters that do not end a line. */
const NO_LINE_END = new Set([...'（(［[｛{〔〈《「『【〘〖〝‘“'])

/** Letters written without spaces between words: each may stand on a line of its own. */
const SPACELESS = String.raw`⺀-鿿가-힯豈-﫿＀-￯`
const TOKENS = new RegExp(String.raw`[${SPACELESS}]|[^\s${SPACELESS}]+|\s+`, 'gu')

/** Combining marks, drawn over the letter before them in no cell of their own. */
const COMBINING = /[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]/

/**
 * Terminal cells a text takes: Hangul, CJK and emoji two, combining marks
 * none, other letters one. The ranges are mermaid-tint's (scripts/diagram.mjs).
 */
export function cellWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0
    if (COMBINING.test(ch) || (c >= 0x200b && c <= 0x200f)) continue
    const wide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff) ||
      (c >= 0x20000 && c <= 0x3fffd)
    width += wide ? 2 : 1
  }
  return width
}

/** A piece of a line: a word or a letter, and whether a space comes before it. */
interface Token {
  text: string
  width: number
  spaced: boolean
}

/** The width of a line of tokens: their widths and the spaces between them. */
function lineWidth(tokens: Token[], space: number): number {
  return tokens.reduce((sum, t, i) => sum + t.width + (i > 0 && t.spaced ? space : 0), 0)
}

function lineText(tokens: Token[]): string {
  return tokens.map((t, i) => (i > 0 && t.spaced ? ' ' : '') + t.text).join('')
}

/** Wraps a text to lines no wider than `width`, each word, space and letter measured by `measure`. */
export function wrapLines(text: string, width: number, measure: (text: string) => number): string[] {
  const space = measure(' ')
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    // The paragraph's tokens; a word wider than a line is split into its letters
    const tokens: Token[] = []
    let spaced = false
    for (const piece of paragraph.match(TOKENS) ?? []) {
      if (/^\s+$/.test(piece)) {
        spaced = true
        continue
      }
      const pieceWidth = measure(piece)
      if (pieceWidth <= width) {
        tokens.push({ text: piece, width: pieceWidth, spaced })
      } else {
        ;[...piece].forEach((letter, i) => tokens.push({ text: letter, width: measure(letter), spaced: i === 0 && spaced }))
      }
      spaced = false
    }

    let line: Token[] = []
    for (const token of tokens) {
      if (line.length === 0 || lineWidth([...line, token], space) <= width) {
        line.push(token)
        continue
      }
      // Break before the token; pull letters back from the line while the next line would start,
      // or this one end, with a letter that may not stand there, keeping one on the line
      const next: Token[] = [token]
      while (line.length > 1) {
        const last = line[line.length - 1]!
        const startsBadly = !next[0]!.spaced && NO_LINE_START.has([...next[0]!.text][0]!)
        const endsBadly = NO_LINE_END.has([...last.text].at(-1)!)
        if (!startsBadly && !endsBadly) break
        next.unshift(line.pop()!)
      }
      lines.push(lineText(line))
      line = next
    }
    lines.push(lineText(line))
  }
  return lines
}
