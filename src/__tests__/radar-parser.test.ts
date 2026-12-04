import { describe, it, expect } from 'bun:test'
import { parseRadarDiagram } from '../radar/parser.ts'

const parse = parseRadarDiagram

describe('parseRadarDiagram', () => {
  it('parses the first example from the Mermaid docs, axes and curves over several lines', () => {
    const c = parse(`radar-beta
  axis m["Math"], s["Science"], e["English"]
  axis h["History"], g["Geography"], a["Art"]
  curve a["Alice"]{85, 90, 80, 70, 75, 90}
  curve b["Bob"]{70, 75, 85, 80, 90, 85}

  max 100
  min 0`)
    expect(c.axes.map(a => a.label)).toEqual(['Math', 'Science', 'English', 'History', 'Geography', 'Art'])
    expect(c.curves).toEqual([
      { id: 'a', label: 'Alice', values: [85, 90, 80, 70, 75, 90] },
      { id: 'b', label: 'Bob', values: [70, 75, 85, 80, 90, 85] },
    ])
    expect(c.options).toEqual({ showLegend: true, ticks: 5, max: 100, min: 0, graticule: 'circle' })
  })

  it('parses the second example, with a title and a polygon graticule', () => {
    const c = parse(`radar-beta
  title Restaurant Comparison
  axis food["Food Quality"], service["Service"], price["Price"]
  axis ambiance["Ambiance"]

  curve a["Restaurant A"]{4, 3, 2, 4}
  curve b["Restaurant B"]{3, 4, 3, 3}

  graticule polygon
  max 5
`)
    expect(c.title).toBe('Restaurant Comparison')
    expect(c.axes).toHaveLength(4)
    expect(c.options.graticule).toBe('polygon')
    expect(c.options.max).toBe(5)
  })

  it('names axes and curves without labels by their ids, and leaves max out where not given', () => {
    const c = parse('radar-beta\n  axis A, B, C\n  curve c1{1,2,3}')
    expect(c.axes).toEqual([{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }, { id: 'C', label: 'C' }])
    expect(c.curves[0]!.label).toBe('c1')
    expect(c.options.max).toBeUndefined()
  })

  it('puts values given by axis in the axes\' order, with or without a colon, whatever the order of the lines', () => {
    expect(parse('radar-beta\n  axis a1, a2, a3\n  curve c{ a3: 30, a1: 20, a2: 10 }').curves[0]!.values).toEqual([20, 10, 30])
    expect(parse('radar-beta\n  axis x, y\n  curve c{ x 1, y 2 }').curves[0]!.values).toEqual([1, 2])
    expect(parse('radar-beta\n  curve c{a: 1, b: 2}\n  axis b, a').curves[0]!.values).toEqual([2, 1])
    // A value for an axis that is not there is ignored, as in Mermaid
    expect(parse('radar-beta\n  axis a\n  curve c{a: 1, z: 2}').curves[0]!.values).toEqual([1])
  })

  it('reads several curves or options on a line, values over lines, and statements without line breaks', () => {
    expect(parse('radar-beta\n  axis a, b\n  curve id2["L2"]{4, 5}, id3{7, 8}').curves.map(c => c.label)).toEqual(['L2', 'id3'])
    expect(parse('radar-beta\n  axis a, b\n  curve c{\n    1,\n    2\n  }').curves[0]!.values).toEqual([1, 2])
    expect(parse('radar-beta\n  axis a, b\n  max 10, min 2, ticks 4').options).toMatchObject({ max: 10, min: 2, ticks: 4 })
    expect(parse('radar-beta axis a, b').axes).toHaveLength(2)
    expect(parse('radar-beta\n  axis a curve c{1}').curves).toHaveLength(1)
  })

  it('reads every header, options, numbers and labels Mermaid reads', () => {
    for (const header of ['radar-beta:', 'radar-beta :', 'radar-beta   ', '  radar-beta', '\n\nradar-beta']) {
      expect(parse(`${header}\n  axis a`).axes).toHaveLength(1)
    }
    expect(parse('radar-beta').axes).toEqual([])
    expect(parse('radar-beta\n  axis a, b\n  showLegend false\n  graticule polygon\n  ticks 40').options)
      .toEqual({ showLegend: false, ticks: 32, min: 0, graticule: 'polygon' })
    expect(parse('radar-beta\n  axis a\n  ticks 0').options.ticks).toBe(0)
    expect(parse('radar-beta\n  axis a, b\n  curve c{1.5, 2}').curves[0]!.values).toEqual([1.5, 2])
    expect(parse('radar-beta\n  axis a\n  max 2.5').options.max).toBe(2.5)
    expect(parse("radar-beta\n  axis a['Alpha'], b[\"Al\\\"pha\"], c[\"\"], d [\"Delta\"]").axes.map(a => a.label))
      .toEqual(['Alpha', 'Al"pha', '', 'Delta'])
    expect(parse('radar-beta\n  axis a, a\n  curve c{1, 2}').axes).toHaveLength(2)
  })

  it('keeps the last title, an empty one too, and skips comments and accessibility lines', () => {
    expect(parse('radar-beta\n  title One\n  title Two\n  axis a').title).toBe('Two')
    expect(parse('radar-beta\n  title\n  axis a').title).toBe('')
    expect(parse('radar-beta\n  title Scores %% note\n  axis a').title).toBe('Scores')
    const c = parse('radar-beta\n  %% comment\n  accTitle: T\n  accDescr: D\n  accDescr {\n    multi\n  }\n  axis a, b %% trailing\n  curve c{1, 2}')
    expect(c.axes).toHaveLength(2)
    expect(c.curves[0]!.values).toEqual([1, 2])
  })

  it('keeps a curve with a different number of values than axes, which is left out when drawn', () => {
    expect(parse('radar-beta\n  axis a, b, c\n  curve c{1, 2}').curves[0]!.values).toEqual([1, 2])
  })

  it('fails where the Mermaid parser fails', () => {
    const fails = [
      'RADAR-BETA\n  axis a',
      'radar\n  axis a',
      'radar-beta\n  axis a\n  Max 5',
      'radar-beta\n  axis a, b\n  curve c{.5, 2}',
      'radar-beta\n  axis a, b\n  curve c{1., 2}',
      'radar-beta\n  axis a, b\n  curve c{-1, 2}',
      'radar-beta\n  axis a, b\n  curve c{01, 2}',
      'radar-beta\n  axis a, b\n  curve c{a: 1, 2}',
      'radar-beta\n  axis a\n  curve c{}',
      'radar-beta\n  axis a\n  curve c',
      'radar-beta\n  axis a[Alpha]',
      'radar-beta\n  axis my-axis, x_1, 2nd',
      'radar-beta\n  axis bad-',
      'radar-beta\n  axis 速さ',
      'radar-beta\n  axis a\n  graticule square',
      'radar-beta\n  axis a\n  showLegend yes',
    ]
    for (const text of fails) expect(() => parse(text), text).toThrow()
  })

  it('fails where Mermaid\'s db.ts fails on values given by axis', () => {
    expect(() => parse('radar-beta\n  axis a, b\n  curve c{a: 1, z: 2}')).toThrow(/no value for axis "b"/)
    expect(() => parse('radar-beta\n  axis a, b\n  curve c{a: 1}')).toThrow(/no value/)
    expect(() => parse('radar-beta\n  curve c{a: 1}')).toThrow(/axes must be given/)
  })
})
