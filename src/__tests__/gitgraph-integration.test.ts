import { describe, it, expect } from 'bun:test'
import { renderMermaid } from '../index.ts'
import { parseGitGraph } from '../gitgraph/parser.ts'
import { layoutGitGraph, roundedPath } from '../gitgraph/layout.ts'

const GRAPH = `gitGraph
  commit id: "Init"
  branch develop
  commit id: "API"
  checkout main
  commit id: "Fix" type: HIGHLIGHT
  checkout develop
  commit type: REVERSE
  checkout main
  merge develop id: "Release" tag: "v1.0.0"
  checkout develop
  cherry-pick id: "Fix"`

const preprocess = (text: string): string[] =>
  text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))

const layout = (text: string) => layoutGitGraph(parseGitGraph(preprocess(text)))

describe('gitGraph – SVG rendering', () => {
  it('is detected with or without a direction', async () => {
    for (const header of ['gitGraph', 'gitGraph:', 'gitGraph LR:', 'gitGraph TB:', 'gitGraph BT:']) {
      const svg = await renderMermaid(`${header}\n  commit id: "A"`)
      expect(svg).toContain('class="git-branch"')
    }
  })

  it('writes branch names, labels for written ids only, and tags', async () => {
    const svg = await renderMermaid(GRAPH)
    for (const text of ['>main<', '>develop<', '>Init<', '>API<', '>Fix<', '>Release<', '>v1.0.0<', '>cherry-pick:Fix<']) {
      expect(svg).toContain(text)
    }
    // The REVERSE commit and the cherry-pick have made-up ids, which are not written
    expect(svg).not.toContain('class="git-commit-label">3<')
    expect(svg).not.toContain('class="git-commit-label">5<')
  })

  it('draws each commit type with its own mark', async () => {
    const svg = await renderMermaid(GRAPH)
    const markOf = (id: string): string => svg.split(`data-commit="${id}">`)[1]!.split('</g>')[0]!
    expect(markOf('Init')).toMatch(/^<circle[^>]*\/>$/)
    expect(markOf('Fix')).toContain('<rect')
    expect(markOf('3')).toContain('<path')
    expect(markOf('Release').match(/<circle/g)).toHaveLength(2)
    expect(markOf('5')).toContain('stroke-dasharray')
  })

  it('groups lines and marks by branch, with the box colors as attributes', async () => {
    const svg = await renderMermaid(GRAPH)
    expect(svg).toContain('<g class="git-branch-lines" data-id="branch-0">')
    expect(svg).toContain('<g class="git-branch" data-id="branch-1">')
    // Every group's shapes point to the default box colors, which a caller can replace
    const group = svg.split('<g class="git-branch" data-id="branch-1">')[1]!.split('</g>\n')[0]!
    expect(group).toContain('stroke="var(--_node-stroke)"')
    expect(group).toContain('fill="var(--_node-fill)"')
    // Lines come before every mark
    expect(svg.lastIndexOf('git-branch-lines')).toBeLessThan(svg.indexOf('class="git-branch"'))
  })

  it('dashes the line of a cherry-pick', async () => {
    const svg = await renderMermaid(GRAPH)
    expect(svg).toMatch(/<path d="[^"]*" fill="none" stroke="var\(--_node-stroke\)" stroke-width="2.5" stroke-dasharray="5 4"\/>/)
  })

  it('escapes text', async () => {
    const svg = await renderMermaid('gitGraph\n  commit id: "a<b>&c"\n  branch "x&y"\n  commit')
    expect(svg).toContain('a&lt;b&gt;&amp;c')
    expect(svg).toContain('x&amp;y')
  })

  it('throws on a graph Mermaid refuses, so the caller can show the code', async () => {
    await expect(renderMermaid('gitGraph\n  checkout nowhere')).rejects.toThrow('no branch')
  })
})

describe('gitGraph – layout', () => {
  it('places commits in the order written along x, branches down in LR', () => {
    const p = layout(GRAPH)
    const xs = p.commits.map(c => c.x)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    const main = p.commits.find(c => c.id === 'Init')!
    const develop = p.commits.find(c => c.id === 'API')!
    expect(develop.y).toBeGreaterThan(main.y)
    expect(p.commits.filter(c => c.branchIndex === 0).every(c => c.y === main.y)).toBe(true)
  })

  it('swaps the axes in TB and flips them in BT', () => {
    const tb = layout(GRAPH.replace('gitGraph', 'gitGraph TB:'))
    const bt = layout(GRAPH.replace('gitGraph', 'gitGraph BT:'))
    const ys = (p: typeof tb) => p.commits.map(c => c.y)
    expect([...ys(tb)].sort((a, b) => a - b)).toEqual(ys(tb))
    expect([...ys(bt)].sort((a, b) => b - a)).toEqual(ys(bt))
    expect(tb.commits.find(c => c.id === 'API')!.x).toBeGreaterThan(tb.commits.find(c => c.id === 'Init')!.x)
  })

  it('spreads commits apart for long labels in LR', () => {
    const short = layout('gitGraph\n  commit id: "a"\n  commit id: "b"')
    const long = layout('gitGraph\n  commit id: "a rather long label"\n  commit id: "another long label"')
    const gap = (p: typeof short) => p.commits[1]!.x - p.commits[0]!.x
    expect(gap(long)).toBeGreaterThan(gap(short))
  })

  it('draws a branch start across, then along, and a merge along, then across', () => {
    const p = layout('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "B"\n  checkout main\n  commit id: "C"\n  merge b id: "M"')
    const [a, b, , m] = p.commits
    // Paths write coordinates to one decimal place
    const f = (n: number): string => String(Math.round(n * 10) / 10)
    // B's line: from A down, then right to B (a turn at A's x, B's y)
    const start = p.edges.find(e => e.branchIndex === 1 && e.d.startsWith(`M${f(a!.x)},${f(a!.y)}`))!
    expect(start.d).toContain(`Q${f(a!.x)},${f(b!.y)}`)
    // The merge line: from B right, then up into M (a turn at M's x, B's y)
    const merge = p.edges.find(e => e.branchIndex === 1 && e.d.startsWith(`M${f(b!.x)},${f(b!.y)}`))!
    expect(merge.d).toContain(`Q${f(m!.x)},${f(b!.y)}`)
  })

  it('joins a cherry-pick to the commit it copies by an S-curve straight from it', () => {
    const p = layout('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "B"\n  commit id: "B2"\n  checkout main\n  cherry-pick id: "B"')
    const b = p.commits.find(c => c.id === 'B')!
    const pick = p.commits[p.commits.length - 1]!
    const f = (n: number): string => String(Math.round(n * 10) / 10)
    const mid = f((b.y + pick.y) / 2)
    const edge = p.edges.find(e => e.isCherryPick)!
    // It leaves B and reaches the cherry-pick across the lanes, not along B's lane
    expect(edge.d).toBe(`M${f(b.x)},${f(b.y)} C${f(b.x)},${mid} ${f(pick.x)},${mid} ${f(pick.x)},${f(pick.y)}`)
  })

  it('starts a branch lane where the branch was made', () => {
    const p = layout('gitGraph\n  commit id: "A"\n  commit id: "B"\n  branch b\n  commit')
    const commitB = p.commits.find(c => c.id === 'B')!
    expect(p.branches[1]!.lane.x1).toBe(commitB.x)
    expect(p.branches[0]!.lane.x2).toBe(p.branches[1]!.lane.x2)
  })
})

describe('roundedPath', () => {
  it('turns each corner on a curve, shortening legs too short for the radius', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 50, y: 50 }], 10)).toBe('M0,0 L0,40 Q0,50 10,50 L50,50')
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 8 }, { x: 50, y: 8 }], 10)).toBe('M0,0 L0,4 Q0,8 4,8 L50,8')
    expect(roundedPath([{ x: 0, y: 0 }, { x: 30, y: 0 }], 10)).toBe('M0,0 L30,0')
  })
})
