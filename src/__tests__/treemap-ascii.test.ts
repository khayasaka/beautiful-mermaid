import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii })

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

describe('treemap – ASCII rendering', () => {
  it('draws the nesting as a tree, with each item\'s value, bar and share', () => {
    expect(render(PRODUCTS)).toBe([
      'Products           180  ████████████████████ 100%',
      '├─ Electronics     100  ███████████░░░░░░░░░  56%',
      '│  ├─ Phones        50  ██████░░░░░░░░░░░░░░  28%',
      '│  ├─ Computers     30  ███░░░░░░░░░░░░░░░░░  17%',
      '│  └─ Accessories   20  ██░░░░░░░░░░░░░░░░░░  11%',
      '└─ Clothing         80  █████████░░░░░░░░░░░  44%',
      '   ├─ Men\'s         40  ████░░░░░░░░░░░░░░░░  22%',
      '   └─ Women\'s       40  ████░░░░░░░░░░░░░░░░  22%',
    ].join('\n'))
  })

  it('draws in ASCII characters', () => {
    expect(render(PRODUCTS, true)).toBe([
      'Products           180  #################### 100%',
      '+- Electronics     100  ###########.........  56%',
      '|  +- Phones        50  ######..............  28%',
      '|  +- Computers     30  ###.................  17%',
      '|  `- Accessories   20  ##..................  11%',
      '`- Clothing         80  #########...........  44%',
      '   +- Men\'s         40  ####................  22%',
      '   `- Women\'s       40  ####................  22%',
    ].join('\n'))
  })

  it('puts the title on top and each outermost item at the left edge, largest first', () => {
    expect(render(BASIC)).toBe([
      'Sales',
      '',
      'Category B  40  ███████████░░░░░░░░░  57%',
      '├─ Item B2  25  ███████░░░░░░░░░░░░░  36%',
      '└─ Item B1  15  ████░░░░░░░░░░░░░░░░  21%',
      'Category A  30  █████████░░░░░░░░░░░  43%',
      '├─ Item A2  20  ██████░░░░░░░░░░░░░░  29%',
      '└─ Item A1  10  ███░░░░░░░░░░░░░░░░░  14%',
    ].join('\n'))
  })

  it('writes values with thousands separators, leaves out empty items and marks tiny shares', () => {
    expect(render(`treemap-beta
"Operations"
    "Salaries": 700000
    "Supplies": 300000
"Empty"
"Tiny": 0.4
"Zero": 0`)).toBe([
      'Operations   1,000,000  ████████████████████ 100%',
      '├─ Salaries    700,000  ██████████████░░░░░░  70%',
      '└─ Supplies    300,000  ██████░░░░░░░░░░░░░░  30%',
      'Tiny               0.4  █░░░░░░░░░░░░░░░░░░░  <1%',
    ].join('\n'))
  })

  it('shortens the bar for long names, so the lines fit 80 columns', () => {
    const lines = render(`treemap-beta
"A very long section name that goes on and on"
    "Another fairly long leaf name here": 1234567
    "Short": 2`).split('\n')
    expect(lines[0]).toBe('A very long section name that goes on and on  1,234,569  ██████████████████ 100%')
    expect(Math.max(...lines.map(l => l.length))).toBe(80)
  })

  it('leaves the bar out where even the shortest one does not fit, keeping the names whole', () => {
    const lines = render(`treemap-beta
"Long names"
    "Another fairly long leaf name here that is even longer": 1234567
    "Short": 2`).split('\n')
    expect(lines).toEqual([
      'Long names                                                 1,234,569  100%',
      '├─ Another fairly long leaf name here that is even longer  1,234,567  100%',
      '└─ Short                                                           2   <1%',
    ])
    expect(Math.max(...lines.map(l => l.length))).toBeLessThanOrEqual(80)
  })

  it('draws only the title of an empty chart', () => {
    expect(render('treemap-beta\ntitle Nothing yet')).toBe('Nothing yet')
    expect(render('treemap-beta')).toBe('')
  })

  it('leaves a capitalized header as an error, as Mermaid does', () => {
    expect(() => render('TREEMAP-BETA\n"A": 1')).toThrow()
  })
})
