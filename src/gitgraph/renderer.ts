import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TEXT_BASELINE_SHIFT, FONT_SIZES, FONT_WEIGHTS, estimateTextWidth } from '../styles.ts'
import type { PositionedGitCommit, PositionedGitGraph } from './layout.ts'
import { GIT } from './layout.ts'

// ============================================================================
// Git graph — SVG renderer
//
// Each branch's lane, lines, name box and commit marks take the box colors
// of the other diagrams (var(--_node-fill) / var(--_node-stroke)), written
// as attributes, and are grouped by branch with data-id, so a caller can give
// each branch its own color. The lines go in one group per branch drawn
// first, the marks in a second group per branch with the same data-id, so no
// line crosses a mark. Labels and tags are drawn last, in the text colors.
//
// Marks: NORMAL a circle, MERGE a circle with a ring inside, REVERSE a circle
// crossed out, HIGHLIGHT a square, CHERRY_PICK a circle with a dashed outline.
// ============================================================================

const r = (n: number): string => String(Math.round(n * 10) / 10)

const STROKE = 'stroke="var(--_node-stroke)"'
const FILL = 'fill="var(--_node-fill)"'

function mark(commit: PositionedGitCommit): string {
  const { x, y } = commit
  const radius = GIT.commitRadius
  const circle = (extra = ''): string =>
    `<circle cx="${r(x)}" cy="${r(y)}" r="${radius}" ${FILL} ${STROKE} stroke-width="2.5"${extra}/>`
  switch (commit.type) {
    case 'MERGE':
      return circle() + `<circle cx="${r(x)}" cy="${r(y)}" r="${r(radius * 0.45)}" fill="none" ${STROKE} stroke-width="2"/>`
    case 'REVERSE': {
      const d = radius * 0.5
      return circle() +
        `<path d="M${r(x - d)},${r(y - d)} L${r(x + d)},${r(y + d)} M${r(x + d)},${r(y - d)} L${r(x - d)},${r(y + d)}" ` +
        `fill="none" ${STROKE} stroke-width="2"/>`
    }
    case 'HIGHLIGHT': {
      const side = radius * 1.8
      return `<rect x="${r(x - side / 2)}" y="${r(y - side / 2)}" width="${r(side)}" height="${r(side)}" rx="2" ${FILL} ${STROKE} stroke-width="2.5"/>`
    }
    case 'CHERRY_PICK':
      return circle(' stroke-dasharray="3 2"')
    default:
      return circle()
  }
}

export function renderGitGraphSvg(
  positioned: PositionedGitGraph,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const { width, height, direction } = positioned
  const parts: string[] = []
  const isLR = direction === 'LR'

  parts.push(svgOpenTag(width, height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .git-branch-name { fill: var(--_text); }
  .git-commit-label { fill: var(--_text-sec); }
  .git-label-patch { fill: var(--bg); }
  .git-tag { fill: color-mix(in srgb, var(--fg) 6%, var(--bg)); stroke: var(--_line); stroke-width: 1; }
  .git-tag-label { fill: var(--_text); }
</style>`)

  // Lanes and lines, one group per branch
  for (const branch of positioned.branches) {
    parts.push(`<g class="git-branch-lines" data-id="branch-${branch.index}">`)
    const { x1, y1, x2, y2 } = branch.lane
    parts.push(`<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" ${STROKE} stroke-width="1.5" stroke-dasharray="1 4" stroke-linecap="round"/>`)
    for (const edge of positioned.edges.filter(e => e.branchIndex === branch.index)) {
      const dash = edge.isCherryPick ? ' stroke-dasharray="5 4"' : ''
      parts.push(`<path d="${edge.d}" fill="none" ${STROKE} stroke-width="2.5"${dash}/>`)
    }
    parts.push('</g>')
  }

  // Name boxes and commit marks, one group per branch with the lines' data-id
  for (const branch of positioned.branches) {
    parts.push(`<g class="git-branch" data-id="branch-${branch.index}">`)
    const box = branch.label
    parts.push(`<rect x="${r(box.x)}" y="${r(box.y)}" width="${r(box.width)}" height="${r(box.height)}" rx="4" ${FILL} ${STROKE} stroke-width="1.5"/>`)
    parts.push(
      `<text x="${r(box.x + box.width / 2)}" y="${r(box.y + box.height / 2)}" text-anchor="middle" ` +
      `font-size="${FONT_SIZES.groupHeader}" font-weight="${FONT_WEIGHTS.groupHeader}" ` +
      `dy="${TEXT_BASELINE_SHIFT}" class="git-branch-name">${escapeXml(branch.name)}</text>`
    )
    for (const commit of positioned.commits.filter(c => c.branchIndex === branch.index)) {
      parts.push(`<g class="git-commit" data-commit="${escapeXml(commit.id)}">${mark(commit)}</g>`)
    }
    parts.push('</g>')
  }

  // Labels: below the commit in LR, on its right in TB and BT, each on a
  // patch of the background, as in Mermaid, so a line passing under stays
  // clear of the text. Tags: stacked above the commit in LR, after the label
  // in TB and BT
  const textSize = `font-size="${FONT_SIZES.edgeLabel}" font-weight="${FONT_WEIGHTS.edgeLabel}"`
  for (const commit of positioned.commits) {
    const labelText = commit.label ?? ''
    if (labelText) {
      const w = estimateWidth(labelText)
      const h = FONT_SIZES.edgeLabel + 4
      const cx = isLR ? commit.x : commit.x + GIT.labelOffset + w / 2
      const cy = isLR ? commit.y + GIT.labelOffset : commit.y
      parts.push(`<rect x="${r(cx - w / 2 - 3)}" y="${r(cy - h / 2)}" width="${r(w + 6)}" height="${r(h)}" rx="2" class="git-label-patch"/>`)
      parts.push(
        `<text x="${r(cx)}" y="${r(cy)}" text-anchor="middle" ${textSize} ` +
        `dy="${TEXT_BASELINE_SHIFT}" class="git-commit-label">${escapeXml(labelText)}</text>`
      )
    }
    let across = commit.x + GIT.labelOffset + (labelText ? estimateWidth(labelText) + GIT.tagGap * 2 : 0)
    for (const [k, tag] of commit.tags.entries()) {
      const w = estimateWidth(tag) + GIT.tagPadX * 2
      const box = isLR
        ? {
            x: commit.x - w / 2,
            y: commit.y - GIT.commitRadius - GIT.tagGap * 2 - (k + 1) * GIT.tagHeight - k * GIT.tagGap,
          }
        : { x: across, y: commit.y - GIT.tagHeight / 2 }
      across += w + GIT.tagGap * 2
      parts.push(`<rect x="${r(box.x)}" y="${r(box.y)}" width="${r(w)}" height="${GIT.tagHeight}" rx="3" class="git-tag"/>`)
      parts.push(
        `<text x="${r(box.x + w / 2)}" y="${r(box.y + GIT.tagHeight / 2)}" text-anchor="middle" ${textSize} ` +
        `dy="${TEXT_BASELINE_SHIFT}" class="git-tag-label">${escapeXml(tag)}</text>`
      )
    }
  }

  parts.push('</svg>')
  return parts.join('\n')
}

/** A label's or tag's width, by the same estimate the layout made room with. */
function estimateWidth(text: string): number {
  return estimateTextWidth(text, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
}
