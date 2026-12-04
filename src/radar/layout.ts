import type { RadarChart } from './types.ts'
import type { PositionedRadar, PositionedRadarCurve, PositionedRadarText, RadarPoint } from './renderer.ts'
import type { RenderOptions } from '../types.ts'
import { measureTextWidth } from '../text-metrics.ts'

// ============================================================================
// Radar layout
//
// Follows Mermaid's radar renderer.ts: the axes run from the center, the
// first straight up and the rest clockwise at equal angles, each with its
// label just past the rim, anchored away from the center. The graticule is
// `ticks` evenly spaced circles, or polygons through the axes. Each curve's
// values are clipped to min..max and placed along the axes in proportion;
// max is the largest value of the curves where not given. A curve with a
// different number of values than axes is left out, as in Mermaid.
//
// Unlike Mermaid, which draws in a fixed 600×600 frame with its legend in
// the top right corner over the chart, the frame grows to the axis labels
// as measured, so none is cut off, and the legend stands to the right of
// the chart. A chart whose max is not above its min draws its curves at
// the center, where Mermaid would divide by zero.
// ============================================================================

export const RADAR = {
  padding: 16,
  radius: 150,
  titleSize: 18,
  titleWeight: 600,
  titlePad: 10,
  labelSize: 13,
  labelWeight: 500,
  /** The labels' distance from the center, as a share of the radius, and a little more (Mermaid's axisLabelFactor and pad). */
  labelFactor: 1.05,
  labelPad: 4,
  legendGap: 24,
  legendRow: 20,
  legendSwatch: 12,
  legendSwatchGap: 6,
  legendSize: 13,
  legendWeight: 400,
} as const

/** The angle of the axis at `index` of `count`: the first straight up, the rest clockwise. */
function angleOf(index: number, count: number): number {
  return (2 * Math.PI * index) / count - Math.PI / 2
}

export function layoutRadarDiagram(chart: RadarChart, _options: RenderOptions = {}): PositionedRadar {
  const R = RADAR
  const { axes, curves, options } = chart
  const n = axes.length
  // Widened to number, as the frame's bounds start from it and grow
  const radius: number = R.radius
  const lineHeight: number = R.labelSize

  // Laid out around a center at (0, 0), then moved so everything sits inside the frame
  const ringRadii = Array.from({ length: Math.max(0, Math.ceil(options.ticks)) }, (_, i) => (radius * (i + 1)) / options.ticks)
  const rings: RadarPoint[][] | number[] = options.graticule === 'polygon'
    ? ringRadii.map(r => axes.map((_, j) => ({ x: r * Math.cos(angleOf(j, n)), y: r * Math.sin(angleOf(j, n)) })))
    : ringRadii

  let minX = -radius
  let maxX = radius
  let minY = -radius
  let maxY = radius

  const axisLines = axes.map((axis, i) => {
    const a = angleOf(i, n)
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    const end = { x: radius * cos, y: radius * sin }
    const at = radius * R.labelFactor + R.labelPad
    const x = at * cos
    // Below the center a label hangs from its point, above it sits on it, beside it is centered on it
    const y = at * sin + (sin > 0.01 ? lineHeight / 2 : sin < -0.01 ? -lineHeight / 2 : 0)
    const anchor: PositionedRadarText['anchor'] = cos > 0.01 ? 'start' : cos < -0.01 ? 'end' : 'middle'
    const width = measureTextWidth(axis.label, R.labelSize, R.labelWeight)
    const left = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2
    minX = Math.min(minX, left)
    maxX = Math.max(maxX, left + width)
    minY = Math.min(minY, y - lineHeight / 2)
    maxY = Math.max(maxY, y + lineHeight / 2)
    return { end, label: { text: axis.label, x, y, anchor } }
  })

  // The value at the rim: max where given, else the largest value of the curves
  const allValues = curves.flatMap(c => c.values)
  const max = options.max ?? (allValues.length > 0 ? Math.max(...allValues) : options.min)
  const min = options.min
  const scale = (value: number): number => {
    if (max <= min) return 0
    const clipped = Math.min(Math.max(value, min), max)
    return (radius * (clipped - min)) / (max - min)
  }

  const positionedCurves: PositionedRadarCurve[] = []
  curves.forEach((curve, index) => {
    // A curve without a value for each axis is left out, as in Mermaid
    if (n === 0 || curve.values.length !== n) return
    const points = curve.values.map((v, i) => {
      const r = scale(v)
      return { x: r * Math.cos(angleOf(i, n)), y: r * Math.sin(angleOf(i, n)) }
    })
    positionedCurves.push({ index, label: curve.label, points })
  })

  // The legend: one row per curve, to the right of the chart, from its top
  const legendRows = options.showLegend ? curves : []
  const legendX = maxX + R.legendGap
  const legendTop = minY
  const legendWidth = legendRows.length > 0
    ? R.legendSwatch + R.legendSwatchGap + Math.max(...legendRows.map(c => measureTextWidth(c.label, R.legendSize, R.legendWeight)))
    : 0
  if (legendRows.length > 0) {
    maxX = legendX + legendWidth
    maxY = Math.max(maxY, legendTop + legendRows.length * R.legendRow)
  }

  // Move everything so the frame's top left is at the padding, below the title
  const titleSpace = chart.title ? R.titleSize + R.titlePad * 2 : 0
  const dx = R.padding - minX
  const dy = R.padding + titleSpace - minY
  const move = (p: RadarPoint): RadarPoint => ({ x: p.x + dx, y: p.y + dy })

  const width = maxX - minX + R.padding * 2
  const height = maxY - minY + R.padding * 2 + titleSpace
  return {
    width,
    height,
    center: { x: dx, y: dy },
    graticule: options.graticule,
    rings: options.graticule === 'polygon'
      ? (rings as RadarPoint[][]).map(ring => ring.map(move))
      : (rings as number[]),
    axes: axisLines.map(a => ({ end: move(a.end), label: { ...a.label, x: a.label.x + dx, y: a.label.y + dy } })),
    curves: positionedCurves.map(c => ({ ...c, points: c.points.map(move) })),
    legend: legendRows.map((curve, index) => ({
      index,
      label: curve.label,
      x: legendX + dx,
      y: legendTop + dy + index * R.legendRow + R.legendRow / 2,
    })),
    ...(chart.title ? { title: { text: chart.title, x: width / 2, y: R.padding + R.titlePad + R.titleSize / 2, anchor: 'middle' as const } } : {}),
  }
}
