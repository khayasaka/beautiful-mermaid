import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'
import { cellWidth } from '../kanban/wrap.ts'

const render = (text: string, useAscii = false) => renderMermaidASCII(text, { colorMode: 'none', useAscii })

const TREE = `treeView-beta
    my-project/
        src/
            App.tsx :::highlight ## main component
            index.js ## entry point
        package.json
    docs/`

describe('treeView – ASCII rendering', () => {
  it("draws the tree as Mermaid's text drawing does, descriptions in one column and the highlight in a gutter", () => {
    expect(render(TREE)).toBe([
      ' my-project/',
      ' ├── src/',
      '▶│   ├── App.tsx   main component',
      ' │   └── index.js  entry point',
      ' └── package.json',
      ' docs/',
    ].join('\n'))
  })

  it('draws with ASCII characters when asked, and leaves out the gutter when no row is highlighted', () => {
    expect(render(TREE.replace(' :::highlight', ''), true)).toBe([
      'my-project/',
      '|-- src/',
      '|   |-- App.tsx   main component',
      '|   `-- index.js  entry point',
      '`-- package.json',
      'docs/',
    ].join('\n'))
  })

  it('wraps a long description in its column, its later lines carrying on the connectors', () => {
    const out = render(`treeView-beta
├── skills/
│   ├── mod-mermaid-tint/ ## 返信の Mermaid の図を画像にして端末に描く mod で、罫線の図にも対応している。とても長い説明です。
│   │   └── hooks/
│   └── startup/
└── CLAUDE.md`)
    expect(out).toBe([
      'skills/',
      '├── mod-mermaid-tint/  返信の Mermaid の図を画像にして端末に描く mod で、罫線の',
      '│   │                  図にも対応している。とても長い説明です。',
      '│   └── hooks/',
      '└── startup/',
      'CLAUDE.md',
    ].join('\n'))
  })

  it('puts a description under its row where its column leaves too little room', () => {
    const name = 'b'.repeat(69)
    expect(render(`treeView-beta
    a/
        ${name}/ ## 列が右に寄りすぎるので、説明を下の行に下げることを確かめるための長い説明です。
            c
        d`, true)).toBe([
      'a/',
      `|-- ${name}/`,
      '|   |  列が右に寄りすぎるので、説明を下の行に下げることを確かめるための長い説明',
      '|   |  です。',
      '|   `-- c',
      '`-- d',
    ].join('\n'))
  })

  it('keeps every line within 80 cells, with no line starting with a closing punctuation mark', () => {
    const out = render(`treeView-beta
    folder/
        file.txt ## ${'とても長い説明、'.repeat(12)}`)
    for (const line of out.split('\n')) {
      expect(cellWidth(line)).toBeLessThanOrEqual(80)
      expect(/^[│ ]*[、。]/.test(line)).toBe(false)
    }
  })

  it('renders an empty tree as nothing', () => {
    expect(render('treeView-beta')).toBe('')
  })
})
