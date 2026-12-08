import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { escapeXml } from '../multiline-utils.ts'
import { ISHIKAWA } from './layout.ts'
import type { PositionedIshikawa, PositionedIshikawaLine, PositionedIshikawaText } from './layout.ts'

// ============================================================================
// Ishikawa SVG renderer
//
// The head is filled with the accent, as a mindmap's root is, its name in the
// background color. The spine is drawn in the line color. Each main cause is
// drawn with everything under it as one <g class="ishikawa-cause" data-id="cause-N">,
// so that its bones, arrowheads and box can share a color: they take the
// default box outline and fill (var(--_node-stroke), var(--_node-fill)), and the
// names stay in the text color. Arrowheads are drawn as triangles rather than
// markers, so that they take their group's color.
// ============================================================================

const r = (n: number): string => String(Math.round(n * 10) / 10)

function text(t: PositionedIshikawaText, cls: string, weight: number): string {
  const anchor = t.anchor === 'start' ? '' : ` text-anchor="${t.anchor}"`
  return t.lines.map((line, i) =>
    `<text x="${r(t.x)}" y="${r(t.y + i * t.lineHeight)}" font-size="${ISHIKAWA.fontSize}" font-weight="${weight}" ` +
    `dy="${TEXT_BASELINE_SHIFT}"${anchor} class="${cls}">${escapeXml(line)}</text>`).join('\n')
}

function line(l: PositionedIshikawaLine, stroke: string, cls: string): string {
  return `<line x1="${r(l.x1)}" y1="${r(l.y1)}" x2="${r(l.x2)}" y2="${r(l.y2)}" stroke="${stroke}" stroke-width="${l.width}" stroke-linecap="round" class="${cls}"/>`
}

export function renderIshikawaSvg(
  positioned: PositionedIshikawa,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const I = ISHIKAWA
  const parts: string[] = []
  parts.push(svgOpenTag(positioned.width, positioned.height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .ishikawa-head { fill: var(--accent, color-mix(in srgb, var(--fg) 85%, var(--bg))); }
  .ishikawa-head-label { fill: var(--bg); }
  .ishikawa-label { fill: var(--_text); }
</style>`)

  if (positioned.spine) parts.push(line(positioned.spine, 'var(--_line)', 'ishikawa-spine'))

  positioned.causes.forEach((cause, index) => {
    parts.push(`<g class="ishikawa-cause" data-id="cause-${index}">`)
    for (const bone of cause.bones) {
      parts.push(line(bone, 'var(--_node-stroke)', bone.width === 2 ? 'ishikawa-branch' : 'ishikawa-sub-branch'))
    }
    for (const a of cause.arrows) {
      const points = a.points.map(p => `${r(p.x)},${r(p.y)}`).join(' ')
      parts.push(`<polygon points="${points}" fill="var(--_node-stroke)" class="ishikawa-arrow"/>`)
    }
    const b = cause.box
    parts.push(`<rect x="${r(b.x)}" y="${r(b.y)}" width="${r(b.width)}" height="${r(b.height)}" rx="3" ` +
      `fill="var(--_node-fill)" stroke="var(--_node-stroke)" stroke-width="1.5" class="ishikawa-label-box"/>`)
    parts.push(text(cause.label, 'ishikawa-label ishikawa-cause-label', I.causeWeight))
    for (const t of cause.subLabels) parts.push(text(t, 'ishikawa-label', I.subWeight))
    parts.push('</g>')
  })

  // The head last, so that a bone's arrowhead at the spine's end does not cover it
  const h = positioned.head
  parts.push(`<path d="M ${r(h.x)} ${r(h.y - h.height / 2)} L ${r(h.x)} ${r(h.y + h.height / 2)} ` +
    `Q ${r(h.x + h.width * 2.4)} ${r(h.y)} ${r(h.x)} ${r(h.y - h.height / 2)} Z" class="ishikawa-head"/>`)
  parts.push(text(h.label, 'ishikawa-head-label', I.headWeight))

  parts.push('</svg>')
  return parts.join('\n')
}
