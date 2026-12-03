import type { AsciiConfig, AsciiTheme, ColorMode } from './types.ts'
import type { GitCommit, GitCommitType } from '../gitgraph/types.ts'
import { parseGitGraph } from '../gitgraph/parser.ts'
import { CHART_ACCENT_FALLBACK } from '../xychart/colors.ts'
import { colorizeText } from './ansi.ts'

// ============================================================================
// ASCII renderer — Git graph
//
// One commit per row, the newest on top, as `git log --graph` shows them,
// whatever the direction written. Each branch with commits keeps a lane of
// its own, two columns apart, in the order the SVG draws them. A branch's
// lane runs from where it starts up to its last commit, whose row carries the
// branch's name:
//
//   ◎─╮  m1 (main)
//   │ ●  b2 (develop)
//   ● │  a2
//   │ ●  b1
//   ●─╯  a1
//
// A branch starting turns off its parent's row; a merge's or cherry-pick's
// line runs up the other commit's lane and turns into the commit's row. A
// cherry-pick's line is dotted where nothing else is drawn. Each cell keeps
// the directions its lines leave it by, and the character is chosen from
// them at the end, so lines meeting on a row join instead of overwriting
// each other. A line crossing another lane shows as a crossing (┼).
//
// Marks follow the SVG's: NORMAL ●, MERGE ◎, REVERSE ⊗, HIGHLIGHT ■,
// CHERRY_PICK ○. After the lanes come the commit's id, when one was
// written, the names of the branches it heads, and its tags.
// ============================================================================

const UP = 1
const DOWN = 2
const LEFT = 4
const RIGHT = 8

interface Cell {
  /** The directions lines leave the cell by. */
  dirs: number
  /** Whether a solid line passes; a cell with only cherry-pick lines is dotted. */
  solid: boolean
  /** The commit's mark, drawn over any line. */
  mark?: string
}

function markChar(type: GitCommitType, useAscii: boolean): string {
  switch (type) {
    case 'MERGE': return useAscii ? '@' : '◎'
    case 'REVERSE': return useAscii ? 'x' : '⊗'
    case 'HIGHLIGHT': return useAscii ? '#' : '■'
    case 'CHERRY_PICK': return useAscii ? 'o' : '○'
    default: return useAscii ? '*' : '●'
  }
}

/** The character for a cell's directions. */
function lineChar(cell: Cell, useAscii: boolean): string {
  const { dirs, solid } = cell
  const vertical = (dirs & (UP | DOWN)) !== 0
  const horizontal = (dirs & (LEFT | RIGHT)) !== 0
  if (useAscii) {
    if (vertical && horizontal) return '+'
    if (vertical) return solid ? '|' : ':'
    if (horizontal) return solid ? '-' : '.'
    return ' '
  }
  switch (dirs) {
    case 0: return ' '
    case UP: case DOWN: case UP | DOWN: return solid ? '│' : '┆'
    case LEFT: case RIGHT: case LEFT | RIGHT: return solid ? '─' : '┄'
    case DOWN | RIGHT: return '╭'
    case DOWN | LEFT: return '╮'
    case UP | RIGHT: return '╰'
    case UP | LEFT: return '╯'
    case UP | DOWN | RIGHT: return '├'
    case UP | DOWN | LEFT: return '┤'
    case DOWN | LEFT | RIGHT: return '┬'
    case UP | LEFT | RIGHT: return '┴'
    default: return '┼'
  }
}

export function renderGitGraphAscii(
  text: string,
  config: AsciiConfig,
  colorMode: ColorMode = 'none',
  theme: AsciiTheme = { fg: '', border: '', line: '', arrow: '' },
): string {
  const lines = text.split('\n')
  const graph = parseGitGraph(lines)
  const { useAscii } = config
  const { commits } = graph
  if (commits.length === 0) return ''

  const byId = new Map<string, GitCommit>()
  for (const commit of commits) byId.set(commit.id, commit)

  // Lanes only for branches with commits, in the SVG's order
  const withCommits = new Set(commits.map(commit => commit.branch))
  const laneOf = new Map(
    graph.branches.filter(branch => withCommits.has(branch.name)).map((branch, i) => [branch.name, i]),
  )
  const laneCount = laneOf.size
  const width = laneCount * 2 - 1
  // The newest commit on the top row
  const rowOf = (commit: GitCommit): number => commits.length - 1 - commit.seq
  const colOf = (branch: string): number => laneOf.get(branch)! * 2

  const grid: Cell[][] = commits.map(() => Array.from({ length: width }, () => ({ dirs: 0, solid: false })))
  const touch = (row: number, col: number, dirs: number, solid: boolean): void => {
    const cell = grid[row]![col]!
    cell.dirs |= dirs
    cell.solid ||= solid
  }
  // A line up a column from the bottom row to the top row
  const vertical = (col: number, top: number, bottom: number, solid: boolean): void => {
    if (top === bottom) return
    touch(top, col, DOWN, solid)
    for (let row = top + 1; row < bottom; row++) touch(row, col, UP | DOWN, solid)
    touch(bottom, col, UP, solid)
  }
  // A line along a row between two columns
  const horizontal = (row: number, from: number, to: number, solid: boolean): void => {
    if (from === to) return
    const [left, right] = from < to ? [from, to] : [to, from]
    touch(row, left, RIGHT, solid)
    for (let col = left + 1; col < right; col++) touch(row, col, LEFT | RIGHT, solid)
    touch(row, right, LEFT, solid)
  }

  // Each branch's lane, from its first commit, or from the parent it turns
  // off when that is on another lane, up to its last commit
  for (const branch of laneOf.keys()) {
    const own = commits.filter(commit => commit.branch === branch)
    const first = own[0]!
    const last = own[own.length - 1]!
    const col = colOf(branch)
    const parent = first.parents[0] === undefined ? undefined : byId.get(first.parents[0])!
    if (parent && parent.branch !== branch) {
      vertical(col, rowOf(last), rowOf(parent), true)
      horizontal(rowOf(parent), colOf(parent.branch), col, true)
    } else {
      vertical(col, rowOf(last), rowOf(first), true)
    }
  }

  // A merge's or cherry-pick's line: up the other commit's lane, then along
  // the commit's row into it
  for (const commit of commits) {
    const second = commit.parents[1] === undefined ? undefined : byId.get(commit.parents[1])!
    if (!second) continue
    const solid = commit.kind !== 'CHERRY_PICK'
    const col = colOf(second.branch)
    vertical(col, rowOf(commit), rowOf(second), solid)
    horizontal(rowOf(commit), col, colOf(commit.branch), solid)
  }

  for (const commit of commits) grid[rowOf(commit)]![colOf(commit.branch)]!.mark = markChar(commit.type, useAscii)

  // The names of the branches each commit heads: a branch's last commit, or
  // for a branch without commits the commit it was made from
  const heads = new Map<string, string[]>()
  for (const branch of graph.branches) {
    const own = commits.filter(commit => commit.branch === branch.name)
    const at = own.length > 0 ? own[own.length - 1]!.id : branch.from
    if (at === undefined) continue
    heads.set(at, [...(heads.get(at) ?? []), branch.name])
  }
  // A repeated id names the later commit, so the names go on the last one with it
  const lastWithId = new Map<string, GitCommit>()
  for (const commit of commits) lastWithId.set(commit.id, commit)

  const accent = theme.accent ?? CHART_ACCENT_FALLBACK
  const out: string[] = []
  for (const commit of [...commits].reverse()) {
    const row = grid[rowOf(commit)]!
    const art = row
      .map(cell => {
        if (cell.mark === undefined) return lineChar(cell, useAscii)
        return colorMode === 'none' ? cell.mark : colorizeText(cell.mark, accent, colorMode)
      })
      .join('')
    const names = lastWithId.get(commit.id) === commit ? heads.get(commit.id) ?? [] : []
    const text = [
      ...(commit.hasLabel ? [commit.id] : []),
      ...(names.length > 0 ? [`(${names.join(', ')})`] : []),
      ...commit.tags.map(tag => `[${tag}]`),
    ].join(' ')
    out.push(`${art}  ${text}`.trimEnd())
  }
  return out.join('\n')
}
