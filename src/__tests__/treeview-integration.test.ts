import { describe, it, expect } from 'bun:test'
import { renderMermaidSVG } from '../index.ts'
import { parseTreeViewDiagram } from '../treeview/parser.ts'
import { layoutTreeViewDiagram, TREEVIEW } from '../treeview/layout.ts'

const TREE = `treeView-beta
    my-project/
        src/
            App.tsx :::highlight ## main component
            index.js ## entry point
        package.json
    docs/`

const layout = (text: string) => layoutTreeViewDiagram(parseTreeViewDiagram(text))

describe('treeView – layout', () => {
  it('stacks the rows in preorder, each indented by its depth, the nodes at the top at depth 0', () => {
    const p = layout(TREE)
    const rows = p.branches.flatMap(b => b.rows)
    expect(rows.map(r => r.label.text)).toEqual(['my-project/', 'src/', 'App.tsx', 'index.js', 'package.json', 'docs/'])
    const step = TREEVIEW.rowIndent + TREEVIEW.paddingX
    const depths = rows.map(r => Math.round((r.label.x - rows[0]!.label.x) / step))
    expect(depths).toEqual([0, 1, 2, 2, 1, 0])
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.label.y).toBeGreaterThan(rows[i - 1]!.label.y)
  })

  it('draws a branch into each row from its parent\'s stem, and a stem down to each parent\'s last child', () => {
    const [project] = layout(TREE).branches
    const rows = project!.rows
    const lines = project!.lines
    const horizontal = lines.filter(l => l.y1 === l.y2)
    const vertical = lines.filter(l => l.x1 === l.x2)
    // A branch for each row under a node at the top, a stem for each parent
    expect(horizontal).toHaveLength(rows.length - 1)
    expect(vertical).toHaveLength(2)
    // Each branch ends where its row's name starts, less the padding
    for (const l of horizontal) expect(rows.some(r => Math.abs(r.label.x - TREEVIEW.paddingX - l.x2) < 0.01 && r.label.y === l.y1)).toBe(true)
    // The stem of my-project runs down to package.json's middle
    const stem = vertical.find(l => Math.abs(l.x1 - (rows[0]!.label.x)) < 0.01)!
    expect(stem.y2).toBeCloseTo(rows[4]!.label.y + 0.5)
  })

  it('puts the descriptions in one column past the widest name, and boxes a highlighted row out past everything', () => {
    const p = layout(TREE)
    const rows = p.branches.flatMap(b => b.rows)
    const described = rows.filter(r => r.description)
    expect(described.map(r => r.description!.text)).toEqual(['main component', 'entry point'])
    expect(new Set(described.map(r => r.description!.x)).size).toBe(1)
    const box = rows.find(r => r.highlight)!.highlight!
    expect(box.x + box.width).toBeGreaterThan(described[0]!.description!.x + 50)
    expect(p.width).toBeGreaterThan(box.x + box.width)
  })

  it('lays out an empty tree', () => {
    expect(layout('treeView-beta').branches).toEqual([])
  })
})

describe('treeView – SVG rendering', () => {
  it('draws each node at the top with everything under it as a group, its lines in the default box outline', () => {
    const svg = renderMermaidSVG(TREE)
    const groups = svg.split('<g class="treeview-branch" ').slice(1)
    expect(groups.map(g => /^data-id="([^"]+)"/.exec(g)![1])).toEqual(['branch-0', 'branch-1'])
    expect(groups[0]).toContain('stroke="var(--_node-stroke)"')
    expect(groups[0]).toContain('>App.tsx</text>')
    expect(groups[1]).toContain('>docs/</text>')
  })

  it('draws directories bold, descriptions in italics and the highlight in the accent color', () => {
    const svg = renderMermaidSVG(TREE)
    expect(svg).toMatch(/class="treeview-name treeview-directory" font-weight="700">src\/<\/text>/)
    expect(svg).toMatch(/class="treeview-name" font-weight="400">index.js<\/text>/)
    expect(svg).toMatch(/class="treeview-description" font-style="italic">main component<\/text>/)
    expect(svg).toContain('stroke="var(--_arrow)" stroke-width="1" class="treeview-highlight"')
  })

  it('keeps blank runs in names, and escapes them', () => {
    const svg = renderMermaidSVG('treeView-beta\n    "a  <b>"')
    expect(svg).toContain('xml:space="preserve" class="treeview-name" font-weight="400">a  &lt;b&gt;</text>')
  })

  it('leaves a wrong header as an error', () => {
    expect(() => renderMermaidSVG('treeView-beta extra\n  a')).toThrow('Invalid treeView header')
  })
})
