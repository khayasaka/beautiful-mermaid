import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { TREEMAP } from './layout.ts'

// ============================================================================
// Treemap SVG renderer
//
// Draws each color group (see layout.ts) as one <g class="treemap-section"
// data-id="section-N">, so that a section and everything in it can share a
// color, as Mermaid colors each section; a section that holds everything is
// drawn first, outside the groups. Sections come before their children: a
// section is an outline with its name and total in its header band, and a
// leaf is a box with its name and value in its middle. Boxes use the default
// box fill and outline (var(--_node-fill) and var(--_node-stroke)), as
// flowchart nodes do. A classDef's fill, stroke and stroke-width go on the
// node's box, and its color on the node's text.
// ============================================================================

export interface PositionedTreemapText {
  text: string
  /** The anchor point: the text's start, middle or end. */
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  /** The font size, where it is smaller than the usual one to fit. */
  size?: number
}

/** The styles a classDef gives a node, as written. */
export interface TreemapNodeStyle {
  fill?: string
  stroke?: string
  strokeWidth?: string
  color?: string
}

export interface PositionedTreemapNode {
  name: string
  /** A leaf's value, or a section's total. */
  value: number
  /** 1 for the nodes written with the least indentation. */
  depth: number
  /**
   * The color group: the index of the node this one is in on the first level
   * with more than one node, or -1 for a section above that level (which
   * holds everything and takes no color of its own).
   */
  group: number
  isSection: boolean
  x: number
  y: number
  width: number
  height: number
  /** A section's name in its header, or a leaf's name; absent where it does not fit. */
  label?: PositionedTreemapText
  /** A section's total or a leaf's value; absent where it does not fit. */
  valueLabel?: PositionedTreemapText
  style?: TreemapNodeStyle
}

export interface PositionedTreemap {
  width: number
  height: number
  title?: PositionedTreemapText
  /** Each section before its children. */
  nodes: PositionedTreemapNode[]
}

const r = (n: number): string => String(Math.round(n * 10) / 10)

function text(t: PositionedTreemapText, size: number, weight: number, cls: string, color?: string): string {
  // A classDef's color goes in style, as the class's fill in the style block outranks an attribute
  const fill = color ? ` style="fill: ${escapeXml(color)}"` : ''
  return `<text x="${r(t.x)}" y="${r(t.y)}" text-anchor="${t.anchor}" font-size="${t.size ?? size}" font-weight="${weight}" ` +
    `dy="${TEXT_BASELINE_SHIFT}" class="${cls}"${fill}>${escapeXml(t.text)}</text>`
}

/**
 * A node's box. A classDef's fill is drawn at Mermaid's opacity, 0.6 for a
 * section and 0.3 for a leaf, so the text on it stays readable.
 */
function box(n: PositionedTreemapNode, fill: string, stroke: string, strokeWidth: string, cls: string): string {
  const s = n.style
  const opacity = s?.fill ? ` fill-opacity="${n.isSection ? 0.6 : 0.3}"` : ''
  return `<rect x="${r(n.x)}" y="${r(n.y)}" width="${r(n.width)}" height="${r(n.height)}" rx="2" ` +
    `fill="${escapeXml(s?.fill ?? fill)}"${opacity} stroke="${escapeXml(s?.stroke ?? stroke)}" ` +
    `stroke-width="${escapeXml(s?.strokeWidth ? String(parseFloat(s.strokeWidth)) : strokeWidth)}" class="${cls}"/>`
}

function drawNode(n: PositionedTreemapNode, parts: string[]): void {
  const T = TREEMAP
  const color = n.style?.color
  if (n.isSection) {
    parts.push(box(n, 'none', 'var(--_node-stroke)', '1', 'treemap-section-box'))
    if (n.label) parts.push(text(n.label, T.headerSize, T.headerWeight, 'treemap-header', color))
    if (n.valueLabel) parts.push(text(n.valueLabel, T.headerValueSize, T.headerValueWeight, 'treemap-total', color))
  } else {
    parts.push(box(n, 'var(--_node-fill)', 'var(--_node-stroke)', '1', 'treemap-leaf'))
    if (n.label) parts.push(text(n.label, T.labelSize, T.labelWeight, 'treemap-label', color))
    if (n.valueLabel) parts.push(text(n.valueLabel, T.valueSize, T.valueWeight, 'treemap-value', color))
  }
}

export function renderTreemapSvg(
  positioned: PositionedTreemap,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const T = TREEMAP
  const parts: string[] = []

  parts.push(svgOpenTag(positioned.width, positioned.height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .treemap-title { fill: var(--_text); }
  .treemap-header { fill: var(--_text); }
  .treemap-total { fill: var(--_text-sec); }
  .treemap-label { fill: var(--_text); }
  .treemap-value { fill: var(--_text-sec); }
</style>`)

  if (positioned.title) parts.push(text(positioned.title, T.titleSize, T.titleWeight, 'treemap-title'))

  // The sections above the first level with more than one node, outside any group
  for (const n of positioned.nodes.filter(node => node.group < 0)) drawNode(n, parts)
  const groups = [...new Set(positioned.nodes.map(n => n.group).filter(group => group >= 0))]
  for (const group of groups) {
    parts.push(`<g class="treemap-section" data-id="section-${group}">`)
    for (const n of positioned.nodes.filter(node => node.group === group)) drawNode(n, parts)
    parts.push('</g>')
  }

  parts.push('</svg>')
  return parts.join('\n')
}
