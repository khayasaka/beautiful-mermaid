import { describe, it, expect } from 'bun:test'
import { renderMermaidSVG } from '../index.ts'

const ORDER = `swimlane-beta LR
  subgraph Customer
    Browse[Browse catalogue]
    Pay[Pay]
  end
  subgraph wh [Warehouse]
    Pick[Pick items]
  end
  Browse --> Pay
  Pay -->|paid| Pick`

/** Each `<g class="swimlane-lane" …>` group's data-id and the markup up to the next one, in order */
const laneGroups = (svg: string) =>
  svg.split('<g class="swimlane-lane" ').slice(1).map(part => [part, /^data-id="([^"]+)"/.exec(part)![1]!, part] as const)

describe('swimlane – SVG rendering', () => {
  it('draws each lane as a band and a header with its title, then its nodes, under one data-id', () => {
    const svg = renderMermaidSVG(withDirection(ORDER, 'TB'))
    const groups = laneGroups(svg)
    expect(groups.map(g => g[1])).toEqual(['lane-0', 'lane-1', 'lane-0', 'lane-1'])
    // The bands: a body and a header in the default box colors, and the title
    for (const band of groups.slice(0, 2)) {
      // A band has no nested group in TB, so it ends at the first </g>
      const body = band[2]!.split('\n</g>')[0]!
      expect(body.match(/<rect /g)).toHaveLength(2)
      expect(body).toContain('fill="var(--_node-fill)" fill-opacity="0.35"')
      expect(body).toContain('stroke="var(--_node-stroke)"')
    }
    expect(svg).toContain('data-lane="wh" data-label="Warehouse"')
    expect(groups[1]![2]).toContain('>Warehouse</text>')
    // The nodes, over the edges, in their lane's group
    expect(groups[2]![2]).toContain('data-id="Browse"')
    expect(groups[2]![2]).toContain('data-id="Pay"')
    expect(groups[3]![2]).toContain('data-id="Pick"')
    expect(svg.indexOf('class="edge"')).toBeGreaterThan(svg.indexOf('data-label="Warehouse"'))
    expect(svg.indexOf('class="edge"')).toBeLessThan(svg.lastIndexOf('<g class="swimlane-lane"'))
  })

  it('draws the edges and their labels as flowcharts do', () => {
    const svg = renderMermaidSVG(ORDER)
    expect(svg.match(/<polyline class="edge"/g)).toHaveLength(2)
    expect(svg).toContain('data-from="Pay" data-to="Pick" data-label="paid"')
    expect(svg).toContain('marker-end="url(#arrowhead)"')
  })

  it('turns the titles of lanes across the flow (LR and RL), and not those of TB and BT', () => {
    for (const direction of ['LR', 'RL']) {
      expect(renderMermaidSVG(withDirection(ORDER, direction))).toMatch(/<g transform="rotate\(-90 [\d.]+ [\d.]+\)"><text [^>]*class="swimlane-title"/)
    }
    for (const direction of ['TB', 'BT']) {
      expect(renderMermaidSVG(withDirection(ORDER, direction))).not.toContain('rotate(-90')
    }
  })

  it('draws the untitled default lane without a title', () => {
    const svg = renderMermaidSVG(`swimlane-beta
  start --> a
  subgraph lane1
    a
  end`)
    expect(svg).toContain('data-lane="__swimlane_default__" data-label=""')
    expect(svg.match(/class="swimlane-title"/g)).toHaveLength(1)
  })

  it('keeps the shapes of the nodes', () => {
    const svg = renderMermaidSVG(`swimlane-beta
  subgraph lane1
    a{Choice} --> b[(Store)]
  end`)
    expect(svg).toContain('data-shape="diamond"')
    expect(svg).toContain('<polygon')
    expect(svg).toContain('data-shape="cylinder"')
    expect(svg).toContain('<ellipse')
  })

  it('renders an empty diagram', () => {
    expect(renderMermaidSVG('swimlane-beta')).toContain('<svg')
  })
})

function withDirection(text: string, direction: string) {
  return text.replace(/^swimlane-beta( \w+)?/, `swimlane-beta ${direction}`)
}
