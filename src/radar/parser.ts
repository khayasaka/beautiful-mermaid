import type { RadarAxis, RadarChart, RadarCurve, RadarOptions } from './types.ts'

// ============================================================================
// Radar parser
//
// Supported syntax (Mermaid's, without the frontmatter options):
//   radar-beta                       — or `radar-beta:`
//     title Restaurant Comparison
//     axis food["Food Quality"], service["Service"]
//     axis price                     — an axis without a label is named by its id
//     curve a["Restaurant A"]{4, 3, 2}
//     curve b{ price: 3, food: 4, service: 2 }   — values by axis, in any order
//     max 5, min 0                   — and ticks, graticule circle|polygon, showLegend true|false
//
// Like Mermaid's radar.langium, which @mermaid-js/parser 2.0.1 reads, the
// text is read as a stream of tokens, so statements need no line breaks
// between them, and the tokens are tried in the order that parser tries
// them: keywords, then circle/polygon, true/false, accDescr, accTitle,
// title, numbers, quoted texts and ids. So `2nd` is the number 2 and the id
// `nd`, which fails, as an id may not start with a digit there; `circles` is
// `circle` and `s`; an id is ASCII letters, digits, '_' and '-'. Numbers are
// unsigned, without a leading zero, and `.5` and `1.` fail. A title takes
// the rest of its line, to a %% comment, and the last one is kept.
// Keywords are lowercase. Whitespace, comments and %%{ … }%% directives are
// skipped.
//
// The checks after parsing follow Mermaid's db.ts: values given by axis are
// put in the axes' order, failing where an axis has no value or there are no
// axes; other values are kept as written, a curve with a different number of
// values than axes being left out when drawn. The last of each option wins,
// and ticks are at most 32.
// ============================================================================

type TokenType =
  | 'keyword' | 'graticule' | 'boolean' | 'accDescr' | 'accTitle' | 'title'
  | 'number' | 'string' | 'id' | 'newline' | 'eof'

interface Token {
  type: TokenType
  text: string
  /** The line the token starts on, from 1, for messages. */
  line: number
}

const KEYWORDS = ['radar-beta:', 'radar-beta', 'showLegend', 'graticule', 'curve', 'ticks', 'axis', 'max', 'min', ':', ',', '[', ']', '{', '}']
const ID = /[\w](?:[-\w]*\w)?/y

/** The tokens after the keywords, in the order Mermaid's lexer tries them. */
const TERMINALS: Array<[TokenType, RegExp]> = [
  ['graticule', /circle|polygon/y],
  ['boolean', /true|false/y],
  ['accDescr', /[\t ]*accDescr(?:[\t ]*:(?:[^\n\r]*?(?=%%)|[^\n\r]*)|\s*\{[^}]*\})/y],
  ['accTitle', /[\t ]*accTitle[\t ]*:(?:[^\n\r]*?(?=%%)|[^\n\r]*)/y],
  ['title', /[\t ]*title(?:[\t ][^\n\r]*?(?=%%)|[\t ][^\n\r]*|)/y],
  ['number', /[0-9]+\.[0-9]+(?!\.)|0|[1-9][0-9]*(?!\.)/y],
  ['string', /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/y],
  ['id', ID],
  ['newline', /\r?\n/y],
]

/** Whitespace, %%{ … }%% directives and %% comments, which are skipped. */
const HIDDEN = [/[\t ]+/y, /[\t ]*%%\{[\S\s]*?\}%%(?:\r?\n|(?!\S))/y, /[\t ]*%%[^\n\r]*/y]

function stickyMatch(re: RegExp, text: string, at: number): string | undefined {
  re.lastIndex = at
  return re.exec(text)?.[0]
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let at = 0
  let line = 1
  while (at < text.length) {
    let hidden: string | undefined
    for (const re of HIDDEN) {
      hidden = stickyMatch(re, text, at)
      if (hidden) break
    }
    if (hidden) {
      line += hidden.split('\n').length - 1
      at += hidden.length
      continue
    }

    // A keyword, unless an id runs on past it (as `axis1` or `maximum` do)
    let token: Token | undefined
    const keyword = KEYWORDS.filter(k => text.startsWith(k, at)).sort((a, b) => b.length - a.length)[0]
    if (keyword) {
      const asId = stickyMatch(ID, text, at)
      token = asId && asId.length > keyword.length ? { type: 'id', text: asId, line } : { type: 'keyword', text: keyword, line }
    } else {
      for (const [type, re] of TERMINALS) {
        const matched = stickyMatch(re, text, at)
        if (matched) {
          token = { type, text: matched, line }
          break
        }
      }
    }
    if (!token) throw new Error(`Radar: unexpected character "${text[at]}" on line ${line}`)
    tokens.push(token)
    line += token.text.split('\n').length - 1
    at += token.text.length
  }
  tokens.push({ type: 'eof', text: '', line })
  return tokens
}

/** A quoted text's content, with backslash escapes read as Langium reads them. */
function unquote(text: string): string {
  const escapes: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', 0: '\0' }
  return text.slice(1, -1).replace(/\\(.)/g, (_, ch: string) => escapes[ch] ?? ch)
}

interface RawCurve {
  id: string
  label?: string
  /** Each value with the axis id written before it, if any. */
  entries: Array<{ axis?: string; value: number }>
}

/** Parses a radar chart's text, as written (its lines need not be split). */
export function parseRadarDiagram(text: string): RadarChart {
  const tokens = tokenize(text)
  let pos = 0
  const peek = (): Token => tokens[pos]!
  const fail = (expected: string): never => {
    const t = peek()
    throw new Error(`Radar: expected ${expected} but found "${t.text.trim() || t.type}" on line ${t.line}`)
  }
  const isKeyword = (k: string): boolean => peek().type === 'keyword' && peek().text === k
  const take = (type: TokenType, what: string): Token => (peek().type === type ? tokens[pos++]! : fail(what))
  const takeKeyword = (k: string): void => {
    if (!isKeyword(k)) fail(`"${k}"`)
    pos++
  }
  const skipNewlines = (): void => {
    while (peek().type === 'newline') pos++
  }
  /** Takes a ',' where one comes next, so a list goes on. */
  const takeComma = (): boolean => {
    if (!isKeyword(',')) return false
    pos++
    return true
  }

  skipNewlines()
  if (isKeyword('radar-beta:')) pos++
  else {
    takeKeyword('radar-beta')
    if (isKeyword(':')) pos++
  }

  let title: string | undefined
  const axes: RadarAxis[] = []
  const curves: RawCurve[] = []
  const options = new Map<string, string>()

  const label = (): string | undefined => {
    if (!isKeyword('[')) return undefined
    pos++
    const value = unquote(take('string', 'a quoted label').text)
    takeKeyword(']')
    return value
  }
  const number = (): number => parseFloat(take('number', 'a number').text)

  const readCurve = (): RawCurve => {
    const id = take('id', 'a curve id').text
    const curveLabel = label()
    takeKeyword('{')
    skipNewlines()
    // All values are given by axis or none are, as the first one sets
    const byAxis = peek().type === 'id'
    const entries: RawCurve['entries'] = []
    for (;;) {
      if (byAxis) {
        const axis = take('id', 'an axis id').text
        if (isKeyword(':')) pos++
        entries.push({ axis, value: number() })
      } else {
        entries.push({ value: number() })
      }
      if (!takeComma()) break
      skipNewlines()
    }
    skipNewlines()
    takeKeyword('}')
    return { id, ...(curveLabel !== undefined ? { label: curveLabel } : {}), entries }
  }

  const OPTION_NAMES = ['showLegend', 'ticks', 'max', 'min', 'graticule']
  const readOption = (): void => {
    if (!OPTION_NAMES.some(isKeyword)) fail('an option')
    const name = peek().text
    pos++
    if (name === 'showLegend') options.set(name, take('boolean', '"true" or "false"').text)
    else if (name === 'graticule') options.set(name, take('graticule', '"circle" or "polygon"').text)
    else options.set(name, take('number', 'a number').text)
  }

  for (;;) {
    const t = peek()
    if (t.type === 'eof') break
    if (t.type === 'newline') {
      pos++
      continue
    }
    if (t.type === 'title' || t.type === 'accTitle' || t.type === 'accDescr') {
      pos++
      if (t.type === 'title') title = t.text.trim().replace(/^title/, '').trim()
      // A title or accessibility line ends its line
      if (peek().type !== 'eof') take('newline', 'the end of the line')
      continue
    }
    if (isKeyword('axis')) {
      pos++
      do {
        const id = take('id', 'an axis id').text
        const axisLabel = label()
        axes.push({ id, label: axisLabel ?? id })
      } while (takeComma())
      continue
    }
    if (isKeyword('curve')) {
      pos++
      do curves.push(readCurve())
      while (takeComma())
      continue
    }
    if (OPTION_NAMES.some(isKeyword)) {
      do readOption()
      while (takeComma())
      continue
    }
    fail('"axis", "curve", "title" or an option')
  }

  // Values given by axis are put in the axes' order, as Mermaid's db.ts does
  const radarCurves: RadarCurve[] = curves.map(curve => {
    let values: number[]
    if (curve.entries[0]!.axis === undefined) {
      values = curve.entries.map(e => e.value)
    } else {
      if (axes.length === 0) throw new Error('Radar: axes must be given for values given by axis')
      values = axes.map(axis => {
        const entry = curve.entries.find(e => e.axis === axis.id)
        if (!entry) throw new Error(`Radar: curve "${curve.id}" has no value for axis "${axis.label}"`)
        return entry.value
      })
    }
    return { id: curve.id, label: curve.label ?? curve.id, values }
  })

  const radarOptions: RadarOptions = {
    showLegend: (options.get('showLegend') ?? 'true') === 'true',
    ticks: Math.min(32, parseFloat(options.get('ticks') ?? '5')),
    min: parseFloat(options.get('min') ?? '0'),
    graticule: options.get('graticule') === 'polygon' ? 'polygon' : 'circle',
  }
  const max = options.get('max')
  if (max !== undefined) radarOptions.max = parseFloat(max)

  return { ...(title !== undefined ? { title } : {}), axes, curves: radarCurves, options: radarOptions }
}
