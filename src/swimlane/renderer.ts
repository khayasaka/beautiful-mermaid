import { renderNode, renderSvg } from '../renderer.ts'
import { FONT_SIZES, FONT_WEIGHTS, STROKE_WIDTHS } from '../styles.ts'
import { escapeXml, renderMultilineText } from '../multiline-utils.ts'
import type { DiagramColors } from '../theme.ts'
import type { PositionedSwimlaneDiagram } from './layout.ts'

// ============================================================================
// Swimlane SVG renderer
//
// The nodes, edges and edge labels are drawn the way flowcharts draw them
// (renderSvg); the lanes go under the edges. Each lane is drawn twice under one
// data-id: its band (a lightly tinted body and a header with its title) under
// the edges, and its nodes over them, each in a
// <g class="swimlane-lane" data-id="lane-N">, so that a lane, its header and its
// nodes can share a color. The lanes use the default box fill and outline
// (var(--_node-fill) and var(--_node-stroke)); the body takes the fill faintly,
// and the title is in the node text's color.
// The title of a lane across the flow (LR and RL) is turned to run along its header.
// ============================================================================

/** How strongly a lane's body takes the lane's fill, against the header's full fill */
const BODY_OPACITY = 0.35

export function renderSwimlaneSvg(
  diagram: PositionedSwimlaneDiagram,
  colors: DiagramColors,
  font: string = 'Inter',
  transparent: boolean = false,
): string {
  const vertical = diagram.direction === 'TB' || diagram.direction === 'BT'
  const under: string[] = []
  const over: string[] = []

  diagram.lanes.forEach((lane, index) => {
    const open = `<g class="swimlane-lane" data-id="lane-${index}" data-lane="${escapeXml(lane.id)}" data-label="${escapeXml(lane.label)}">`
    const h = lane.header
    const band = [
      open,
      `  <rect x="${lane.x}" y="${lane.y}" width="${lane.width}" height="${lane.height}" rx="0" ry="0" ` +
        `fill="var(--_node-fill)" fill-opacity="${BODY_OPACITY}" stroke="var(--_node-stroke)" stroke-width="${STROKE_WIDTHS.outerBox}" />`,
      `  <rect x="${h.x}" y="${h.y}" width="${h.width}" height="${h.height}" rx="0" ry="0" ` +
        `fill="var(--_node-fill)" stroke="var(--_node-stroke)" stroke-width="${STROKE_WIDTHS.outerBox}" />`,
    ]
    if (lane.label) {
      const cx = h.x + h.width / 2
      const cy = h.y + h.height / 2
      const title = renderMultilineText(
        lane.label, cx, cy, FONT_SIZES.groupHeader,
        // The title names who owns the lane's steps, so it takes the node text's color, not a subgraph header's fainter one
        `text-anchor="middle" font-size="${FONT_SIZES.groupHeader}" font-weight="${FONT_WEIGHTS.groupHeader}" fill="var(--_text)" class="swimlane-title"`,
      )
      band.push(vertical ? `  ${title}` : `  <g transform="rotate(-90 ${cx} ${cy})">${title}</g>`)
    }
    band.push('</g>')
    under.push(band.join('\n'))
  })

  // The nodes of each lane, over the edges, under their lane's data-id
  const nodesByLane = diagram.lanes.map(() => [] as string[])
  for (const node of diagram.nodes) {
    const index = diagram.laneOf.get(node.id)
    if (index === undefined) continue
    nodesByLane[index]!.push(renderNode(node, font))
  }
  nodesByLane.forEach((nodes, index) => {
    if (nodes.length === 0) return
    over.push([`<g class="swimlane-lane" data-id="lane-${index}">`, ...nodes, '</g>'].join('\n'))
  })

  return renderSvg(
    { width: diagram.width, height: diagram.height, nodes: [], edges: diagram.edges, groups: [] },
    colors, font, transparent, { under, over },
  )
}
