import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseKanbanDiagram } from '../kanban/parser.ts'
import { KANBAN, layoutKanbanDiagram, plainText, wrapText } from '../kanban/layout.ts'
import { measureTextWidth, withTextMeasurer } from '../text-metrics.ts'

const BOARD = `kanban
  todo[Todo]
    a[Write the docs]@{ ticket: MC-1, assigned: 'knsv', priority: 'High' }
    b[Fix the build]
  doing[In progress]
    c[Create renderer so that it works in all cases. We also add some extra text here for testing purposes.]@{ priority: 'Very High' }
  done[Done]`

const layout = (text: string) => layoutKanbanDiagram(parseKanbanDiagram(text.split('\n')))

describe('kanban – SVG rendering', () => {
  it('renders each column as a group with its name, cards, ticket and person assigned', async () => {
    const svg = await renderMermaid(BOARD)
    expect(svg).toContain('<svg')
    for (let i = 0; i < 3; i++) expect(svg).toContain(`<g class="kanban-column" data-id="column-${i}">`)
    expect(svg).toContain('>Todo<')
    expect(svg).toContain('>In progress<')
    expect(svg).toContain('>Write the docs<')
    expect(svg).toContain('>MC-1<')
    expect(svg).toContain('>knsv<')
    // The column takes the default box fill, so box colors can tint it; a card only its outline
    expect(svg).toContain('fill="var(--_node-fill)" stroke="var(--_node-stroke)"')
    expect(svg).toContain('fill="var(--bg)" stroke="var(--_node-stroke)"')
  })

  it('draws a bar in the priority\'s color, and none for Medium or an unknown priority', async () => {
    const svg = await renderMermaid(BOARD)
    expect(svg).toContain('stroke="#f76b15"')
    expect(svg).toContain('stroke="#e5484d"')
    expect((svg.match(/class="kanban-priority"/g) ?? []).length).toBe(2)
    const plain = await renderMermaid(`kanban
  c[C]
    a[A]@{ priority: 'Medium' }
    b[B]@{ priority: 'Urgent' }`)
    expect(plain).not.toContain('kanban-priority')
  })

  it('reads the keyword in any case, and renders an empty chart', async () => {
    expect(await renderMermaid('KANBAN\n  c[Col]')).toContain('>Col<')
    const svg = await renderMermaid('kanban')
    expect(svg).toContain('<svg')
    expect(svg).not.toContain('NaN')
  })

  it('leaves a chart Mermaid rejects as an error', async () => {
    await expect(renderMermaid('kanban\n  c[C]\n    a[A] more')).rejects.toThrow()
  })
})

describe('kanban – layout', () => {
  it('stands the columns side by side, each as tall as its cards make it', () => {
    const { columns, width, height } = layout(BOARD)
    expect(columns.map(c => c.x)).toEqual([16, 226, 436])
    expect(width).toBe(16 * 2 + 3 * 200 + 2 * 10)
    // A column without cards keeps Mermaid's least height; the chart is as tall as the tallest column
    expect(columns[2]!.height).toBe(KANBAN.minColumnHeight)
    expect(columns[0]!.height).not.toBe(columns[1]!.height)
    expect(height).toBe(16 * 2 + Math.max(...columns.map(c => c.height)))
  })

  it('stacks the cards in a column, each inside it', () => {
    const [todo] = layout(BOARD).columns
    const [first, second] = todo!.cards
    expect(second!.y).toBe(first!.y + first!.height + KANBAN.cardGap)
    expect(first!.x).toBe(todo!.x + KANBAN.columnInset)
    expect(second!.y + second!.height + KANBAN.columnInset).toBe(todo!.y + todo!.height)
  })

  it('wraps a card\'s text to the card\'s width, and puts the ticket left and the person right', () => {
    const [, doing] = layout(BOARD).columns
    const card = doing!.cards[0]!
    const inner = card.width - KANBAN.cardPadX * 2
    expect(card.lines.length).toBeGreaterThan(2)
    for (const line of card.lines) expect(measureTextWidth(line, KANBAN.textSize, KANBAN.textWeight)).toBeLessThanOrEqual(inner + 1)
    const [todo] = layout(BOARD).columns
    const meta = todo!.cards[0]!
    expect(meta.ticket!.anchor).toBe('start')
    expect(meta.assigned!.anchor).toBe('end')
    expect(meta.ticket!.y).toBe(meta.assigned!.y)
  })

  it('wraps CJK text between letters, and breaks a word wider than a line', () => {
    const text = '配置と SVG。日本語の長い本文が、カードの幅で折り返される'
    const lines = wrapText(text, 80, 13, 400)
    expect(lines.length).toBeGreaterThan(2)
    // No letter is lost; the one space may go at a line break
    expect(lines.join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''))
    for (const line of lines) expect(measureTextWidth(line, 13, 400)).toBeLessThanOrEqual(81)
    const broken = wrapText('Supercalifragilisticexpialidocious', 60, 13, 400)
    expect(broken.length).toBeGreaterThan(1)
    expect(broken.join('')).toBe('Supercalifragilisticexpialidocious')
  })

  it('keeps on one line a CJK text whose width fits, its letters\' padding not added up', () => {
    // Measured letter by letter with measureTextWidth's padding on each, the line came out
    // wider than the whole text and broke early, leaving the last letter alone
    const text = 'Mozkey を 1.2.0 に上げる'
    expect(wrapText(text, measureTextWidth(text, 13, 400), 13, 400)).toEqual([text])
  })

  it('wraps by advances where widths are measured to the last drawn pixel', () => {
    // As mermaid-tint measures: each letter 13px apart, its glyph 1px short of the next
    const inkWidth = (text: string) => 13 * [...text].length - 1
    const lines = withTextMeasurer(inkWidth, () => wrapText('あ'.repeat(13), 164, 13, 400))
    // Twelve letters take 156px of the 164px; summed by drawn widths they ran past it
    // (12 × 12px plus padding) or fell short of it, by letters
    expect(lines).toEqual(['あ'.repeat(12), 'あ'])
  })

  it('drops markdown markers and breaks lines at <br>', () => {
    expect(plainText('**bold** and *italic* and ~~gone~~<br/>next')).toBe('bold and italic and gone\nnext')
  })
})
