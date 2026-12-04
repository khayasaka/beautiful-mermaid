import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseTreemapDiagram } from '../treemap/parser.ts'
import { formatValue, layoutTreemapDiagram, TREEMAP } from '../treemap/layout.ts'

const PRODUCTS = `treemap-beta
"Products"
    "Electronics"
        "Phones": 50
        "Computers": 30
        "Accessories": 20
    "Clothing"
        "Men's": 40
        "Women's": 40`

const BASIC = `treemap-beta
title Sales
"Category A"
    "Item A1": 10
    "Item A2": 20
"Category B"
    "Item B1": 15
    "Item B2": 25`

const layout = (text: string) => layoutTreemapDiagram(parseTreemapDiagram(text.split('\n')))
const byName = (text: string) => new Map(layout(text).nodes.map(n => [n.name, n]))

describe('treemap – SVG rendering', () => {
  it('renders without throwing, with the title, names and values', async () => {
    const svg = await renderMermaid(BASIC)
    expect(svg).toContain('<svg')
    expect(svg).toContain('Sales')
    expect(svg).toContain('Item A1')
    expect(svg).toContain('>25<')
    // A section's total
    expect(svg).toContain('>40<')
    expect(svg).not.toContain('NaN')
  })

  it('draws boxes with the default box colors', async () => {
    const svg = await renderMermaid(BASIC)
    expect(svg).toContain('var(--_node-fill)')
    expect(svg).toContain('var(--_node-stroke)')
  })

  it('makes each top-level node a color group', async () => {
    const svg = await renderMermaid(BASIC)
    expect(svg.match(/<g class="treemap-section" data-id="section-\d+">/g)).toHaveLength(2)
  })

  it('starts the color groups below a section that holds everything', async () => {
    const svg = await renderMermaid(PRODUCTS)
    const groups = svg.match(/<g class="treemap-section" data-id="section-\d+">/g)
    expect(groups).toHaveLength(2)
    // Products is drawn before the groups, outside them
    expect(svg.indexOf('>Products<')).toBeLessThan(svg.indexOf('<g class="treemap-section"'))
  })

  it('draws a classDef on the box at Mermaid\'s opacity and its color on the text', async () => {
    const svg = await renderMermaid(`treemap-beta
"S":::hot
    "A": 20:::hot
    "B": 10
classDef hot fill:red,color:blue,stroke:#FFD600;`)
    expect(svg).toContain('fill="red" fill-opacity="0.6" stroke="#FFD600"')
    expect(svg).toContain('fill="red" fill-opacity="0.3" stroke="#FFD600"')
    expect(svg).toContain('style="fill: blue">A<')
  })

  it('renders an empty chart', async () => {
    const svg = await renderMermaid('treemap-beta\ntitle Nothing yet')
    expect(svg).toContain('Nothing yet')
    expect(svg).not.toContain('NaN')
  })

  it('leaves a capitalized header as an error, as Mermaid does', async () => {
    await expect(renderMermaid('TREEMAP-BETA\n"A": 1')).rejects.toThrow()
  })
})

describe('treemap – layout', () => {
  it('gives each leaf an area in proportion to its value', () => {
    const nodes = byName(`treemap-beta
"A": 60
"B": 30
"C": 10`)
    const area = (name: string) => nodes.get(name)!.width * nodes.get(name)!.height
    // The gaps between the leaves take a little from each, so the shares are close but not exact
    expect(area('A') / area('B')).toBeGreaterThan(1.8)
    expect(area('A') / area('B')).toBeLessThan(2.2)
    expect(area('B') / area('C')).toBeGreaterThan(2.6)
  })

  it('places the largest node first, at the top left, as d3 sorts them', () => {
    const nodes = layout(`treemap-beta
"Small": 10
"Large": 60
"Middle": 30`).nodes
    expect(nodes[0]!.name).toBe('Large')
    expect(nodes[0]!.x).toBe(TREEMAP.padding)
    expect(nodes[0]!.y).toBe(TREEMAP.padding)
  })

  it('puts each child inside its section, below the header', () => {
    const nodes = byName(PRODUCTS)
    const electronics = nodes.get('Electronics')!
    for (const name of ['Phones', 'Computers', 'Accessories']) {
      const leaf = nodes.get(name)!
      expect(leaf.x).toBeGreaterThanOrEqual(electronics.x + TREEMAP.sectionPad)
      expect(leaf.y).toBeGreaterThanOrEqual(electronics.y + TREEMAP.headerHeight)
      expect(leaf.x + leaf.width).toBeLessThanOrEqual(electronics.x + electronics.width - TREEMAP.sectionPad)
      expect(leaf.y + leaf.height).toBeLessThanOrEqual(electronics.y + electronics.height - TREEMAP.sectionPad)
    }
  })

  it('keeps the leaves of one section from overlapping', () => {
    const leaves = layout(PRODUCTS).nodes.filter(n => !n.isSection)
    for (const a of leaves) {
      for (const b of leaves) {
        if (a === b) continue
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
        expect(apart).toBe(true)
      }
    }
  })

  it('puts a section\'s name and total in its header, and a leaf\'s name above its value', () => {
    const nodes = byName(PRODUCTS)
    const electronics = nodes.get('Electronics')!
    expect(electronics.label).toMatchObject({ text: 'Electronics', anchor: 'start' })
    expect(electronics.valueLabel).toMatchObject({ text: '100', anchor: 'end' })
    const phones = nodes.get('Phones')!
    expect(phones.label!.y).toBeLessThan(phones.valueLabel!.y)
    expect(phones.label!.x).toBe(phones.valueLabel!.x)
  })

  it('does not draw a node with no size', () => {
    const nodes = byName(`treemap-beta
"A": 10
"Zero": 0
"Empty"`)
    expect(nodes.has('A')).toBe(true)
    expect(nodes.has('Zero')).toBe(false)
    expect(nodes.has('Empty')).toBe(false)
  })

  it('shrinks a name that does not fit, then shortens it', () => {
    // The small leaf is a tall strip about 50px wide, too narrow for its name even at the smallest size
    const nodes = layout(`treemap-beta
"Large": 100
"Small with a long name": 8`).nodes
    const small = nodes.find(n => n.name === 'Small with a long name')!
    expect(small.width).toBeLessThan(60)
    expect(small.label!.size).toBe(TREEMAP.minTextSize)
    expect(small.label!.text.endsWith('…')).toBe(true)
  })

  it('leaves out a name where not even one letter fits', () => {
    const nodes = layout(`treemap-beta
"Large": 1000
"Tiny": 18`).nodes
    const tiny = nodes.find(n => n.name === 'Tiny')!
    expect(tiny.width).toBeLessThan(TREEMAP.minTextSize)
    expect(tiny.label).toBeUndefined()
  })

  it('writes values with thousands separators', () => {
    expect(formatValue(1234567)).toBe('1,234,567')
    expect(formatValue(1.5)).toBe('1.5')
    expect(formatValue(0)).toBe('0')
  })
})
