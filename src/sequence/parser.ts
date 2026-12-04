import type { SequenceDiagram, Actor, Message, Block, Note, ArrowHead, ParticipantBox } from './types.ts'
import { normalizeBrTags } from '../multiline-utils.ts'

// ============================================================================
// Sequence diagram parser
//
// Parses Mermaid sequenceDiagram syntax into a SequenceDiagram structure.
//
// Supported syntax:
//   participant A as Alice
//   actor B as Bob
//   A->>B: Solid arrow             A-->>B: Dashed arrow
//   A->B: Solid line, no head      A-->B: Dashed line, no head
//   A-xB: Solid line, cross        A--xB: Dashed line, cross
//   A-)B: Async (open arrow)       A--)B: Dashed async
//   A<<->>B, A<<-->>B: Arrows at both ends
//   A->>+B: Activate target
//   A-->>-B: Deactivate source
//   activate A / deactivate A
//   autonumber [start [step]] / autonumber off
//   loop Label ... end
//   alt Label ... else Label ... end
//   opt Label ... end
//   par Label ... and Label ... end   (par_over is read as par)
//   critical Label ... option Label ... end
//   break Label ... end   rect Color ... end
//   create participant C (the next message, to C, creates it)
//   destroy C (the next message, to or from C, destroys it)
//   Note left of A: Text
//   Note right of A: Text
//   Note over A,B: Text
// ============================================================================

/**
 * Parse a Mermaid sequence diagram.
 * Expects the first line to be "sequenceDiagram".
 */
export function parseSequenceDiagram(lines: string[]): SequenceDiagram {
  const diagram: SequenceDiagram = {
    actors: [],
    messages: [],
    blocks: [],
    notes: [],
  }

  // Track actor IDs to auto-create actors referenced in messages
  const actorIds = new Set<string>()
  // Track block nesting with a stack
  const blockStack: Array<{ type: Block['type']; label: string; startIndex: number; dividers: Block['dividers'] }> = []
  // `autonumber`: whether messages are numbered, the next number and the step
  const numbering = { on: false, next: 1, step: 1 }

  // The `box` being read: Mermaid's boxes hold participant declarations and do not nest
  let openBox: ParticipantBox | undefined
  // `create` / `destroy` waiting for the message that creates or destroys the actor
  let pendingCreate: string | undefined
  let pendingDestroy: string | undefined

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!

    // --- box [color] Label … end: a group of the participants declared in it ---
    const boxMatch = line.match(/^box\b\s*(.*)$/i)
    if (boxMatch) {
      if (openBox) throw new Error('"box" inside a box')
      openBox = { label: normalizeBrTags(boxLabel(boxMatch[1]!.trim())), actorIds: [] }
      continue
    }
    if (openBox && /^end$/i.test(line)) {
      diagram.boxes ??= []
      diagram.boxes.push(openBox)
      openBox = undefined
      continue
    }

    // --- Participant / Actor declaration ---
    // "participant A as Alice" or "participant Alice"
    // "actor B as Bob" or "actor Bob"
    // "create participant C as Carol": C is created by the next message, which must go to it
    const actorMatch = line.match(/^(create\s+)?(participant|actor)\s+(\S+?)(?:\s+as\s+(.+))?$/)
    if (actorMatch) {
      const type = actorMatch[2] as 'participant' | 'actor'
      const id = actorMatch[3]!
      const rawLabel = actorMatch[4]?.trim() ?? id
      const label = normalizeBrTags(rawLabel)
      if (actorMatch[1] !== undefined) {
        // Mermaid fails on creating an actor that already exists, even one used only in a message
        if (actorIds.has(id)) throw new Error(`"create" of "${id}", which already exists`)
        pendingCreate = id
      }
      if (!actorIds.has(id)) {
        actorIds.add(id)
        diagram.actors.push({ id, label, type })
      }
      if (openBox && !diagram.boxes?.some(b => b.actorIds.includes(id))) openBox.actorIds.push(id)
      continue
    }

    // --- destroy X: X is destroyed by the next message, which must go to or come from it ---
    const destroyMatch = line.match(/^destroy\s+(\S+)$/)
    if (destroyMatch) {
      pendingDestroy = destroyMatch[1]!
      continue
    }

    // --- Note ---
    // "Note left of A: text" / "Note right of A: text" / "Note over A,B: text"
    const noteMatch = line.match(/^Note\s+(left of|right of|over)\s+([^:]+):\s*(.+)$/i)
    if (noteMatch) {
      const posStr = noteMatch[1]!.toLowerCase()
      const actorsStr = noteMatch[2]!.trim()
      const text = normalizeBrTags(noteMatch[3]!.trim())
      const noteActorIds = actorsStr.split(',').map(s => s.trim())

      // Ensure actors exist
      for (const aid of noteActorIds) {
        ensureActor(diagram, actorIds, aid)
      }

      let position: 'left' | 'right' | 'over' = 'over'
      if (posStr === 'left of') position = 'left'
      else if (posStr === 'right of') position = 'right'

      diagram.notes.push({
        actorIds: noteActorIds,
        text,
        position,
        afterIndex: diagram.messages.length - 1,
      })
      continue
    }

    // --- Block start: loop, alt, opt, par, par_over, critical, break, rect ---
    // As in Mermaid's lexer, a keyword ends at a word boundary (`option` is not `opt`,
    // `android->>B` is a message) and its case is ignored. par_over is drawn as par.
    const blockMatch = line.match(/^(loop|alt|opt|par_over|par|critical|break|rect)\b\s*(.*)$/i)
    if (blockMatch) {
      const keyword = blockMatch[1]!.toLowerCase()
      const blockType = (keyword === 'par_over' ? 'par' : keyword) as Block['type']
      const rawBlockLabel = blockMatch[2]?.trim() ?? ''
      const label = normalizeBrTags(rawBlockLabel)
      blockStack.push({
        type: blockType,
        label,
        startIndex: diagram.messages.length,
        dividers: [],
      })
      continue
    }

    // --- Block divider: else (alt), and (par), option (critical) ---
    // Mermaid's grammar takes each divider only in its own block, the innermost one open,
    // and fails elsewhere: so does this, and the diagram is left as code rather than drawn
    // with a block missing
    const dividerMatch = line.match(/^(else|and|option)\b\s*(.*)$/i)
    if (dividerMatch) {
      const keyword = dividerMatch[1]!.toLowerCase()
      const open = blockStack[blockStack.length - 1]
      if (open === undefined || open.type !== DIVIDER_BLOCK[keyword]) {
        throw new Error(`"${keyword}" outside a ${DIVIDER_BLOCK[keyword]} block`)
      }
      const rawDividerLabel = dividerMatch[2]?.trim() ?? ''
      const label = normalizeBrTags(rawDividerLabel)
      open.dividers.push({
        index: diagram.messages.length,
        label,
      })
      continue
    }

    // --- Block end ---
    // An `end` without an open block is an error in Mermaid too
    if (/^end$/i.test(line)) {
      const completed = blockStack.pop()
      if (completed === undefined) throw new Error('"end" without an open block')
      diagram.blocks.push({
        type: completed.type,
        label: completed.label,
        startIndex: completed.startIndex,
        endIndex: Math.max(diagram.messages.length - 1, completed.startIndex),
        dividers: completed.dividers,
      })
      continue
    }

    // --- autonumber [start [step]] / autonumber off ---
    const autoMatch = line.match(/^autonumber(?:\s+(off|\d+)(?:\s+(\d+))?)?$/)
    if (autoMatch) {
      if (autoMatch[1] === 'off') {
        numbering.on = false
      } else {
        numbering.on = true
        if (autoMatch[1] !== undefined) numbering.next = Number(autoMatch[1])
        if (autoMatch[2] !== undefined) numbering.step = Number(autoMatch[2])
      }
      continue
    }

    // --- activate X / deactivate X ---
    const activationMatch = line.match(/^(activate|deactivate)\s+(.+)$/)
    if (activationMatch) {
      const actorId = activationMatch[2]!.trim()
      ensureActor(diagram, actorIds, actorId)
      diagram.activationEvents ??= []
      diagram.activationEvents.push({
        actorId,
        activate: activationMatch[1] === 'activate',
        afterIndex: diagram.messages.length - 1,
      })
      continue
    }

    // --- Message ---
    // Format: FROM ARROW [+|-]TO: LABEL, with Mermaid's arrows (longest first so
    // `-->>` is not read as `-->` and a `>`): ->> -->> <<->> <<-->> -> --> -x --x -) --)
    const msgMatch = line.match(
      /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*([^:]+?)\s*:\s*(.*)$/
    )
    if (msgMatch) {
      const from = msgMatch[1]!.trim()
      const arrow = msgMatch[2]!
      const activationMark = msgMatch[3]
      const to = msgMatch[4]!
      const label = normalizeBrTags(msgMatch[5]!.trim())

      // Ensure both actors exist
      ensureActor(diagram, actorIds, from)
      ensureActor(diagram, actorIds, to)

      const msg: Message = {
        from,
        to,
        label,
        lineStyle: arrow.includes('--') ? 'dashed' : 'solid',
        arrowHead: arrowHeadOf(arrow),
      }
      if (arrow.startsWith('<<')) msg.bidirectional = true
      if (numbering.on) {
        msg.number = numbering.next
        numbering.next += numbering.step
      }

      // Activation/deactivation via +/- prefix on target
      if (activationMark === '+') msg.activate = true
      if (activationMark === '-') msg.deactivate = true

      // The message after `create` / `destroy`: as in Mermaid's sequenceDb, it must involve
      // the actor, and a pending `create` is checked before a pending `destroy`
      if (pendingCreate !== undefined) {
        if (to !== pendingCreate) throw new Error(`"create" of "${pendingCreate}" without a message to it`)
        diagram.actors.find(a => a.id === pendingCreate)!.createdAt = diagram.messages.length
        pendingCreate = undefined
      } else if (pendingDestroy !== undefined) {
        if (to !== pendingDestroy && from !== pendingDestroy) {
          throw new Error(`"destroy" of "${pendingDestroy}" without a message to or from it`)
        }
        diagram.actors.find(a => a.id === pendingDestroy)!.destroyedAt = diagram.messages.length
        pendingDestroy = undefined
      }

      diagram.messages.push(msg)
      continue
    }
  }

  // A block left open was dropped before, with its frame; Mermaid fails on it
  const unclosed = blockStack[blockStack.length - 1]
  if (unclosed !== undefined) throw new Error(`"${unclosed.type}" block without "end"`)
  if (openBox) throw new Error('"box" without "end"')

  return diagram
}

/**
 * A box's label, without the colour Mermaid reads first when the first word is one
 * (a CSS colour name, `transparent`, `#…`, or `rgb(…)` and the like): `box Aqua Front` is labelled `Front`
 */
function boxLabel(text: string): string {
  const fn = text.match(/^(?:rgba?|hsla?)\([^)]*\)\s*(.*)$/i)
  if (fn) return fn[1]!
  const [first = '', ...rest] = text.split(/\s+/)
  const isColour = /^#[0-9a-f]{3,8}$/i.test(first) || CSS_COLOUR_NAMES.has(first.toLowerCase())
  return isColour ? rest.join(' ') : text
}

/** CSS colour names, and `transparent`, as a box's colour may be written */
const CSS_COLOUR_NAMES = new Set((
  'transparent aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
  'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod ' +
  'darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
  'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue ' +
  'firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew ' +
  'hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
  'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray ' +
  'lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid ' +
  'mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
  'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
  'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown ' +
  'royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow ' +
  'springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' '))

/** The block each divider belongs to */
const DIVIDER_BLOCK: Record<string, Block['type']> = { else: 'alt', and: 'par', option: 'critical' }

/** The head an arrow draws where the message arrives */
function arrowHeadOf(arrow: string): ArrowHead {
  if (arrow.endsWith('>>')) return 'filled'
  if (arrow.endsWith(')')) return 'open'
  if (arrow.endsWith('x')) return 'cross'
  // -> and --> are lines without a head
  return 'none'
}

/** Ensure an actor exists, creating a default participant if not */
function ensureActor(diagram: SequenceDiagram, actorIds: Set<string>, id: string): void {
  if (!actorIds.has(id)) {
    actorIds.add(id)
    diagram.actors.push({ id, label: id, type: 'participant' })
  }
}
