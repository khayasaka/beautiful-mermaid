import { describe, it, expect } from 'bun:test'
import { parseKanbanDiagram } from '../kanban/parser.ts'

// The parser needs the indentation, so the lines are passed as written
const parse = (text: string) => parseKanbanDiagram(text.split('\n'))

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

describe('parseKanbanDiagram', () => {
  it('parses the first example from the Mermaid docs', () => {
    expect(parse(`kanban
  column1[Column Title]
    task1[Task Description]`)).toEqual({
      columns: [{ id: 'column1', text: 'Column Title', cards: [{ id: 'task1', text: 'Task Description' }] }],
    })
  })

  it('parses the metadata example, with the columns at the left edge', () => {
    expect(parse(`kanban
todo[Todo]
  id3[Update Database Function]@{ ticket: MC-2037, assigned: 'knsv', priority: 'High' }`).columns).toEqual([
      {
        id: 'todo',
        text: 'Todo',
        cards: [{ id: 'id3', text: 'Update Database Function', ticket: 'MC-2037', assigned: 'knsv', priority: 'High' }],
      },
    ])
  })

  it('parses the full example: ids alone, text alone, metadata and a blank line', () => {
    const { columns } = parse(FULL)
    expect(columns.map(c => [c.id, c.text, c.cards.length])).toEqual([
      ['Todo', 'Todo', 2],
      ['In progress', 'In progress', 1],
      ['id9', 'Ready for deploy', 1],
      ['id10', 'Ready for test', 2],
      ['id11', 'Done', 3],
      ['id12', "Can't reproduce", 1],
    ])
    expect(columns[0]!.cards[0]).toEqual({ id: 'Create Documentation', text: 'Create Documentation' })
    expect(columns[3]!.cards).toEqual([
      { id: 'id4', text: 'Create parsing tests', ticket: 'MC-2038', assigned: 'K.Sveidqvist', priority: 'High' },
      { id: 'id66', text: 'last item', priority: 'Very Low', assigned: 'knsv' },
    ])
    expect(columns[4]!.cards[2]).toEqual({ id: 'id3', text: 'Update DB function', ticket: 'MC-2037', assigned: 'knsv', priority: 'High' })
  })

  it('puts every node indented differently from the columns into the last column', () => {
    const { columns } = parse(`kanban
  A
      deep[Deep]
    shallower[Shallower]
  B`)
    expect(columns.map(c => [c.text, c.cards.map(card => card.text)])).toEqual([
      ['A', ['Deep', 'Shallower']],
      ['B', []],
    ])
  })

  it('reads the keyword in any case and an empty chart', () => {
    expect(parse('KANBAN\n  todo[Todo]').columns).toHaveLength(1)
    expect(parse('kanban').columns).toEqual([])
  })

  it('reads every shape of brackets, keeping only the text', () => {
    const texts = parse(`kanban
c[Col]
  a(round)
  b((circle))
  d{{hexagon}}
  e)cloud(
  f))bang((
  g(-cloud-)
  h["quoted ] text"]
  i["\`**markdown**\`"]
  j@{ assigned: me }`).columns[0]!.cards.map(card => card.text)
    // (-…-) keeps the - before its closing ), as Mermaid's lexer reads it
    expect(texts).toEqual(['round', 'circle', 'hexagon', 'cloud', 'bang', 'cloud-', 'quoted ] text', '**markdown**', 'j'])
  })

  it('reads metadata over several lines, with quotes, numbers and a label', () => {
    const card = parse(`kanban
c[Col]
  a[Old text]@{
    label: "New, text"
    ticket: 2038
    assigned: 'O''Brien' # a comment
    priority: Low
  }`).columns[0]!.cards[0]
    expect(card).toEqual({ id: 'a', text: 'New, text', ticket: '2038', assigned: "O'Brien", priority: 'Low' })
  })

  it('drops metadata Mermaid drops as empty, and keeps a comma inside quotes', () => {
    const card = parse(`kanban
c[Col]
  a[A]@{ ticket: 0, assigned: 'Smith, J', priority: null }`).columns[0]!.cards[0]
    expect(card).toEqual({ id: 'a', text: 'A', assigned: 'Smith, J' })
  })

  it('reads :::class and ::icon() lines and draws neither', () => {
    expect(parse(`kanban
c[Col]
  :::urgent
  a[A]
  ::icon(fa fa-book)`).columns).toEqual([{ id: 'c', text: 'Col', cards: [{ id: 'a', text: 'A' }] }])
  })

  it('ignores trailing spaces, lines of spaces and comments after a node', () => {
    expect(parse('kanban  \n  todo[Todo]   \n   \n    a[A] %% note\n    b %% note\n  %% comment').columns).toEqual([
      { id: 'todo', text: 'Todo', cards: [{ id: 'a', text: 'A' }, { id: 'b', text: 'b' }] },
    ])
  })

  it('fails where Mermaid fails', () => {
    // A node indented less than the columns
    expect(() => parse('kanban\n  todo[Todo]\n    a[A]\n b[B]')).toThrow(/indented less/)
    // An id that starts with the keyword
    expect(() => parse('kanban\n  kanbanBoard[Board]')).toThrow(/kanban/)
    // Empty brackets, unclosed brackets, a lone }
    expect(() => parse('kanban\n  a[]')).toThrow()
    expect(() => parse('kanban\n  a[A')).toThrow()
    expect(() => parse('kanban\n  a{A}')).toThrow()
    // Text after a node, and a second node on the line
    expect(() => parse('kanban\n  a[A] more')).toThrow(/follows/)
    expect(() => parse('kanban\n  a[A][B]')).toThrow(/follows/)
    // Unclosed metadata, a key given twice, a ^ outside quotes, a shape in capitals
    expect(() => parse('kanban\n  c[C]\n    a[A]@{ assigned: x')).toThrow(/not closed/)
    expect(() => parse("kanban\n  c[C]\n    a[A]@{ assigned: x, assigned: y }")).toThrow(/twice/)
    expect(() => parse('kanban\n  c[C]\n    a[A]@{ ticket: a^b }')).toThrow(/\^/)
    expect(() => parse('kanban\n  c[C]\n    a[A]@{ shape: kanbanItem }')).toThrow(/shape/)
    // A decoration before any node, and a missing header
    expect(() => parse('kanban\n  :::urgent')).toThrow(/decoration/)
    expect(() => parse('graph TD\n  A --> B')).toThrow(/kanban/)
  })
})
