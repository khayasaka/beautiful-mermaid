import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { KANBAN } from './layout.ts'

// ============================================================================
// Kanban SVG renderer
//
// Draws each column as one <g class="kanban-column" data-id="column-N">, so
// that a column and its cards can share a color, as Mermaid colors each
// column. A column is a box in the default box fill and outline
// (var(--_node-fill) and var(--_node-stroke)) with its name at the top; a
// card is a box in the background color with the default outline, so it
// stands out from its column, its text at the left, its ticket and person
// assigned on a smaller line below, and its priority's bar along its left.
// ============================================================================

export interface PositionedKanbanText {
  text: string
  /** The anchor point: the text's start, middle or end. */
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
}

export interface PositionedKanbanCard {
  x: number
  y: number
  width: number
  height: number
  /** The card's text, wrapped. */
  lines: string[]
  /** The left of the text and the middle of its first line. */
  textX: number
  textY: number
  lineHeight: number
  ticket?: PositionedKanbanText
  assigned?: PositionedKanbanText
  /** The color of the bar along the left side, for a priority Mermaid colors. */
  priorityColor?: string
}

export interface PositionedKanbanColumn {
  /** The column's place, from 0 at the left. */
  index: number
  x: number
  y: number
  width: number
  height: number
  /** The column's name; absent where not even one letter fits. */
  title?: PositionedKanbanText
  cards: PositionedKanbanCard[]
}

export interface PositionedKanban {
  width: number
  height: number
  columns: PositionedKanbanColumn[]
}

const r = (n: number): string => String(Math.round(n * 10) / 10)

function text(t: PositionedKanbanText, size: number, weight: number, cls: string): string {
  return `<text x="${r(t.x)}" y="${r(t.y)}" text-anchor="${t.anchor}" font-size="${size}" font-weight="${weight}" ` +
    `dy="${TEXT_BASELINE_SHIFT}" class="${cls}">${escapeXml(t.text)}</text>`
}

function drawCard(card: PositionedKanbanCard, parts: string[]): void {
  const K = KANBAN
  parts.push(`<rect x="${r(card.x)}" y="${r(card.y)}" width="${r(card.width)}" height="${r(card.height)}" rx="5" ` +
    `fill="var(--bg)" stroke="var(--_node-stroke)" stroke-width="1" class="kanban-card"/>`)
  if (card.priorityColor) {
    // Inside the left side, clear of the rounded corners, as Mermaid draws it
    parts.push(`<line x1="${r(card.x + 2)}" y1="${r(card.y + 2)}" x2="${r(card.x + 2)}" y2="${r(card.y + card.height - 2)}" ` +
      `stroke="${escapeXml(card.priorityColor)}" stroke-width="${K.priorityWidth}" class="kanban-priority"/>`)
  }
  const tspans = card.lines.map((line, i) =>
    `<tspan x="${r(card.textX)}" y="${r(card.textY + i * card.lineHeight)}" dy="${TEXT_BASELINE_SHIFT}">${escapeXml(line)}</tspan>`,
  ).join('')
  parts.push(`<text font-size="${K.textSize}" font-weight="${K.textWeight}" class="kanban-text">${tspans}</text>`)
  if (card.ticket) parts.push(text(card.ticket, K.metaSize, K.metaWeight, 'kanban-ticket'))
  if (card.assigned) parts.push(text(card.assigned, K.metaSize, K.metaWeight, 'kanban-assigned'))
}

export function renderKanbanSvg(
  positioned: PositionedKanban,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const K = KANBAN
  const parts: string[] = []

  parts.push(svgOpenTag(positioned.width, positioned.height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .kanban-header { fill: var(--_text); }
  .kanban-text { fill: var(--_text); }
  .kanban-ticket { fill: var(--_text-sec); }
  .kanban-assigned { fill: var(--_text-sec); }
</style>`)

  for (const column of positioned.columns) {
    parts.push(`<g class="kanban-column" data-id="column-${column.index}">`)
    parts.push(`<rect x="${r(column.x)}" y="${r(column.y)}" width="${r(column.width)}" height="${r(column.height)}" rx="5" ` +
      `fill="var(--_node-fill)" stroke="var(--_node-stroke)" stroke-width="1" class="kanban-column-box"/>`)
    if (column.title) parts.push(text(column.title, K.headerSize, K.headerWeight, 'kanban-header'))
    for (const card of column.cards) drawCard(card, parts)
    parts.push('</g>')
  }

  parts.push('</svg>')
  return parts.join('\n')
}
