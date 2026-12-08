import { describe, it, expect } from 'bun:test'
import { renderMermaidSVG } from '../index.ts'
import { measureTextWidth } from '../text-metrics.ts'
import { parseIshikawaDiagram } from '../ishikawa/parser.ts'
import { layoutIshikawaDiagram, ISHIKAWA } from '../ishikawa/layout.ts'
import type { PositionedIshikawa, PositionedIshikawaText } from '../ishikawa/layout.ts'

const DOCS = `ishikawa-beta
    Blurry Photo
    Process
        Out of focus
        Shutter speed too slow
        Protective film not removed
        Beautification filter applied
    User
        Shaky hands
    Equipment
        LENS
            Inappropriate lens
            Damaged lens
            Dirty lens
        SENSOR
            Damaged sensor
            Dirty sensor
    Environment
        Subject moved too quickly
        Too dark`

const JAPANESE = `ishikawa-beta
    WMI が固まる
    メモリ
        コミットの枯渇
        ページファイルが小さい
    プロセス
        MSYS2 の同時起動
        常駐のアプリが多い
    ディスク
        C: の空きが足りない
    設定
        idle compaction の下限が低すぎてトークンが無駄になる`

const DEEP = `ishikawa-beta
  Late delivery
  Kitchen
    Staff
      Short-staffed
        Sick leave
          Flu season
    Equipment
      Oven broken
  Rider
    Traffic
  Customer
    Wrong address
  Restaurant
  Weather
    Rain`

/** Two main causes with eight long names each, which take two lines: the rows would crowd at Mermaid's lengths */
const CROWDED = ['ishikawa-beta', '  処理が遅い', ...['入力', '出力'].flatMap(cause => [
  `  ${cause}`,
  ...Array.from({ length: 8 }, (_, i) => `    ${cause}の${i + 1}番目の原因はとても長い名前で二行になる`),
])].join('\n')

const layout = (text: string) => layoutIshikawaDiagram(parseIshikawaDiagram(text))

interface Rect { left: number; right: number; top: number; bottom: number; what: string }

function textRect(t: PositionedIshikawaText, weight: number, what: string): Rect {
  const width = Math.max(...t.lines.map(line => measureTextWidth(line, ISHIKAWA.fontSize, weight)))
  const left = t.anchor === 'end' ? t.x - width : t.anchor === 'middle' ? t.x - width / 2 : t.x
  return { left, right: left + width, top: t.y - t.lineHeight / 2, bottom: t.y + (t.lines.length - 0.5) * t.lineHeight, what }
}

/** The boxes of the main causes and the names under them, each a rectangle */
function rects(p: PositionedIshikawa): Rect[] {
  const out: Rect[] = []
  for (const c of p.causes) {
    out.push({ left: c.box.x, right: c.box.x + c.box.width, top: c.box.y, bottom: c.box.y + c.box.height, what: c.label.lines.join(' ') })
    for (const t of c.subLabels) out.push(textRect(t, ISHIKAWA.subWeight, t.lines.join(' ')))
  }
  return out
}

const overlap = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('ishikawa – layout', () => {
  it('puts the main causes above and below the spine in turns, each bone off the spine', () => {
    const p = layout(DOCS)
    const spineY = p.spine!.y1
    expect(p.causes).toHaveLength(4)
    p.causes.forEach((c, i) => {
      const bone = c.bones[0]!
      expect(bone.y1).toBe(spineY)
      expect(bone.width).toBe(2)
      // Above for the first of a pair, below for the second, the box's edge at the bone's end
      if (i % 2 === 0) {
        expect(bone.y2).toBeLessThan(spineY)
        expect(c.box.y + c.box.height).toBeCloseTo(bone.y2)
      } else {
        expect(bone.y2).toBeGreaterThan(spineY)
        expect(c.box.y).toBeCloseTo(bone.y2)
      }
      // The arrowhead's tip is on the spine
      expect(c.arrows[0]!.points[0]).toEqual({ x: bone.x1, y: bone.y1 })
    })
  })

  it('draws a bone for every cause under a main cause, horizontal and slanted in turns', () => {
    const p = layout(DOCS)
    const equipment = p.causes[2]!
    // LENS, SENSOR and their five causes
    expect(equipment.bones).toHaveLength(1 + 7)
    const horizontal = equipment.bones.slice(1).filter(b => b.y1 === b.y2)
    expect(horizontal).toHaveLength(2)
    expect(equipment.subLabels.map(t => t.lines.join(' ')).sort()).toEqual(
      ['Damaged lens', 'Damaged sensor', 'Dirty lens', 'Dirty sensor', 'Inappropriate lens', 'LENS', 'SENSOR'].sort())
  })

  it('places each pair left of everything drawn for the pair before it', () => {
    const p = layout(DEEP)
    for (let pair = 1; pair * 2 < p.causes.length; pair++) {
      const before = rects({ ...p, causes: p.causes.slice((pair - 1) * 2, pair * 2) })
      const now = rects({ ...p, causes: p.causes.slice(pair * 2, pair * 2 + 2) })
      expect(Math.max(...now.map(r => r.right))).toBeLessThan(Math.min(...before.map(r => r.left)))
    }
  })

  for (const [name, text] of [['the documentation example', DOCS], ['a Japanese example', JAPANESE], ['a deep tree', DEEP], ['crowded rows of long names', CROWDED]] as const) {
    it(`draws no box or name over another in ${name}`, () => {
      const all = rects(layout(text))
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          expect(overlap(all[i]!, all[j]!) ? `${all[i]!.what} / ${all[j]!.what}` : '').toBe('')
        }
      }
    })
  }

  it('wraps a long name into balanced lines, and breaks at <br>', () => {
    const p = layout(JAPANESE)
    const long = p.causes[3]!.subLabels[0]!
    expect(long.lines.length).toBeGreaterThan(1)
    // Balanced: no line is less than half as wide as the widest
    const widths = long.lines.map(line => measureTextWidth(line, ISHIKAWA.fontSize, ISHIKAWA.subWeight))
    expect(Math.min(...widths)).toBeGreaterThan(Math.max(...widths) / 2)
    const broken = layout('ishikawa-beta\n  E\n  a<br>b')
    expect(broken.causes[0]!.label.lines).toEqual(['a', 'b'])
  })

  it('draws the head alone when there is no cause', () => {
    const p = layout('ishikawa-beta\n  Only the effect')
    expect(p.spine).toBeUndefined()
    expect(p.causes).toHaveLength(0)
    expect(p.head.label.lines.join(' ')).toBe('Only the effect')
  })
})

describe('ishikawa – SVG', () => {
  it('groups each main cause for its own color, and fills the head with the accent', () => {
    const svg = renderMermaidSVG(JAPANESE)
    const groups = [...svg.matchAll(/<g class="ishikawa-cause" data-id="([^"]+)">/g)].map(m => m[1])
    expect(groups).toEqual(['cause-0', 'cause-1', 'cause-2', 'cause-3'])
    expect(svg).toContain('class="ishikawa-head"')
    expect(svg).toContain('class="ishikawa-spine"')
    // The bones, arrowheads and boxes use the default box colors, which a caller can replace per group
    expect(svg).toMatch(/<polygon points="[^"]+" fill="var\(--_node-stroke\)" class="ishikawa-arrow"\/>/)
    expect(svg).toMatch(/<rect [^>]*fill="var\(--_node-fill\)" stroke="var\(--_node-stroke\)"[^>]*class="ishikawa-label-box"/)
    expect(svg).toContain('>WMI が固まる</text>')
  })

  it('reads the header without -beta and in any case, and rejects a name Mermaid reads as the keyword', () => {
    expect(renderMermaidSVG('Ishikawa\n  E\n  a')).toContain('class="ishikawa-cause"')
    expect(() => renderMermaidSVG('ishikawa-beta\n  E\n  ishikawa diagram')).toThrow()
  })
})
