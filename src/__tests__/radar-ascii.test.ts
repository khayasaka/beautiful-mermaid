import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii })

/** A bar of `cells` filled cells out of `width`. */
const bar = (cells: number, width = 20): string => '█'.repeat(cells) + '░'.repeat(width - cells)

// The second example of Mermaid's documentation
const RESTAURANTS = `radar-beta
  title Restaurant Comparison
  axis food["Food Quality"], service["Service"], price["Price"]
  axis ambiance["Ambiance"]
  curve a["Restaurant A"]{4, 3, 2, 4}
  curve b["Restaurant B"]{3, 4, 3, 3}
  curve c["Restaurant C"]{2, 3, 4, 2}
  curve d["Restaurant D"]{2, 2, 4, 3}
  graticule polygon
  max 5`

describe('radar – ASCII rendering', () => {
  it('puts each axis over a bar for each curve, with its value over max', () => {
    expect(render(RESTAURANTS)).toBe([
      'Restaurant Comparison',
      '',
      'Food Quality',
      `  Restaurant A  ${bar(16)}  4 / 5`,
      `  Restaurant B  ${bar(12)}  3 / 5`,
      `  Restaurant C  ${bar(8)}  2 / 5`,
      `  Restaurant D  ${bar(8)}  2 / 5`,
      '',
      'Service',
      `  Restaurant A  ${bar(12)}  3 / 5`,
      `  Restaurant B  ${bar(16)}  4 / 5`,
      `  Restaurant C  ${bar(12)}  3 / 5`,
      `  Restaurant D  ${bar(8)}  2 / 5`,
      '',
      'Price',
      `  Restaurant A  ${bar(8)}  2 / 5`,
      `  Restaurant B  ${bar(12)}  3 / 5`,
      `  Restaurant C  ${bar(16)}  4 / 5`,
      `  Restaurant D  ${bar(16)}  4 / 5`,
      '',
      'Ambiance',
      `  Restaurant A  ${bar(16)}  4 / 5`,
      `  Restaurant B  ${bar(12)}  3 / 5`,
      `  Restaurant C  ${bar(8)}  2 / 5`,
      `  Restaurant D  ${bar(12)}  3 / 5`,
    ].join('\n'))
  })

  it('draws in ASCII characters, and names axes and curves by their ids where they have no labels', () => {
    expect(render('radar-beta\n  axis x, y\n  curve p{1, 2}\n  max 4', true)).toBe([
      'x',
      '  p  #####...............  1 / 4',
      '',
      'y',
      '  p  ##########..........  2 / 4',
    ].join('\n'))
  })

  it('reads a chart written on one line, with values by axis name', () => {
    expect(render('radar-beta: axis a, b curve c{b: 2, a: 1} max 2')).toBe([
      'a',
      `  c  ${bar(10)}  1 / 2`,
      '',
      'b',
      `  c  ${bar(20)}  2 / 2`,
    ].join('\n'))
  })

  it('takes the largest value as max where none is given, and starts the bars at min', () => {
    expect(render('radar-beta\n  axis a, b\n  curve c{2, 4}\n  min 1')).toBe([
      'a',
      `  c  ${bar(7)}  2 / 4`,
      '',
      'b',
      `  c  ${bar(20)}  4 / 4`,
    ].join('\n'))
  })

  it('clips values to min..max in the bar, but writes them as they are', () => {
    expect(render('radar-beta\n  axis a, b\n  curve c{12, 0}\n  max 10\n  min 2')).toBe([
      'a',
      `  c  ${bar(20)}  12 / 10`,
      '',
      'b',
      `  c  ${bar(0)}   0 / 10`,
    ].join('\n'))
  })

  it('gives a value just above min one cell, so it is not mistaken for min', () => {
    expect(render('radar-beta\n  axis a\n  curve c{1}\n  max 100')).toBe([
      'a',
      `  c  ${bar(1)}  1 / 100`,
    ].join('\n'))
  })

  it('leaves the bars empty where max is not above min, as the picture draws the curves at the center', () => {
    expect(render('radar-beta\n  axis a\n  curve c{4}\n  max 3\n  min 5')).toBe([
      'a',
      `  c  ${bar(0)}  4 / 3`,
    ].join('\n'))
  })

  it('writes decimals and thousands as the picture does', () => {
    expect(render('radar-beta\n  axis a, b\n  curve c{2.5, 1200}')).toBe([
      'a',
      `  c  ${bar(1)}    2.5 / 1,200`,
      '',
      'b',
      `  c  ${bar(20)}  1,200 / 1,200`,
    ].join('\n'))
  })

  it('leaves out a curve with a different number of values than axes, and lists the axes alone where no curve is left', () => {
    expect(render('radar-beta\n  axis a, b\n  curve c{1, 2}\n  curve d{3}\n  max 4')).toBe([
      'a',
      `  c  ${bar(5)}  1 / 4`,
      '',
      'b',
      `  c  ${bar(10)}  2 / 4`,
    ].join('\n'))
    expect(render('radar-beta\n  title Empty\n  axis a, b\n  curve d{3}')).toBe(['Empty', '', 'a', 'b'].join('\n'))
  })

  it('takes columns from the bar for long names, and leaves the bar out where even the shortest does not fit', () => {
    // 2 + 54 + 2 + bar + 2 + "1 / 5" fits 80 columns with a bar of 15
    const long = 'x'.repeat(54)
    expect(render(`radar-beta\n  axis a\n  curve c["${long}"]{1}\n  max 5`)).toBe([
      'a',
      `  ${long}  ${bar(3, 15)}  1 / 5`,
    ].join('\n'))
    const longer = 'x'.repeat(60)
    expect(render(`radar-beta\n  axis a\n  curve c["${longer}"]{1}\n  max 5`)).toBe([
      'a',
      `  ${longer}  1 / 5`,
    ].join('\n'))
  })

  it('colors the filled part of each curve\'s bar', () => {
    const colored = renderMermaidASCII('radar-beta\n  axis a\n  curve c{1}\n  curve d{2}', { colorMode: 'truecolor' })
    const lines = colored.split('\n')
    expect(lines[1]).toContain('\x1b[')
    expect(lines[2]).toContain('\x1b[')
    // Each curve has its own color
    expect(lines[1]!.match(/\x1b\[[0-9;]*m/)![0]).not.toBe(lines[2]!.match(/\x1b\[[0-9;]*m/)![0])
  })
})
