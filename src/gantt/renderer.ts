import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT, FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'
import type { PositionedGantt, PositionedGanttTask } from './layout.ts'

// ============================================================================
// Gantt — SVG renderer
//
// Plain bars take the box colors of the other diagrams (var(--_node-fill) /
// var(--_node-stroke)), written as attributes as the other diagrams' boxes
// are, and are grouped by section with data-id, so a caller can give each
// section its own color. `active` tints a bar with the accent, `done` greys
// it out, and `crit` outlines it in CRIT_COLOR, tinting it too unless it is
// also active or done: these are rules of their own, which a caller leaves
// as they are. Section bands alternate a faint fill so rows read across.
// ============================================================================

/** The color of critical tasks: red, which reads as critical in any theme. */
export const CRIT_COLOR = '#e5484d'

const r = (n: number): string => String(Math.round(n * 10) / 10)

/** The one class a bar takes, so each look is a single rule. */
function barClass(task: PositionedGanttTask): string {
  const crit = task.tags.includes('crit')
  const state = task.tags.includes('done') ? 'done' : task.tags.includes('active') ? 'active' : undefined
  if (crit) return state ? `gantt-bar-crit-${state}` : 'gantt-bar-crit'
  return state ? `gantt-bar-${state}` : 'gantt-bar'
}

export function renderGanttSvg(
  positioned: PositionedGantt,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const { width, height, chart } = positioned
  const parts: string[] = []
  const accent = 'var(--accent, color-mix(in srgb, var(--fg) 85%, var(--bg)))'
  const doneFill = 'color-mix(in srgb, var(--fg) 18%, var(--bg))'
  const doneStroke = 'color-mix(in srgb, var(--fg) 35%, var(--bg))'

  parts.push(svgOpenTag(width, height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .gantt-title { fill: var(--_text); }
  .gantt-section-label { fill: var(--_text-muted); }
  .gantt-task-label { fill: var(--_text); }
  .gantt-task-label-done { fill: var(--_text-muted); }
  .gantt-tick-label { fill: var(--_text-sec); }
  .gantt-band { fill: color-mix(in srgb, var(--fg) 4%, var(--bg)); }
  .gantt-excluded { fill: color-mix(in srgb, var(--fg) 8%, var(--bg)); }
  .gantt-grid { stroke: var(--_line); stroke-width: 1; stroke-dasharray: 2 3; opacity: 0.5; }
  .gantt-axis { stroke: var(--_line); stroke-width: 1; }
  .gantt-marker { stroke: var(--_text-sec); stroke-width: 1.5; }
  .gantt-marker-label { fill: var(--_text-sec); }
  .gantt-bar-active { fill: color-mix(in srgb, ${accent} 30%, var(--bg)); stroke: ${accent}; stroke-width: 1; }
  .gantt-bar-done { fill: ${doneFill}; stroke: ${doneStroke}; stroke-width: 1; }
  .gantt-bar-crit { fill: color-mix(in srgb, ${CRIT_COLOR} 22%, var(--bg)); stroke: ${CRIT_COLOR}; stroke-width: 2; }
  .gantt-bar-crit-active { fill: color-mix(in srgb, ${accent} 30%, var(--bg)); stroke: ${CRIT_COLOR}; stroke-width: 2; }
  .gantt-bar-crit-done { fill: ${doneFill}; stroke: ${CRIT_COLOR}; stroke-width: 2; }
</style>`)

  if (positioned.title) {
    parts.push(
      `<text x="${r(positioned.title.x)}" y="${r(positioned.title.y)}" text-anchor="middle" ` +
      `font-size="18" font-weight="600" dy="${TEXT_BASELINE_SHIFT}" class="gantt-title">${escapeXml(positioned.title.text)}</text>`
    )
  }

  // Every other section gets a faint band across the labels and the chart
  const bandX = positioned.labelX - 8
  const bandW = chart.x + chart.width - bandX
  for (const section of positioned.sections) {
    if (section.index % 2 === 1) {
      parts.push(`<rect x="${r(bandX)}" y="${r(section.y)}" width="${r(bandW)}" height="${r(section.height)}" class="gantt-band"/>`)
    }
  }

  for (const run of positioned.excluded) {
    parts.push(`<rect x="${r(run.x)}" y="${r(chart.y)}" width="${r(run.width)}" height="${r(chart.height)}" class="gantt-excluded"/>`)
  }

  const bottom = chart.y + chart.height
  for (const tick of positioned.ticks) {
    parts.push(`<line x1="${r(tick.x)}" y1="${r(chart.y)}" x2="${r(tick.x)}" y2="${r(bottom)}" class="gantt-grid"/>`)
    // A tick whose label would run into the one before has its line alone
    if (!tick.label) continue
    parts.push(
      `<text x="${r(tick.x)}" y="${r(positioned.axisLabelY)}" text-anchor="middle" ` +
      `font-size="${FONT_SIZES.edgeLabel}" font-weight="${FONT_WEIGHTS.edgeLabel}" ` +
      `dy="${TEXT_BASELINE_SHIFT}" class="gantt-tick-label">${escapeXml(tick.label)}</text>`
    )
  }
  parts.push(`<line x1="${r(chart.x)}" y1="${r(bottom)}" x2="${r(chart.x + chart.width)}" y2="${r(bottom)}" class="gantt-axis"/>`)

  // Vertical markers: a line across the rows, the name above the chart.
  // Added after the bars, so the line shows where it crosses one
  const markerParts: string[] = []
  for (const marker of positioned.markers) {
    markerParts.push(`<line x1="${r(marker.x)}" y1="${r(chart.y)}" x2="${r(marker.x)}" y2="${r(bottom)}" class="gantt-marker"/>`)
    markerParts.push(
      `<text x="${r(marker.x)}" y="${r(positioned.markerLabelY)}" text-anchor="middle" ` +
      `font-size="${FONT_SIZES.edgeLabel}" font-weight="${FONT_WEIGHTS.groupHeader}" ` +
      `dy="${TEXT_BASELINE_SHIFT}" class="gantt-marker-label">${escapeXml(marker.name)}</text>`
    )
  }

  for (const section of positioned.sections) {
    if (!section.name) continue
    parts.push(
      `<text x="${r(positioned.labelX)}" y="${r(section.y + 13)}" text-anchor="start" ` +
      `font-size="${FONT_SIZES.groupHeader}" font-weight="${FONT_WEIGHTS.groupHeader}" ` +
      `dy="${TEXT_BASELINE_SHIFT}" class="gantt-section-label">${escapeXml(section.name)}</text>`
    )
  }

  // A plain bar's colors as attributes; the other bars take their class's rule
  const plainColors = `fill="var(--_node-fill)" stroke="var(--_node-stroke)" stroke-width="1"`
  const look = (task: PositionedGanttTask): string => {
    const name = barClass(task)
    return name === 'gantt-bar' ? `class="${name}" ${plainColors}` : `class="${name}"`
  }

  // Each task's label and bar, grouped by section with data-id, the task's own id in data-task
  for (const task of positioned.tasks) {
    parts.push(`<g class="gantt-task" data-id="section-${task.sectionIndex}" data-task="${escapeXml(task.id)}">`)
    const labelClass = task.tags.includes('done') ? 'gantt-task-label-done' : 'gantt-task-label'
    parts.push(
      `<text x="${r(positioned.labelX)}" y="${r(task.y)}" text-anchor="start" ` +
      `font-size="${FONT_SIZES.nodeLabel}" font-weight="${FONT_WEIGHTS.nodeLabel}" ` +
      `dy="${TEXT_BASELINE_SHIFT}" class="${labelClass}">${escapeXml(task.name)}</text>`
    )
    if (task.isMilestone) {
      const half = task.width
      parts.push(
        `<path d="M${r(task.x)},${r(task.y - half)} L${r(task.x + half)},${r(task.y)} ` +
        `L${r(task.x)},${r(task.y + half)} L${r(task.x - half)},${r(task.y)} Z" ${look(task)}/>`
      )
    } else {
      parts.push(
        `<rect x="${r(task.x)}" y="${r(task.y - task.height / 2)}" width="${r(task.width)}" height="${r(task.height)}" ` +
        `rx="3" ${look(task)}/>`
      )
    }
    parts.push('</g>')
  }

  parts.push(...markerParts)
  parts.push('</svg>')
  return parts.join('\n')
}
