import { describe, it, expect } from 'bun:test'
import { parseTreeViewDiagram } from '../treeview/parser.ts'
import type { TreeViewNode } from '../treeview/types.ts'

/** The tree as indented lines: `name` (with `/` for a directory), then `!` for a highlight and `# description` */
function outline(nodes: TreeViewNode[], depth = 0): string[] {
  return nodes.flatMap(node => [
    `${'  '.repeat(depth)}${node.name}${node.directory ? '/' : ''}${node.highlight ? ' !' : ''}${node.description ? ` # ${node.description}` : ''}`,
    ...outline(node.children, depth + 1),
  ])
}
const parse = (text: string) => outline(parseTreeViewDiagram(text).roots)

describe('parseTreeViewDiagram', () => {
  it('nests the nodes by indentation, and reads a trailing / as a directory', () => {
    expect(parse(`treeView-beta
    my-project/
        src/
            index.js
        package.json
    README.md`)).toEqual(['my-project/', '  src/', '    index.js', '  package.json', 'README.md'])
  })

  it('puts a node under the nearest node before it with a shorter indent, whatever the steps', () => {
    expect(parse('treeView-beta\n  a\n       b\n     c\n   d\n e')).toEqual(['a', '  b', '  c', '  d', 'e'])
  })

  it('reads quoted names with spaces, and drops the backticks of a markdown string', () => {
    expect(parse(`treeView-beta
    "my project/"
        'folder with spaces'
            "\`bold\`"`)).toEqual(['my project/', '  folder with spaces', '    bold'])
  })

  it('keeps inner blank runs and the characters of a bare name, and cuts its trailing blanks', () => {
    expect(parse('treeView-beta\n    My  Documents/   \n    🚀 rocket-app/')).toEqual(['My  Documents/', '🚀 rocket-app/'])
  })

  it('reads the annotations in any order, the last of a kind winning, and skips icons', () => {
    expect(parse(`treeView-beta
    src/
        App.tsx :::highlight icon(logos:react) ## main component
        index.js ## entry point :::not-a-class
        a.ts icon() :::other :::highlight
        b.ts :::highlight :::other
        c.ts ##   `)).toEqual([
      'src/',
      '  App.tsx ! # main component',
      '  index.js # entry point :::not-a-class',
      '  a.ts !',
      '  b.ts',
      '  c.ts',
    ])
  })

  it('reads a tree drawn with box-drawing characters, plain or heavy', () => {
    const tree = ['packages/', '  mermaid/', '    src/', '      parser.ts', '    package.json', '  parser/', 'README.md ! # top']
    expect(parse(`treeView-beta
├── packages/
│   ├── mermaid/
│   │   ├── src/
│   │   │   └── parser.ts
│   │   └── package.json
│   │
│   └── parser/
└── README.md :::highlight ## top`)).toEqual(tree)
    expect(parse(`treeView-beta
┣━━ a/
┃   ┗━━ b
┗━━ c`)).toEqual(['a/', '  b', 'c'])
  })

  it('reads a line without a branch in a drawn tree as a node at the top', () => {
    expect(parse('treeView-beta\nroot/\n├── a\n└── b')).toEqual(['root/', '  a', '  b'])
  })

  it('skips comments, blank lines, and title and accessibility lines before the first node', () => {
    expect(parse(`treeView-beta
    title Files
    accTitle: The files
    accDescr {
      over lines
    }
    %% a comment
    src/

        index.js`)).toEqual(['src/', '  index.js'])
    // After the first node, `title` is a name
    expect(parse('treeView-beta\n    a\n    title')).toEqual(['a', 'title'])
  })

  it('rejects a wrong header, text after a quoted name, and a drawn tree Mermaid rejects', () => {
    expect(() => parseTreeViewDiagram('treeview-beta\n  a')).toThrow('Invalid treeView header')
    expect(() => parseTreeViewDiagram('treeView-beta extra\n  a')).toThrow('Invalid treeView header')
    expect(() => parseTreeViewDiagram('treeView-beta\n  "a" b')).toThrow('unexpected')
    expect(() => parseTreeViewDiagram('treeView-beta\n├── a\n   b')).toThrow('no branch')
    expect(() => parseTreeViewDiagram('treeView-beta\n├──  ')).toThrow('no name')
  })

  it('reads an empty tree', () => {
    expect(parseTreeViewDiagram('treeView-beta').roots).toEqual([])
  })
})
