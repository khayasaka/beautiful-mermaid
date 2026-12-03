import { describe, it, expect } from 'bun:test'
import { parseGitGraph } from '../gitgraph/parser.ts'

const preprocess = (text: string): string[] =>
  text.split('\n').map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('%%'))

const parse = (text: string) => parseGitGraph(preprocess(text))

/** Each commit as `id@branch<parents` for short expectations. */
const shape = (text: string): string[] =>
  parse(text).commits.map(c => `${c.id}@${c.branch}<${c.parents.join(',')}`)

describe('parseGitGraph', () => {
  it('puts commits on main, numbering those without an id and leaving them unlabeled', () => {
    const g = parse('gitGraph\n  commit\n  commit id: "Alpha"\n  commit')
    expect(g.direction).toBe('LR')
    expect(g.commits.map(c => [c.id, c.hasLabel, c.seq, c.branch])).toEqual([
      ['0', false, 0, 'main'],
      ['Alpha', true, 1, 'main'],
      ['2', false, 2, 'main'],
    ])
    expect(g.commits[1]!.parents).toEqual(['0'])
    expect(g.branches).toEqual([{ name: 'main', from: undefined }])
  })

  it('reads the direction after gitGraph', () => {
    expect(parse('gitGraph TB:\n  commit').direction).toBe('TB')
    expect(parse('gitGraph BT:\n  commit').direction).toBe('BT')
    expect(parse('gitGraph LR:\n  commit').direction).toBe('LR')
    expect(parse('gitGraph:\n  commit').direction).toBe('LR')
  })

  it('reads types and tags in any order, more than one tag included', () => {
    const g = parse(`
      gitGraph
        commit id: "Normal" tag: "v1.0.0"
        commit tag: "RC_1" id: "Reverse" type: REVERSE
        commit id: "Highlight" type: HIGHLIGHT tag: "8.8.4" tag: "latest"
        commit msg: "a message" id:"NoSpace"
    `)
    expect(g.commits.map(c => [c.id, c.type, c.tags])).toEqual([
      ['Normal', 'NORMAL', ['v1.0.0']],
      ['Reverse', 'REVERSE', ['RC_1']],
      ['Highlight', 'HIGHLIGHT', ['8.8.4', 'latest']],
      ['NoSpace', 'NORMAL', []],
    ])
  })

  it('branches, checks out and merges as in the Mermaid docs', () => {
    expect(shape(`
      gitGraph
        commit
        commit
        branch develop
        commit
        commit
        commit
        checkout main
        commit
        commit
        merge develop
        commit
        commit
    `)).toEqual([
      '0@main<',
      '1@main<0',
      '2@develop<1',
      '3@develop<2',
      '4@develop<3',
      '5@main<1',
      '6@main<5',
      '7@main<6,4',
      '8@main<7',
      '9@main<8',
    ])
  })

  it('records where each branch starts, and switch works as checkout', () => {
    const g = parse('gitGraph\n  commit id: "A"\n  branch feature\n  commit id: "B"\n  switch main\n  commit id: "C"')
    expect(g.branches).toEqual([
      { name: 'main', from: undefined },
      { name: 'feature', from: 'A' },
    ])
    expect(g.commits.find(c => c.id === 'C')!.parents).toEqual(['A'])
  })

  it('gives a merge the type, id and tag written', () => {
    const g = parse(`
      gitGraph
        commit id: "1"
        branch nice_feature
        commit id: "3"
        checkout main
        commit id: "4"
        merge nice_feature id: "customID" tag: "customTag" type: REVERSE
    `)
    const merge = g.commits.at(-1)!
    expect([merge.id, merge.hasLabel, merge.kind, merge.type, merge.tags, merge.parents]).toEqual([
      'customID', true, 'MERGE', 'REVERSE', ['customTag'], ['4', '3'],
    ])
    const plain = parse('gitGraph\n  commit\n  branch b\n  commit\n  checkout main\n  commit\n  merge b').commits.at(-1)!
    expect([plain.kind, plain.type, plain.hasLabel]).toEqual(['MERGE', 'MERGE', false])
  })

  it('cherry-picks as in the Mermaid docs, tagging where it came from', () => {
    const g = parse(`
      gitGraph
        commit id: "ZERO"
        branch develop
        branch release
        commit id:"A"
        checkout main
        commit id:"ONE"
        checkout develop
        commit id:"B"
        checkout main
        merge develop id:"MERGE"
        commit id:"TWO"
        checkout release
        cherry-pick id:"MERGE" parent:"B"
        commit id:"THREE"
        checkout develop
        commit id:"C"
    `)
    const pick = g.commits.find(c => c.kind === 'CHERRY_PICK')!
    expect([pick.branch, pick.parents, pick.tags, pick.hasLabel, pick.type]).toEqual([
      'release', ['A', 'MERGE'], ['cherry-pick:MERGE|parent:B'], false, 'CHERRY_PICK',
    ])
    expect(g.commits.find(c => c.id === 'THREE')!.parents).toEqual([pick.id])
    // develop and release both start at ZERO
    expect(g.branches.map(b => [b.name, b.from])).toEqual([['main', undefined], ['develop', 'ZERO'], ['release', 'ZERO']])
  })

  it('takes tags written on a cherry-pick in place of the one it makes', () => {
    const g = parse('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "B"\n  checkout main\n  commit\n  cherry-pick id: "B" tag: "hotfix"')
    expect(g.commits.at(-1)!.tags).toEqual(['hotfix'])
  })

  it('orders branches as Mermaid does', () => {
    const order = (text: string): string[] => parse(text).branches.map(b => b.name)
    expect(order('gitGraph\n  commit\n  branch test1 order: 3\n  branch test2 order: 2\n  branch test3 order: 1'))
      .toEqual(['main', 'test3', 'test2', 'test1'])
    expect(order('gitGraph\n  commit\n  branch test1 order: 3\n  branch test2\n  branch test3\n  branch test4 order: 1'))
      .toEqual(['main', 'test2', 'test3', 'test4', 'test1'])
  })

  it('reads quoted branch names, such as one that is a keyword', () => {
    const g = parse('gitGraph\n  commit\n  branch "cherry-pick"\n  commit\n  checkout "cherry-pick"\n  commit')
    expect(g.branches.map(b => b.name)).toEqual(['main', 'cherry-pick'])
    expect(g.commits.at(-1)!.branch).toBe('cherry-pick')
  })

  it('lets a repeated id name the later commit, as Mermaid only warns about it', () => {
    const g = parse('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "X"\n  checkout main\n  commit id: "X"\n  checkout b\n  cherry-pick id: "X"')
    expect(g.commits).toHaveLength(4)
    // The second X is on main, so picking it onto b is allowed
    expect(g.commits.at(-1)!.parents).toEqual(['X', 'X'])
  })

  it('skips comments and accessibility lines', () => {
    const g = parse('gitGraph\n  accTitle: Title: here\n  accDescr {\n    commit\n  }\n  commit id: "only"')
    expect(g.commits.map(c => c.id)).toEqual(['only'])
  })

  it('throws where Mermaid does', () => {
    const fails = (text: string, message: string) => expect(() => parse(text)).toThrow(message)
    fails('gitGraph\n  commit\n  branch main', 'already exists')
    fails('gitGraph\n  checkout nowhere', 'no branch "nowhere"')
    fails('gitGraph\n  commit\n  merge main', 'into itself')
    fails('gitGraph\n  branch b\n  checkout main\n  merge b', 'has no commits to merge into')
    fails('gitGraph\n  commit\n  merge nowhere', 'no branch "nowhere"')
    fails('gitGraph\n  commit\n  branch b\n  checkout main\n  merge b', 'have the same head')
    // On a new branch, the head is still the commit of the branch it came from
    fails('gitGraph\n  commit\n  branch b\n  merge main', 'into itself')
    fails('gitGraph\n  commit\n  branch b\n  commit\n  checkout main\n  commit\n  merge b id: "0"', 'already exists')
    fails('gitGraph\n  commit\n  cherry-pick id: "nowhere"', 'no commit "nowhere"')
    fails('gitGraph\n  commit id: "A"\n  cherry-pick id: "A"', 'already on "main"')
    fails('gitGraph\n  branch b\n  commit id: "B"\n  checkout main\n  cherry-pick id: "B"', 'no commits to cherry-pick onto')
    fails('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "B"\n  checkout main\n  commit\n  merge b id: "M"\n  branch c\n  commit\n  cherry-pick id: "M"', 'needs a parent')
    fails('gitGraph\n  commit id: "A"\n  branch b\n  commit id: "B"\n  checkout main\n  cherry-pick id: "B" parent: "nope"', 'not a parent')
    fails('gitGraph\n  commit type: SHINY', 'unknown commit type')
    fails('gitGraph\n  commit nonsense', 'cannot read')
    fails('gitGraph\n  push', 'cannot read')
  })
})
