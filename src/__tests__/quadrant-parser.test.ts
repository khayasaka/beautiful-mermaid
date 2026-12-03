import { describe, it, expect } from 'bun:test'
import { parseQuadrantDiagram, pointStyle } from '../quadrant/parser.ts'

const preprocess = (text: string): string[] =>
  text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))

describe('parseQuadrantDiagram', () => {
  it('parses title, axes and quadrant labels', () => {
    const c = parseQuadrantDiagram(preprocess(`
      quadrantChart
        title Reach and engagement
        x-axis Low Reach --> High Reach
        y-axis Low Engagement --> High Engagement
        quadrant-1 We should expand
        quadrant-2 Need to promote
        quadrant-3 Re-evaluate
        quadrant-4 May be improved
    `))
    expect(c.title).toBe('Reach and engagement')
    expect(c.xAxis).toEqual({ low: 'Low Reach', high: 'High Reach', min: 0, max: 1 })
    expect(c.yAxis).toEqual({ low: 'Low Engagement', high: 'High Engagement', min: 0, max: 1 })
    expect(c.quadrantLabels).toEqual(['We should expand', 'Need to promote', 'Re-evaluate', 'May be improved'])
  })

  it('parses points', () => {
    const c = parseQuadrantDiagram(preprocess(`
      quadrantChart
        Campaign A: [0.3, 0.6]
        Campaign B: [0.8, 0.9]
    `))
    expect(c.points).toEqual([
      { label: 'Campaign A', x: 0.3, y: 0.6 },
      { label: 'Campaign B', x: 0.8, y: 0.9 },
    ])
  })

  it('defaults axes to 0..1', () => {
    const c = parseQuadrantDiagram(preprocess('quadrantChart\n  P: [0.5, 0.5]'))
    expect(c.xAxis?.min).toBe(0)
    expect(c.xAxis?.max).toBe(1)
  })

  it('throws on invalid point', () => {
    expect(() => parseQuadrantDiagram(preprocess('quadrantChart\n  P: [0.5]'))).toThrow()
  })

  it("reads the styling example in Mermaid's docs, a point's own styles winning over its class's", () => {
    const c = parseQuadrantDiagram(preprocess(`
      quadrantChart
        title Reach and engagement of campaigns
        x-axis Low Reach --> High Reach
        y-axis Low Engagement --> High Engagement
        quadrant-1 We should expand
        quadrant-2 Need to promote
        quadrant-3 Re-evaluate
        quadrant-4 May be improved
        Campaign A: [0.9, 0.0] radius: 12
        Campaign B:::class1: [0.8, 0.1] color: #ff3300, radius: 10
        Campaign C: [0.7, 0.2] radius: 25, color: #00ff33, stroke-color: #10f0f0
        Campaign D: [0.6, 0.3] radius: 15, stroke-color: #00ff0f, stroke-width: 5px ,color: #ff33f0
        Campaign E:::class2: [0.5, 0.4]
        Campaign F:::class3: [0.4, 0.5] color: #0000ff
        classDef class1 color: #109060
        classDef class2 color: #908342, radius : 10, stroke-color: #310085, stroke-width: 10px
        classDef class3 color: #f00fff, radius : 10
    `))
    expect(c.points.map(p => p.label)).toEqual(['Campaign A', 'Campaign B', 'Campaign C', 'Campaign D', 'Campaign E', 'Campaign F'])
    expect(c.points[0]).toEqual({ label: 'Campaign A', x: 0.9, y: 0, style: { radius: 12 } })
    expect(c.points[3]!.style).toEqual({ radius: 15, strokeColor: '#00ff0f', strokeWidth: '5px', color: '#ff33f0' })
    expect(c.classDefs['class2']).toEqual({ color: '#908342', radius: 10, strokeColor: '#310085', strokeWidth: '10px' })
    expect(pointStyle(c, c.points[1]!)).toEqual({ color: '#ff3300', radius: 10 })
    expect(pointStyle(c, c.points[4]!)).toEqual(c.classDefs['class2']!)
    expect(pointStyle(c, c.points[5]!)).toEqual({ color: '#0000ff', radius: 10 })
  })

  it('takes a hex code without its #, and ignores a class no classDef defines', () => {
    const c = parseQuadrantDiagram(preprocess('quadrantChart\n  P:::nowhere: [0.5, 0.5] color: ff3300'))
    expect(pointStyle(c, c.points[0]!)).toEqual({ color: '#ff3300' })
  })

  it('takes coordinates of 0, 1 and 0.<digits> only, as Mermaid does', () => {
    const c = parseQuadrantDiagram(preprocess('quadrantChart\n  A: [0, 1]\n  B: [0.25, 0.999]'))
    expect(c.points.map(p => [p.x, p.y])).toEqual([[0, 1], [0.25, 0.999]])
    for (const bad of ['[1.5, 0.5]', '[0.5, 2]', '[-0.1, 0.5]', '[1.0, 0.5]', '[.5, 0.5]']) {
      expect(() => parseQuadrantDiagram(preprocess(`quadrantChart\n  P: ${bad}`))).toThrow('from 0 to 1')
    }
  })

  it('fails on a style Mermaid refuses', () => {
    for (const bad of ['size: 3', 'radius: 10.5', 'radius: big', 'color: red', 'stroke-width: 5']) {
      expect(() => parseQuadrantDiagram(preprocess(`quadrantChart\n  P: [0.5, 0.5] ${bad}`))).toThrow('Quadrant chart')
    }
    expect(() => parseQuadrantDiagram(preprocess('quadrantChart\n  classDef c radius: x'))).toThrow('radius')
  })

  it('reads an axis with one end, an axis ending in an arrow, and quoted texts', () => {
    const c = parseQuadrantDiagram(preprocess(`
      quadrantChart
        x-axis Urgent -->
        y-axis "Not Important" --> "Important ❤"
        quadrant-1 "Plan"
        "Point, quoted": [0.5, 0.5]
    `))
    expect(c.xAxis).toEqual({ low: 'Urgent ⟶ ', min: 0, max: 1 })
    expect(c.yAxis).toEqual({ low: 'Not Important', high: 'Important ❤', min: 0, max: 1 })
    expect(c.quadrantLabels[0]).toBe('Plan')
    expect(c.points[0]!.label).toBe('Point, quoted')
    expect(parseQuadrantDiagram(preprocess('quadrantChart\n  x-axis Left')).xAxis).toEqual({ low: 'Left', min: 0, max: 1 })
    expect(parseQuadrantDiagram(preprocess('quadrantChart\n  y-axis "`**Bold**`" --> Top')).yAxis?.low).toBe('**Bold**')
  })

  it('reads keywords in any case and skips accessibility lines', () => {
    const c = parseQuadrantDiagram(preprocess(`
      quadrantChart
        accTitle: A title for screen readers
        accDescr {
          A description
          over two lines
        }
        accDescr: Another description
        TITLE Shouted
        X-AXIS Low --> High
        Quadrant-1 Expand
    `))
    expect(c.title).toBe('Shouted')
    expect(c.xAxis?.high).toBe('High')
    expect(c.quadrantLabels[0]).toBe('Expand')
  })
})
