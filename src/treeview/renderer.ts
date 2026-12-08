import type { DiagramColors } from '../theme.ts'
import { svgOpenTag, buildStyleBlock } from '../theme.ts'
import { TEXT_BASELINE_SHIFT } from '../styles.ts'
import { escapeXml } from '../multiline-utils.ts'
import { TREEVIEW } from './layout.ts'
import type { PositionedTreeView, PositionedTreeViewText } from './layout.ts'

// ============================================================================
// TreeView SVG renderer
//
// Each node at the top is drawn with everything under it as one
// <g class="treeview-branch" data-id="branch-N">, so that its lines can share a
// color: the lines take the default box outline (var(--_node-stroke)), and the
// names stay in the text color. A highlighted row is boxed in the accent color,
// which no box color replaces. Names keep their runs of blanks, as in Mermaid.
// ============================================================================

const r = (n: number): string => String(Math.round(n * 10) / 10)

function text(t: PositionedTreeViewText, cls: string, extra: string = ''): string {
  return `<text x="${r(t.x)}" y="${r(t.y)}" font-size="${TREEVIEW.fontSize}" dy="${TEXT_BASELINE_SHIFT}" ` +
    `xml:space="preserve" class="${cls}"${extra}>${escapeXml(t.text)}</text>`
}

export function renderTreeViewSvg(
  positioned: PositionedTreeView,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const T = TREEVIEW
  const parts: string[] = []
  parts.push(svgOpenTag(positioned.width, positioned.height, colors, transparent))
  parts.push(buildStyleBlock(font, false))
  parts.push(`<style>
  .treeview-name { fill: var(--_text); }
  .treeview-description { fill: var(--_text-sec); }
</style>`)

  positioned.branches.forEach((branch, index) => {
    parts.push(`<g class="treeview-branch" data-id="branch-${index}">`)
    for (const row of branch.rows) {
      const h = row.highlight
      if (!h) continue
      parts.push(`<rect x="${r(h.x)}" y="${r(h.y)}" width="${r(h.width)}" height="${r(h.height)}" rx="${T.highlightRadius}" ` +
        `fill="color-mix(in srgb, var(--_arrow) 15%, var(--bg))" stroke="var(--_arrow)" stroke-width="1" class="treeview-highlight"/>`)
    }
    for (const l of branch.lines) {
      parts.push(`<line x1="${r(l.x1)}" y1="${r(l.y1)}" x2="${r(l.x2)}" y2="${r(l.y2)}" stroke="var(--_node-stroke)" stroke-width="1" class="treeview-line"/>`)
    }
    for (const row of branch.rows) {
      parts.push(text(row.label, row.directory ? 'treeview-name treeview-directory' : 'treeview-name',
        ` font-weight="${row.directory ? T.directoryWeight : T.weight}"`))
      if (row.description) parts.push(text(row.description, 'treeview-description', ' font-style="italic"'))
    }
    parts.push('</g>')
  })

  parts.push('</svg>')
  return parts.join('\n')
}
