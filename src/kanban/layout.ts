import type { KanbanCard, KanbanChart } from './types.ts'
import type { PositionedKanban, PositionedKanbanCard, PositionedKanbanColumn, PositionedKanbanText } from './renderer.ts'
import type { RenderOptions } from '../types.ts'
import { measureTextWidth, LINE_HEIGHT_RATIO } from '../text-metrics.ts'
import { wrapLines } from './wrap.ts'

// ============================================================================
// Kanban layout
//
// Follows Mermaid's kanbanRenderer.ts and kanbanItem.ts: columns of one
// width stand side by side, each with its name at the top and its cards
// stacked under it, as tall as its cards make it. A card holds its text,
// wrapped to the card's width with Japanese line breaking rules (wrap.ts)
// and set at the left, and below it the ticket
// at the left and the person assigned at the right. A card with a priority
// Mermaid colors has a bar of that color along its left side.
//
// Unlike Mermaid, the gaps between columns and between cards are a little
// wider (10px and 6px, where Mermaid has 5px), and a column's name too long
// for it is shortened with an ellipsis. Markdown in a text (** * ~~) is
// written as plain text, its markers dropped, and <br> breaks the line.
// ============================================================================

export const KANBAN = {
  padding: 16,
  columnWidth: 200,
  columnGap: 10,
  /** The band at a column's top for its name. */
  headerHeight: 32,
  headerSize: 13,
  headerWeight: 600,
  /** Space between a column's sides and its cards, and below its last card. */
  columnInset: 8,
  /** The least height of a column, as in Mermaid. */
  minColumnHeight: 50,
  cardGap: 6,
  cardPadX: 10,
  cardPadY: 8,
  textSize: 13,
  textWeight: 400,
  metaSize: 11,
  metaWeight: 400,
  /** Space between a card's text and its ticket and person assigned. */
  metaGap: 4,
  /** The width of a priority's bar. */
  priorityWidth: 4,
} as const

/** The bar colors of the priorities Mermaid colors ('Medium' and any other get no bar). */
export const PRIORITY_COLORS: Record<string, string> = {
  'Very High': '#e5484d',
  High: '#f76b15',
  Low: '#3e63dd',
  'Very Low': '#8da4ef',
}

/** A text as it is drawn: <br> as a line break, markdown markers dropped. */
export function plainText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(?<!\*)\*([^\s*](?:[^*]*[^\s*])?)\*(?!\*)/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
}

/** Shortens a text with an ellipsis until it fits the width; '' when not even one letter fits. */
function fit(text: string, width: number, fontSize: number, fontWeight: number): string {
  if (measureTextWidth(text, fontSize, fontWeight) <= width) return text
  const letters = [...text]
  for (let n = letters.length - 1; n > 0; n--) {
    const shortened = letters.slice(0, n).join('').trimEnd() + '…'
    if (measureTextWidth(shortened, fontSize, fontWeight) <= width) return shortened
  }
  return ''
}

/**
 * Wraps a text to lines no wider than `width` in the font size and weight given (see wrap.ts).
 *
 * wrapLines adds up the widths of a line's words and letters, so each is given by its advance, the
 * room it takes before the next one: the width of the piece twice over less its width once. A width
 * from measureTextWidth carries padding, and one measured (`measureText` in mermaid-tint) runs to the
 * last drawn pixel, short of the space after the glyph; both counted for every letter of a Japanese
 * line, measured letter by letter, so lines broke early or ran past the card. The difference cancels
 * the padding and keeps the space, and for an estimate it is the estimate without the padding.
 * A space draws nothing, so its advance is taken between two letters.
 */
export function wrapText(text: string, width: number, fontSize: number, fontWeight: number): string[] {
  const measure = (s: string) => measureTextWidth(s, fontSize, fontWeight)
  const advance = (s: string) => (/^\s+$/.test(s) ? measure(`x${s}x`) - measure('xx') : measure(s + s) - measure(s))
  return wrapLines(text, width, advance)
}

function layoutCard(card: KanbanCard, x: number, y: number, width: number): PositionedKanbanCard {
  const K = KANBAN
  const inner = width - K.cardPadX * 2
  const lineHeight = K.textSize * LINE_HEIGHT_RATIO
  const lines = wrapText(plainText(card.text), inner, K.textSize, K.textWeight)
  const textTop = y + K.cardPadY
  let height = K.cardPadY * 2 + lines.length * lineHeight

  const positioned: PositionedKanbanCard = {
    x, y, width, height: 0,
    lines,
    textX: x + K.cardPadX,
    // The middle of the first line
    textY: textTop + lineHeight / 2,
    lineHeight,
  }

  if (card.ticket || card.assigned) {
    const metaY = textTop + lines.length * lineHeight + K.metaGap + (K.metaSize * LINE_HEIGHT_RATIO) / 2
    height += K.metaGap + K.metaSize * LINE_HEIGHT_RATIO
    // The person assigned takes at most half the row where both do not fit; the ticket the rest
    const gap = 8
    const assignedW = card.assigned ? measureTextWidth(card.assigned, K.metaSize, K.metaWeight) : 0
    const ticketW = card.ticket ? measureTextWidth(card.ticket, K.metaSize, K.metaWeight) : 0
    const bothFit = assignedW + ticketW + (card.ticket && card.assigned ? gap : 0) <= inner
    const assignedRoom = bothFit || !card.ticket ? inner : Math.max(inner / 2, inner - ticketW - gap)
    const assigned = card.assigned ? fit(card.assigned, assignedRoom, K.metaSize, K.metaWeight) : ''
    if (assigned) positioned.assigned = { text: assigned, x: x + width - K.cardPadX, y: metaY, anchor: 'end' }
    const ticketRoom = assigned ? inner - measureTextWidth(assigned, K.metaSize, K.metaWeight) - gap : inner
    const ticket = card.ticket ? fit(card.ticket, ticketRoom, K.metaSize, K.metaWeight) : ''
    if (ticket) positioned.ticket = { text: ticket, x: x + K.cardPadX, y: metaY, anchor: 'start' }
  }

  positioned.height = height
  const color = card.priority ? PRIORITY_COLORS[card.priority] : undefined
  if (color) positioned.priorityColor = color
  return positioned
}

export function layoutKanbanDiagram(chart: KanbanChart, _options: RenderOptions = {}): PositionedKanban {
  const K = KANBAN
  const top = K.padding
  const cardWidth = K.columnWidth - K.columnInset * 2

  const columns: PositionedKanbanColumn[] = chart.columns.map((column, index) => {
    const x = K.padding + index * (K.columnWidth + K.columnGap)
    const name = fit(plainText(column.text).replace(/\n/g, ' '), K.columnWidth - K.columnInset * 2, K.headerSize, K.headerWeight)
    const title: PositionedKanbanText | undefined = name
      ? { text: name, x: x + K.columnWidth / 2, y: top + K.headerHeight / 2, anchor: 'middle' }
      : undefined

    const cards: PositionedKanbanCard[] = []
    let y = top + K.headerHeight
    for (const card of column.cards) {
      const positioned = layoutCard(card, x + K.columnInset, y, cardWidth)
      cards.push(positioned)
      y += positioned.height + K.cardGap
    }
    // Below the last card, the column's inset; a column without cards keeps Mermaid's least height
    const bottom = cards.length > 0 ? y - K.cardGap + K.columnInset : y
    const height = Math.max(K.minColumnHeight, bottom - top)
    return { index, x, y: top, width: K.columnWidth, height, ...(title ? { title } : {}), cards }
  })

  const n = columns.length
  const width = K.padding * 2 + (n > 0 ? n * K.columnWidth + (n - 1) * K.columnGap : 0)
  const height = K.padding * 2 + Math.max(0, ...columns.map(c => c.height))
  return { width, height, columns }
}
