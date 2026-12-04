import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { RADAR } from './layout.ts'

// ============================================================================
// Radar SVG renderer
//
// Draws the graticule and the axes in the line color, then each curve as a
// closed curve through its points (Mermaid's Catmull-Rom spline, tension
// 0.17) or, with a polygon graticule, as a polygon, then the axis labels and
// the legend.
//
// Each curve, and its legend swatch, is a <g class="radar-curve"
// data-id="curve-N"> drawn in the default box fill and outline
// (var(--_node-fill) and var(--_node-stroke)), so that a caller that colors
// boxes by group, as mermaid-tint's box colors do, gives each curve a color
// of its own, as Mermaid gives each its cScale color. The fill is half
// transparent, as such a caller writes it opaque, so curves under it show.
// ============================================================================

export interface RadarPoint {
  x: number
  y: number
}

export interface PositionedRadarText {
  text: string
  /** The anchor point: the text's start, middle or end, at its middle height. */
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
}

export interface PositionedRadarCurve {
  /** The curve's place among the curves as written, which picks its color. */
  index: number
  label: string
  /** One point per axis, in the axes' order. */
  points: RadarPoint[]
}

export interface PositionedRadar {
  width: number
  height: number
  center: RadarPoint
  graticule: 'circle' | 'polygon'
  /** The rings: their radii for circles, their corners for polygons. */
  rings: number[] | RadarPoint[][]
  axes: Array<{ end: RadarPoint; label: PositionedRadarText }>
  curves: PositionedRadarCurve[]
  /** One row per curve; x is the left of the swatch, y the row's middle. */
  legend: Array<{ index: number; label: string; x: number; y: number }>
  title?: PositionedRadarText
}

/** The fill opacity of a curve, so the curves under it show. */
const CURVE_FILL_OPACITY = 0.5

const r = (n: number): string => String(Math.round(n * 10) / 10)

/** A closed curve through the points, as Mermaid's closedRoundCurve draws it. */
export function closedRoundCurve(points: RadarPoint[], tension = 0.17): string {
  const n = points.length
  let d = `M${r(points[0]!.x)},${r(points[0]!.y)}`
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!
    const p1 = points[i]!
    const p2 = points[(i + 1) % n]!
    const p3 = points[(i + 2) % n]!
    const c1 = { x: p1.x + (p2.x - p0.x) * tension, y: p1.y + (p2.y - p0.y) * tension }
    const c2 = { x: p2.x - (p3.x - p1.x) * tension, y: p2.y - (p3.y - p1.y) * tension }
    d += ` C${r(c1.x)},${r(c1.y)} ${r(c2.x)},${r(c2.y)} ${r(p2.x)},${r(p2.y)}`
  }
  return `${d} Z`
}

const pointList = (points: RadarPoint[]): string => points.map(p => `${r(p.x)},${r(p.y)}`).join(' ')

function text(t: PositionedRadarText, size: number, weight: number, cls: string): string {
  return `<text x="${r(t.x)}" y="${r(t.y)}" text-anchor="${t.anchor}" font-size="${size}" font-weight="${weight}" ` +
    `dy="${TEXT_BASELINE_SHIFT}" class="${cls}">${escapeXml(t.text)}</text>`
}

export function renderRadarSvg(
  positioned: PositionedRadar,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const R = RADAR
  const parts: string[] = []
  const { center } = positioned

  parts.push(svgOpenTag(positioned.width, positioned.height, colors, transparent))
  parts.push(buildStyleBlock(font, false))

  parts.push(`<style>
  .radar-ring { fill: none; stroke: var(--_inner-stroke); stroke-width: 1; }
  .radar-axis { stroke: var(--_line); stroke-width: 1; }
  .radar-label { fill: var(--_text); }
  .radar-legend { fill: var(--_text); }
  .radar-title { fill: var(--_text); }
</style>`)

  if (positioned.title) parts.push(text(positioned.title, R.titleSize, R.titleWeight, 'radar-title'))

  for (const ring of positioned.rings) {
    if (typeof ring === 'number') {
      parts.push(`<circle cx="${r(center.x)}" cy="${r(center.y)}" r="${r(ring)}" class="radar-ring"/>`)
    } else if (ring.length > 0) {
      parts.push(`<polygon points="${pointList(ring)}" class="radar-ring"/>`)
    }
  }
  for (const axis of positioned.axes) {
    parts.push(`<line x1="${r(center.x)}" y1="${r(center.y)}" x2="${r(axis.end.x)}" y2="${r(axis.end.y)}" class="radar-axis"/>`)
  }
  const paint = 'fill="var(--_node-fill)" stroke="var(--_node-stroke)"'
  const shapeOf = (curve: PositionedRadarCurve): string => positioned.graticule === 'polygon'
    ? `<polygon points="${pointList(curve.points)}"`
    : `<path d="${closedRoundCurve(curve.points)}"`
  // All the fills first, then all the outlines over them, so no fill dims an outline under it
  for (const curve of positioned.curves) {
    parts.push(`<g class="radar-curve" data-id="curve-${curve.index}">`)
    parts.push(`${shapeOf(curve)} fill="var(--_node-fill)" fill-opacity="${CURVE_FILL_OPACITY}" stroke="none" class="radar-fill"/>`)
    parts.push('</g>')
  }
  for (const curve of positioned.curves) {
    parts.push(`<g class="radar-curve" data-id="curve-${curve.index}">`)
    parts.push(`${shapeOf(curve)} fill="none" stroke="var(--_node-stroke)" stroke-width="2" stroke-linejoin="round" class="radar-line"/>`)
    parts.push('</g>')
  }
  for (const axis of positioned.axes) parts.push(text(axis.label, R.labelSize, R.labelWeight, 'radar-label'))

  for (const item of positioned.legend) {
    // The swatch shares its curve's group id, so it takes the curve's color
    parts.push(`<g class="radar-curve" data-id="curve-${item.index}">`)
    parts.push(`<rect x="${r(item.x)}" y="${r(item.y - R.legendSwatch / 2)}" width="${R.legendSwatch}" height="${R.legendSwatch}" rx="2" ` +
      `${paint} stroke-width="2" class="radar-swatch"/>`)
    parts.push('</g>')
    parts.push(text({ text: item.label, x: item.x + R.legendSwatch + R.legendSwatchGap, y: item.y, anchor: 'start' },
      R.legendSize, R.legendWeight, 'radar-legend'))
  }

  parts.push('</svg>')
  return parts.join('\n')
}
