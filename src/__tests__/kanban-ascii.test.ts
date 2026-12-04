import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'
import { cellWidth, wrapLines } from '../kanban/wrap.ts'

const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii })

/** The full example from the Mermaid docs, without its frontmatter. */
const FULL = `kanban
  Todo
    [Create Documentation]
    docs[Create Blog about the new diagram]
  [In progress]
    id6[Create renderer so that it works in all cases. We also add some extra text here for testing purposes. And some more just for the extra flare.]
  id9[Ready for deploy]
    id8[Design grammar]@{ assigned: 'knsv' }
  id10[Ready for test]
    id4[Create parsing tests]@{ ticket: MC-2038, assigned: 'K.Sveidqvist', priority: 'High' }
    id66[last item]@{ priority: 'Very Low', assigned: 'knsv' }
  id11[Done]
    id5[define getData]
    id2[Title of diagram is more than 100 chars when user duplicates diagram with 100 char]@{ ticket: MC-2036, priority: 'Very High'}
    id3[Update DB function]@{ ticket: MC-2037, assigned: knsv, priority: 'High' }

  id12[Can't reproduce]
    id3[Weird flickering in Firefox]`

describe('kanban – ASCII rendering', () => {
  it('draws each column as a heading with its cards on tree lines, wrapped within 80 columns', () => {
    const lines = render(FULL).split('\n')
    expect(lines).toEqual([
      'Todo (2)',
      '├─ Create Documentation',
      '└─ Create Blog about the new diagram',
      'In progress (1)',
      '└─ Create renderer so that it works in all cases. We also add some extra text',
      '   here for testing purposes. And some more just for the extra flare.',
      'Ready for deploy (1)',
      '└─ Design grammar  @knsv',
      'Ready for test (2)',
      '├─ Create parsing tests  [High] MC-2038 @K.Sveidqvist',
      '└─ last item  [Very Low] @knsv',
      'Done (3)',
      '├─ define getData',
      '├─ Title of diagram is more than 100 chars when user duplicates diagram with 100',
      '│  char  [Very High] MC-2036',
      '└─ Update DB function  [High] MC-2037 @knsv',
      "Can't reproduce (1)",
      '└─ Weird flickering in Firefox',
    ])
    expect(Math.max(...lines.map(l => l.length))).toBeLessThanOrEqual(80)
  })

  it('draws in ASCII characters', () => {
    expect(render(`kanban
  todo[Todo]
    a[A]
    b[B]@{ ticket: T-1 }`, true)).toBe([
      'Todo (2)',
      '+- A',
      '`- B  T-1',
    ].join('\n'))
  })

  it('puts the details on a line of their own where they do not fit after the text', () => {
    const text = 'x'.repeat(30) + ' ' + 'y'.repeat(40)
    expect(render(`kanban
  c[C]
    a[${text}]@{ ticket: MC-1, assigned: someone }`).split('\n')).toEqual([
      'C (1)',
      `└─ ${text}`,
      '   MC-1 @someone',
    ])
  })

  it('counts CJK letters as two cells and wraps Japanese within 80 columns', () => {
    const text = 'あいうえおかきくけこ'.repeat(5)
    const lines = render(`kanban
  c[C]
    a[${text}]`).split('\n').slice(1)
    expect(lines.map(cellWidth)).toEqual([3 + 76, 3 + 24])
    expect(lines.map(l => l.slice(3)).join('')).toBe(text)
  })

  it('wraps by Japanese line breaking rules, moving letters on to the next line', () => {
    // A full stop, a small kana and a closing bracket do not start a line; an opening bracket does not end one
    expect(wrapLines('あいうえお。かきくけこ', 10, cellWidth)).toEqual(['あいうえ', 'お。かきく', 'けこ'])
    expect(wrapLines('あいうえおっと', 10, cellWidth)).toEqual(['あいうえ', 'おっと'])
    expect(wrapLines('あいうえ「お」です', 10, cellWidth)).toEqual(['あいうえ', '「お」です'])
    expect(wrapLines('あいうえお」。です', 10, cellWidth)).toEqual(['あいうえ', 'お」。です'])
    // Words with spaces between them still break at the spaces
    expect(wrapLines('one two three four', 9, cellWidth)).toEqual(['one two', 'three', 'four'])
  })

  it('writes any priority, an empty column, markdown without its markers and <br> as a line break', () => {
    expect(render(`kanban
  c[**Bold** column]
    a[one<br>two]@{ priority: 'Medium' }
  e[Empty]`)).toBe([
      'Bold column (1)',
      '└─ one',
      '   two  [Medium]',
      'Empty (0)',
    ].join('\n'))
  })

  it('draws nothing for an empty chart, and leaves an error as an error', () => {
    expect(render('kanban')).toBe('')
    expect(() => render('kanban\n  c[C]\n    a[A] more')).toThrow()
  })
})
