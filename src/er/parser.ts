import type { ErDiagram, ErEntity, ErAttribute, ErRelationship, Cardinality } from './types.ts'
import { normalizeBrTags } from '../multiline-utils.ts'

// ============================================================================
// ER diagram parser
//
// Parses Mermaid erDiagram syntax into an ErDiagram structure.
//
// Supported syntax:
//   CUSTOMER ||--o{ ORDER : places
//   CUSTOMER only one to zero or more ORDER : places
//   "LINE ITEM" ||--|| p[Product] : "is for"
//   CUSTOMER {
//     string name PK
//     int age
//     string email UK "user email"
//   }
//
// Cardinality notation (either side; the words are Mermaid's aliases):
//   ||  exactly one    (also one, only one, 1)
//   o|  zero or one    (also |o, zero or one, one or zero)
//   }|  one or more    (also |{, one or more, one or many, many(1), 1+)
//   o{  zero or more   (also }o, zero or more, zero or many, many, many(0), 0+)
//
// Line style:
//   --  identifying (solid line; also to)
//   ..  non-identifying (dashed line; also .- -. optionally to)
// ============================================================================

/**
 * Parse a Mermaid ER diagram.
 * Expects the first line to be "erDiagram".
 */
export function parseErDiagram(lines: string[]): ErDiagram {
  const diagram: ErDiagram = {
    entities: [],
    relationships: [],
  }

  // Track entities by ID for deduplication
  const entityMap = new Map<string, ErEntity>()
  // Track entity body parsing
  let currentEntity: ErEntity | null = null

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!

    // --- Inside entity body ---
    if (currentEntity) {
      if (line === '}') {
        currentEntity = null
        continue
      }

      // Attribute line: type name [PK|FK|UK] ["comment"]
      const attr = parseAttribute(line)
      if (attr) {
        currentEntity.attributes.push(attr)
      }
      continue
    }

    // --- Statements read by Mermaid but not drawn here (title, styles, subgraphs) ---
    if (SKIPPED_STATEMENT.test(line)) continue

    // --- Entity on its own: `ENTITY`, `ENTITY {`, `ENTITY {}`, with `[Alias]` and `:::class` ---
    // Mermaid draws an entity named on its own line too; `{` opens its attributes
    const entityMatch = line.match(ENTITY_LINE)
    if (entityMatch) {
      const id = unquote(entityMatch[1]!)
      const entity = ensureEntity(entityMap, id)
      if (entityMatch[2] !== undefined) entity.label = normalizeBrTags(unquote(entityMatch[2]))
      if (entityMatch[3] === '{') currentEntity = entity
      continue
    }

    // --- Relationship: `ENTITY1 cardinality1--cardinality2 ENTITY2 : label` ---
    const rel = parseRelationshipLine(line)
    if (rel) {
      // Ensure both entities exist
      ensureEntity(entityMap, rel.entity1)
      ensureEntity(entityMap, rel.entity2)
      diagram.relationships.push(rel)
      continue
    }

    // A relationship or an entity block that could not be read was dropped before, with the
    // relationship or the entity and its attributes; Mermaid fails on it, and so does this,
    // so the diagram is left as code
    if (RELATIONSHIP_LIKE.test(line)) throw new Error(`Unreadable relationship: "${line}"`)
    if (/\{\s*$/.test(line)) throw new Error(`Unreadable entity: "${line}"`)
  }

  diagram.entities = [...entityMap.values()]
  return diagram
}

/** Ensure an entity exists in the map */
function ensureEntity(entityMap: Map<string, ErEntity>, id: string): ErEntity {
  let entity = entityMap.get(id)
  if (!entity) {
    entity = { id, label: id, attributes: [] }
    entityMap.set(id, entity)
  }
  return entity
}

/** Parse an attribute line inside an entity block */
function parseAttribute(line: string): ErAttribute | null {
  // Format: type name [PK|FK|UK [...]] ["comment"]
  const match = line.match(/^(\S+)\s+(\S+)(?:\s+(.+))?$/)
  if (!match) return null

  const type = match[1]!
  const name = match[2]!
  const rest = match[3]?.trim() ?? ''

  // Extract key constraints (PK, FK, UK) and optional comment
  const keys: ErAttribute['keys'] = []
  let comment: string | undefined

  // Extract quoted comment first (supports <br> tags)
  const commentMatch = rest.match(/"([^"]*)"/)
  if (commentMatch) {
    comment = normalizeBrTags(commentMatch[1]!)
  }

  // Extract key constraints
  const restWithoutComment = rest.replace(/"[^"]*"/, '').trim()
  for (const part of restWithoutComment.split(/\s+/)) {
    const upper = part.toUpperCase()
    if (upper === 'PK' || upper === 'FK' || upper === 'UK') {
      keys.push(upper as 'PK' | 'FK' | 'UK')
    }
  }

  return { type, name, keys, comment }
}

// The words Mermaid's lexer (erDiagram.jison) reads, case ignored as there.
// An entity name is quoted (spaces allowed) or a run of letters, digits and `-` `_` `*` `.`
const NAME = String.raw`"[^"]*"|(?:[^\x00-\x7F]|[\w\-*.])+`
// `:::class` after a name sets a style, which is not drawn
const CLASSES = String.raw`(?:\s*:::[\w\-,]+)?`
// Cardinalities, the longer words first so `one or more` is not read as `one`
const CARDINALITY = String.raw`one or zero|one or more|one or many|zero or one|zero or more|zero or many|only one|many\(0\)|many\(1\)|many|one|1\+|0\+|1|\|o|\}o|\}\||\|\||o\||o\{|\|\{|u`
const LINE_STYLE = String.raw`optionally to|to|--|\.\.|\.-|-\.`

const RELATIONSHIP = new RegExp(
  `^(${NAME})${CLASSES}\\s*(${CARDINALITY})\\s*(${LINE_STYLE})\\s*(${CARDINALITY})\\s*(${NAME})${CLASSES}\\s*:\\s*(.+)$`,
  'i'
)
const ENTITY_LINE = new RegExp(`^(${NAME})(?:\\s*\\[\\s*(${NAME})\\s*\\])?${CLASSES}\\s*(\\{\\s*\\}|\\{)?$`, 'i')
// A line style between two words, as a relationship has
const RELATIONSHIP_LIKE = /--|\.\.|\.-|-\.|\sto\s/i
// Statements read by Mermaid but not drawn here
const SKIPPED_STATEMENT = /^(?:title|accTitle|accDescr|direction|classDef|class|style|subgraph|end)\b/i

/** A name with its quotes taken off */
function unquote(name: string): string {
  return name.startsWith('"') && name.endsWith('"') && name.length >= 2 ? name.slice(1, -1) : name
}

/**
 * Parse a relationship line, as Mermaid's grammar reads it: name, cardinality,
 * line style, cardinality, name, `:` and the label.
 *
 * Cardinalities (either side, in symbols or words):
 *   ||  |o  o|  }|  |{  }o  o{, and one, only one, 1, zero or one, one or zero,
 *   zero or more, zero or many, many, many(0), 0+, one or more, one or many, many(1), 1+
 * Line style: -- or to (identifying), .. .- -. or optionally to (non-identifying)
 *
 * Full pattern example: CUSTOMER ||--o{ ORDER : places
 */
function parseRelationshipLine(line: string): ErRelationship | null {
  const match = line.match(RELATIONSHIP)
  if (!match) return null

  const entity1 = unquote(match[1]!)
  const cardinality1 = parseCardinality(match[2]!)
  const lineStyle = match[3]!.toLowerCase()
  const cardinality2 = parseCardinality(match[4]!)
  const entity2 = unquote(match[5]!)
  // Strip surrounding quotes if present, then normalize br tags
  const rawLabel = match[6]!.trim().replace(/^["']|["']$/g, '')
  const label = normalizeBrTags(rawLabel)
  const identifying = lineStyle === '--' || lineStyle === 'to'

  return { entity1, entity2, cardinality1, cardinality2, label, identifying }
}

/** Parse a cardinality, in symbols or words, into a Cardinality type */
function parseCardinality(str: string): Cardinality {
  switch (str.toLowerCase()) {
    case '||': case 'one': case 'only one': case '1':
      return 'one'
    case '|o': case 'o|': case 'zero or one': case 'one or zero':
      return 'zero-one'
    case '}|': case '|{': case 'one or more': case 'one or many': case 'many(1)': case '1+':
      return 'many'
    case '}o': case 'o{': case 'zero or more': case 'zero or many': case 'many': case 'many(0)': case '0+':
      return 'zero-many'
  }
  // `u` (MD_PARENT) has no marker here: fail, so the diagram is left as code rather than drawn with another
  throw new Error(`Cardinality "${str}" is not drawn`)
}
