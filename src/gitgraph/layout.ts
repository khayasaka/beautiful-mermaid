import type { GitCommit, GitCommitType, GitGraph, GitGraphDirection } from './types.ts'
import type { RenderOptions } from '../types.ts'
import { estimateTextWidth, FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'

// ============================================================================
// Git graph layout
//
// Commits take one position each along the main axis, in the order written
// (Mermaid's default, `parallelCommits: false`); each branch takes a lane
// across it. The work is done in (p, l) coordinates, p along the main axis
// and l across the lanes, and mapped to x and y by the direction: LR puts p
// on x, TB on y downward, BT on y upward.
//
// A commit whose first parent is on another lane is joined by a line that
// leaves the parent across the lanes and turns along the commit's lane: a
// branch starting. A merge's second parent is joined by a line that runs
// along that parent's lane and turns across into the commit. A cherry-pick
// is joined to the commit it copies by an S-curve straight between them.
// ============================================================================

export interface PositionedGitCommit {
  id: string
  /** The id to write by the commit, when one was written. */
  label?: string
  tags: string[]
  type: GitCommitType
  branchIndex: number
  x: number
  y: number
}

export interface PositionedGitBranch {
  name: string
  index: number
  /** The lane's line, from where the branch starts to the chart's end. */
  lane: { x1: number; y1: number; x2: number; y2: number }
  /** The box holding the branch's name. */
  label: { x: number; y: number; width: number; height: number }
}

export interface PositionedGitEdge {
  /** The branch whose color the line takes. */
  branchIndex: number
  /** An SVG path with rounded turns. */
  d: string
  /** A cherry-pick's line to the commit it copies. */
  isCherryPick: boolean
}

export interface PositionedGitGraph {
  width: number
  height: number
  direction: GitGraphDirection
  branches: PositionedGitBranch[]
  edges: PositionedGitEdge[]
  commits: PositionedGitCommit[]
}

export const GIT = {
  padding: 24,
  /** Radius of a commit's mark. */
  commitRadius: 9,
  /** Least distance between two commits along the main axis. */
  commitGap: 44,
  /** Gap kept between the texts (label and tags) of neighboring commits in LR. */
  textGap: 12,
  /** Distance between lanes in LR; in TB and BT it also takes the widest text. */
  laneGap: 64,
  /** Radius of a line's turns. */
  turnRadius: 10,
  /** The branch name boxes. */
  labelPadX: 10,
  labelHeight: 22,
  /** Gap between a branch's name box and its first position. */
  labelGap: 18,
  /** Tag boxes. */
  tagHeight: 16,
  tagPadX: 6,
  tagGap: 3,
  /** Distance from a commit's center to its label. */
  labelOffset: 20,
} as const

const textW = (text: string): number => estimateTextWidth(text, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
const nameW = (text: string): number => estimateTextWidth(text, FONT_SIZES.groupHeader, FONT_WEIGHTS.groupHeader)
const tagW = (text: string): number => textW(text) + GIT.tagPadX * 2

/** A path through `points` with each corner turned on an arc of radius `r`. */
export function roundedPath(points: { x: number; y: number }[], r: number): string {
  const f = (n: number): string => String(Math.round(n * 10) / 10)
  const [first, ...rest] = points
  if (!first) return ''
  let d = `M${f(first.x)},${f(first.y)}`
  for (let i = 0; i < rest.length; i++) {
    const at = rest[i]!
    const next = rest[i + 1]
    const prev = points[i]!
    if (!next) {
      d += ` L${f(at.x)},${f(at.y)}`
      break
    }
    // Shorten both legs by the radius (or half a leg, if shorter) and join them with a curve through the corner
    const inLen = Math.hypot(at.x - prev.x, at.y - prev.y)
    const outLen = Math.hypot(next.x - at.x, next.y - at.y)
    const t = Math.min(r, inLen / 2, outLen / 2)
    if (t === 0) continue
    const before = { x: at.x - ((at.x - prev.x) / inLen) * t, y: at.y - ((at.y - prev.y) / inLen) * t }
    const after = { x: at.x + ((next.x - at.x) / outLen) * t, y: at.y + ((next.y - at.y) / outLen) * t }
    d += ` L${f(before.x)},${f(before.y)} Q${f(at.x)},${f(at.y)} ${f(after.x)},${f(after.y)}`
  }
  return d
}

export function layoutGitGraph(graph: GitGraph, _options: RenderOptions = {}): PositionedGitGraph {
  const { direction, commits } = graph
  const isLR = direction === 'LR'
  const laneOf = new Map(graph.branches.map((branch, i) => [branch.name, i]))
  const byId = new Map<string, GitCommit>()
  for (const commit of commits) byId.set(commit.id, commit)
  // A repeated id names the later commit for references, but each commit keeps its own place
  const placeOf = new Map<GitCommit, number>()

  const label = (commit: GitCommit): string | undefined => (commit.hasLabel ? commit.id : undefined)
  // The width a commit's texts take: in LR the label below and the tags
  // above, each centered on it; in TB and BT the label then the tags, on its right
  const textExtent = (commit: GitCommit): number => {
    const labelWidth = label(commit) ? textW(label(commit)!) : 0
    const tagWidths = commit.tags.map(tagW)
    return isLR
      ? Math.max(labelWidth, ...tagWidths, 0)
      : labelWidth + tagWidths.reduce((sum, w) => sum + w + GIT.tagGap * 2, 0)
  }

  // Positions along the main axis. In LR neighbors keep their texts apart;
  // in TB and BT texts run across, so the gap is fixed
  const names = graph.branches.map(branch => branch.name)
  const nameBox = Math.max(...names.map(name => nameW(name) + GIT.labelPadX * 2))
  const start = isLR ? GIT.padding + nameBox + GIT.labelGap : GIT.padding + GIT.labelHeight + GIT.labelGap
  let p = start
  for (const [i, commit] of commits.entries()) {
    if (i > 0) {
      const gap = isLR ? (textExtent(commits[i - 1]!) + textExtent(commit)) / 2 + GIT.textGap : 0
      p += Math.max(GIT.commitGap, gap)
    }
    placeOf.set(commit, p)
  }
  const end = (commits.length > 0 ? p : start) + GIT.commitGap / 2

  // Positions across: in LR a fixed gap, with room above the first lane for tags;
  // in TB and BT room for the widest commit text, which runs across
  const maxTags = Math.max(0, ...commits.map(commit => commit.tags.length))
  const tagRoom = maxTags * (GIT.tagHeight + GIT.tagGap)
  const widest = Math.max(0, ...commits.map(textExtent))
  const laneGap = isLR ? GIT.laneGap + tagRoom : Math.max(GIT.laneGap, GIT.labelOffset + widest + GIT.textGap, nameBox + GIT.textGap)
  const firstLane = isLR ? GIT.padding + GIT.labelHeight / 2 + tagRoom + GIT.commitRadius : GIT.padding + nameBox / 2
  const laneAt = (index: number): number => firstLane + index * laneGap
  const lastLane = laneAt(graph.branches.length - 1)

  // The main axis length, for BT's flip
  const mainLength = end + GIT.padding
  const at = (pos: number, lane: number): { x: number; y: number } =>
    direction === 'LR' ? { x: pos, y: lane } : direction === 'TB' ? { x: lane, y: pos } : { x: lane, y: mainLength - pos }

  const positioned: PositionedGitCommit[] = commits.map(commit => {
    const point = at(placeOf.get(commit)!, laneAt(laneOf.get(commit.branch)!))
    return {
      id: commit.id,
      ...(label(commit) ? { label: label(commit)! } : {}),
      tags: commit.tags,
      type: commit.type,
      branchIndex: laneOf.get(commit.branch)!,
      ...point,
    }
  })

  const edges: PositionedGitEdge[] = []
  for (const commit of commits) {
    const cp = placeOf.get(commit)!
    const cl = laneAt(laneOf.get(commit.branch)!)
    const [first, second] = commit.parents.map(id => byId.get(id)!)
    if (first && first.branch !== commit.branch) {
      // A branch starting: across from the parent, then along the commit's lane
      const pp = placeOf.get(first)!
      const pl = laneAt(laneOf.get(first.branch)!)
      edges.push({
        branchIndex: laneOf.get(commit.branch)!,
        d: roundedPath([at(pp, pl), at(pp, cl), at(cp, cl)], GIT.turnRadius),
        isCherryPick: false,
      })
    } else if (first) {
      edges.push({
        branchIndex: laneOf.get(commit.branch)!,
        d: roundedPath([at(placeOf.get(first)!, cl), at(cp, cl)], GIT.turnRadius),
        isCherryPick: false,
      })
    }
    if (second) {
      const op = placeOf.get(second)!
      const ol = laneAt(laneOf.get(second.branch)!)
      if (commit.kind === 'CHERRY_PICK') {
        // A cherry-pick: an S-curve straight from the commit it copies, leaving
        // and arriving across the lanes. Running along the source's lane, as a
        // merge does, would hide the dashes under that lane's solid line, so
        // the curve would seem to start where it turns rather than at the source
        const mid = (ol + cl) / 2
        const [a, c1, c2, b] = [at(op, ol), at(op, mid), at(cp, mid), at(cp, cl)]
        const f = (n: number): string => String(Math.round(n * 10) / 10)
        edges.push({
          branchIndex: laneOf.get(second.branch)!,
          d: `M${f(a.x)},${f(a.y)} C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(b.x)},${f(b.y)}`,
          isCherryPick: true,
        })
      } else {
        // A merge: along the other commit's lane, then across into this one
        edges.push({
          branchIndex: laneOf.get(second.branch)!,
          d: roundedPath([at(op, ol), at(cp, ol), at(cp, cl)], GIT.turnRadius),
          isCherryPick: false,
        })
      }
    }
  }

  const branches: PositionedGitBranch[] = graph.branches.map((branch, index) => {
    const lane = laneAt(index)
    // From the commit it was made from, or from the start for one made before any commit
    const from = branch.from === undefined ? start : placeOf.get(byId.get(branch.from)!)!
    const a = at(from, lane)
    const b = at(end, lane)
    const width = nameW(branch.name) + GIT.labelPadX * 2
    // The name box sits before the lane's start: left of it in LR, above in TB, below in BT
    const box = isLR
      ? { x: start - GIT.labelGap - width, y: lane - GIT.labelHeight / 2 }
      : direction === 'TB'
        ? { x: lane - width / 2, y: GIT.padding }
        : { x: lane - width / 2, y: mainLength - GIT.padding - GIT.labelHeight }
    return {
      name: branch.name,
      index,
      lane: { x1: a.x, y1: a.y, x2: b.x, y2: b.y },
      label: { ...box, width, height: GIT.labelHeight },
    }
  })

  // In LR the last lane's labels hang below it; in TB and BT the commit texts
  // run right of the last lane, and the name boxes are centered on it
  const width = isLR ? end + GIT.padding : lastLane + Math.max(nameBox / 2, GIT.labelOffset + widest) + GIT.padding
  const height = isLR ? lastLane + GIT.labelOffset + FONT_SIZES.edgeLabel + GIT.padding : mainLength
  return { width, height, direction, branches, edges, commits: positioned }
}
