import { describe, it, expect } from 'bun:test'
import { renderMermaidASCII } from '../ascii/index.ts'

const PLAN = `gantt
  title Release plan
  dateFormat YYYY-MM-DD
  axisFormat %m/%d
  section Design
    Requirements :done, req, 2024-01-01, 3d
    Screens      :active, ui, after req, 4d
  section Build
    API          :crit, api, after ui, 5d
    Go/no-go     :milestone, rel, after api, 0d`

const render = (text: string, useAscii = false): string =>
  renderMermaidASCII(text, { colorMode: 'none', useAscii })

const row = (art: string, name: string): string => art.split('\n').find(line => line.trimStart().startsWith(name))!

describe('gantt – ASCII rendering', () => {
  it('writes the title, sections and indented task names', () => {
    const art = render(PLAN)
    const lines = art.split('\n')
    expect(lines[0]).toBe('Release plan')
    expect(lines).toContain('Design')
    expect(lines).toContain('Build')
    expect(row(art, 'Requirements').startsWith('  Requirements')).toBe(true)
  })

  it('draws bars by state and writes the tags after them', () => {
    const art = render(PLAN)
    expect(row(art, 'Requirements')).toMatch(/│░+ +done$/)
    expect(row(art, 'Screens')).toMatch(/│ +▓+ +active$/)
    expect(row(art, 'API')).toMatch(/│ +█+ +crit$/)
    expect(row(art, 'Go/no-go')).toMatch(/│ +◆$/)
  })

  it('places bars one after another along the axis', () => {
    const art = render(PLAN)
    const reqEnd = row(art, 'Requirements').lastIndexOf('░')
    const uiStart = row(art, 'Screens').indexOf('▓')
    const uiEnd = row(art, 'Screens').lastIndexOf('▓')
    const apiStart = row(art, 'API').indexOf('█')
    expect(uiStart).toBe(reqEnd + 1)
    expect(apiStart).toBe(uiEnd + 1)
  })

  it('lines tick marks and labels up under the bars', () => {
    const lines = render(PLAN).split('\n')
    const axis = lines[lines.length - 2]!
    const labels = lines[lines.length - 1]!
    const bar = row(lines.join('\n'), 'Requirements')
    // The axis corner sits under the bars' left border
    expect(axis.indexOf('└')).toBe(bar.indexOf('│'))
    // Each label starts under a tick mark
    for (const match of labels.matchAll(/\d\d\/\d\d/g)) {
      expect(axis[match.index!]).toBe('┬')
    }
  })

  it('draws with ASCII characters only when asked', () => {
    const art = render(PLAN, true)
    expect(art).not.toMatch(/[^\x00-\x7f]/)
    expect(row(art, 'Requirements')).toMatch(/\|-+ +done$/)
    expect(row(art, 'Screens')).toMatch(/\| +=+ +active$/)
    expect(row(art, 'API')).toMatch(/\| +#+ +crit$/)
    expect(row(art, 'Go/no-go')).toMatch(/\| +\*$/)
  })

  it('does not indent tasks of a chart without sections', () => {
    const art = render('gantt\n  dateFormat HH:mm\n  axisFormat %H:%M\n  Task A :09:00, 10m\n  Task B :5m')
    expect(row(art, 'Task A').startsWith('Task A')).toBe(true)
    expect(art).toContain('09:00')
  })

  it('shows a task with no length as one character', () => {
    const art = render('gantt\n  Zero :2024-01-01, 0d\n  Long :2024-01-01, 10d')
    expect(row(art, 'Zero')).toMatch(/│█$/)
  })

  it('colors critical and active bars when colors are on', () => {
    const art = renderMermaidASCII(PLAN, { colorMode: 'truecolor' })
    // CRIT_COLOR #e5484d
    expect(row(art, 'API')).toContain('\x1b[38;2;229;72;77m')
  })

  it('draws a vertical marker as a dotted column with its name above', () => {
    const art = render('gantt\n  First  :a, 2024-01-01, 2d\n  Second :after a, 6d\n  Freeze :vert, 2024-01-05, 0d')
    const lines = art.split('\n')
    const nameLine = lines.find(line => line.includes('Freeze'))!
    const at = nameLine.indexOf('Freeze')
    // The column runs under the name's first letter where no bar covers it
    expect(row(art, 'First')[at]).toBe('┆')
    expect(row(art, 'Second')[at]).toBe('█')
    expect(lines.indexOf(nameLine)).toBeLessThan(lines.indexOf(row(art, 'First')))
  })

  it('draws the marker column in ASCII characters when asked', () => {
    const art = render('gantt\n  First :2024-01-01, 2d\n  Mark :vert, 2024-01-10, 0d', true)
    expect(row(art, 'First')).toMatch(/:$/)
  })
})
