import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'
import { cellWidth } from '../kanban/wrap.ts'

const render = (text: string, useAscii = false) => renderMermaidASCII(text, { colorMode: 'none', useAscii })

const PHOTO = `ishikawa-beta
    Blurry Photo
    Process
        Out of focus
        Shutter speed too slow
    User
        Shaky hands
    Equipment
        LENS
            Dirty lens
        SENSOR
            Dirty sensor
    Environment`

describe('ishikawa – ASCII rendering', () => {
  it('draws the causes as a tree under the effect, in source order', () => {
    expect(render(PHOTO)).toBe([
      'Blurry Photo',
      '├─ Process',
      '│  ├─ Out of focus',
      '│  └─ Shutter speed too slow',
      '├─ User',
      '│  └─ Shaky hands',
      '├─ Equipment',
      '│  ├─ LENS',
      '│  │  └─ Dirty lens',
      '│  └─ SENSOR',
      '│     └─ Dirty sensor',
      '└─ Environment',
    ].join('\n'))
  })

  it('draws with ASCII characters when asked', () => {
    expect(render('ishikawa-beta\n  E\n  a\n    b\n  c', true)).toBe(['E', '+- a', '|  `- b', '`- c'].join('\n'))
  })

  it('draws the effect alone when there is no cause, and reads the header without -beta', () => {
    expect(render('ishikawa-beta\n  Only the effect')).toBe('Only the effect')
    expect(render('Ishikawa\n  E\n  a')).toBe(['E', '└─ a'].join('\n'))
  })

  it('runs a name on lines of its own at <br>, the later lines where the name starts', () => {
    expect(render('ishikawa-beta\n  E\n  first<br>second\n    child\n  next')).toBe([
      'E',
      '├─ first',
      '│  second',
      '│  └─ child',
      '└─ next',
    ].join('\n'))
  })

  it('wraps a name that would run past 80 columns, by Japanese line breaking rules, counting CJK letters as two', () => {
    const name = 'ページファイルが起動から数時間で大きく広がり、コミットの上限に近づいて仮想メモリが足りなくなる。'
    const out = render(`ishikawa-beta\n  WMI が固まる\n  メモリ\n    ${name}\n  ディスク`)
    const lines = out.split('\n')
    for (const line of lines) expect(cellWidth(line)).toBeLessThanOrEqual(80)
    // The name's lines, after their prefixes, make the name again
    const parts = lines.slice(2, -1)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts[0]!.startsWith('│  └─ ')).toBe(true)
    for (const part of parts.slice(1)) expect(part.startsWith('│     ')).toBe(true)
    expect(parts.map(part => part.slice(6)).join('')).toBe(name)
    // No later line starts with a mark that may not start a line
    for (const part of parts.slice(1)) expect('、。'.includes(part.slice(6)[0]!)).toBe(false)
  })

  it('reports an error as the picture does', () => {
    expect(() => render('ishikawa-beta')).toThrow()
    expect(() => render('ishikawa-beta\n  E\n  Ishikawa method')).toThrow()
  })
})
