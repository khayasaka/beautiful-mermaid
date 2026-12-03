import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { QUADRANT } from './layout.ts'

// ============================================================================
// Quadrant chart SVG renderer
//
// Draws, in order: the quadrants' fills, the outer border and the dividers,
// the quadrant names, the axis labels (the y-axis's turned a quarter left),
// the title, then the points with their names. As in Mermaid, quadrant 1 is
// filled most strongly and 2, 3 and 4 a little more lightly each, here with
// the accent mixed into the background. A point takes its own fill, outline
// color and width where they are written, and the accent otherwise.
// ============================================================================

export interface PositionedQuadrantText {
  text: string
  /** The anchor point: the text's middle, or its start for anchor 'start'. */
  x: number
  y: number
  anchor: 'start' | 'middle'
  /** Turned a quarter left, so it reads upward (the y-axis labels). */
  rotate?: boolean
}

export interface PositionedQuadrantPoint {
  label: string
  x: number
  y: number
  radius: number
  color?: string
  strokeColor?: string
  strokeWidth?: string
  /** The middle of the point's name. */
  labelX: number
  labelY: number
}

export interface PositionedQuadrant {
  width: number
  height: number
  title?: PositionedQuadrantText
  plot: { x: number; y: number; width: number; height: number }
  /** Quadrants 1-4: top-right, top-left, bottom-left, bottom-right. */
  quadrants: Array<{ x: number; y: number; width: number; height: number; label: PositionedQuadrantText }>
  axisLabels: PositionedQuadrantText[]
  /** In the order they are drawn, the last on top. */
  points: PositionedQuadrantPoint[]
}

/** How much of the accent goes into each quadrant's fill (%), quadrant 1 first. */
const QUADRANT_FILL = [22, 16, 11, 7] as const

const r = (n: number): string => String(Math.round(n * 10) / 10)

function text(t: PositionedQuadrantText, size: number, weight: number, cls: string): string {
  const turn = t.rotate ? ` transform="rotate(-90 ${r(t.x)} ${r(t.y)})"` : ''
  return `<text x="${r(t.x)}" y="${r(t.y)}" text-anchor="${t.anchor}" font-size="${size}" font-weight="${weight}" ` +
    `dy="${TEXT_BASELINE_SHIFT}"${turn} class="${cls}">${escapeXml(t.text)}</text>`
}

export function renderQuadrantSvg(
  positioned: PositionedQuadrant,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const Q = QUADRANT
  const { width, height, plot } = positioned
  const parts: string[] = []

  parts.push(svgOpenTag(width, height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .quadrant-border { fill: none; stroke: var(--_node-stroke); stroke-width: 2; }
  .quadrant-divider { stroke: var(--_node-stroke); stroke-width: 1; }
  .quadrant-label { fill: var(--_text-sec); }
  .quadrant-axis { fill: var(--_text-sec); }
  .quadrant-point-label { fill: var(--_text); }
  .quadrant-title { fill: var(--_text); }
</style>`)

  positioned.quadrants.forEach((q, i) => {
    parts.push(
      `<rect x="${r(q.x)}" y="${r(q.y)}" width="${r(q.width)}" height="${r(q.height)}" ` +
      `fill="color-mix(in srgb, var(--accent, var(--fg)) ${QUADRANT_FILL[i]}%, var(--bg))" class="quadrant-fill"/>`
    )
  })
  const midX = plot.x + plot.width / 2
  const midY = plot.y + plot.height / 2
  parts.push(`<line x1="${r(midX)}" y1="${r(plot.y)}" x2="${r(midX)}" y2="${r(plot.y + plot.height)}" class="quadrant-divider"/>`)
  parts.push(`<line x1="${r(plot.x)}" y1="${r(midY)}" x2="${r(plot.x + plot.width)}" y2="${r(midY)}" class="quadrant-divider"/>`)
  parts.push(`<rect x="${r(plot.x)}" y="${r(plot.y)}" width="${r(plot.width)}" height="${r(plot.height)}" class="quadrant-border"/>`)

  for (const q of positioned.quadrants) {
    if (q.label.text) parts.push(text(q.label, Q.quadrantSize, Q.quadrantWeight, 'quadrant-label'))
  }
  for (const label of positioned.axisLabels) parts.push(text(label, Q.axisSize, Q.axisWeight, 'quadrant-axis'))
  if (positioned.title) parts.push(text(positioned.title, Q.titleSize, Q.titleWeight, 'quadrant-title'))

  for (const p of positioned.points) {
    const fill = p.color ?? 'var(--accent, color-mix(in srgb, var(--fg) 85%, var(--bg)))'
    // As in Mermaid, the outline takes the fill's color and no width unless written
    const stroke = p.strokeColor ?? fill
    const strokeWidth = p.strokeWidth ? parseFloat(p.strokeWidth) : 0
    parts.push(
      `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="${r(p.radius)}" fill="${fill}" stroke="${stroke}" ` +
      `stroke-width="${r(strokeWidth)}" class="quadrant-point"/>`
    )
    parts.push(text({ text: p.label, x: p.labelX, y: p.labelY, anchor: 'middle' }, Q.pointSize, Q.pointWeight, 'quadrant-point-label'))
  }

  parts.push('</svg>')
  return parts.join('\n')
}
