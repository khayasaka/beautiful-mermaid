import type { ClassDiagram, ClassNode, ClassRelationship, ClassMember, RelationshipType, ClassNamespace, ClassEndMarker } from './types.ts'
import { normalizeBrTags } from '../multiline-utils.ts'

// ============================================================================
// Class diagram parser
//
// Parses Mermaid classDiagram syntax into a ClassDiagram structure.
//
// Supported syntax:
//   class Animal { +String name; +eat() void }
//   class Shape { <<abstract>> }
//   Animal <|-- Dog           (inheritance)
//   Car *-- Engine            (composition)
//   Car o-- Wheel             (aggregation)
//   A --> B                   (association)
//   A ..> B                   (dependency)
//   A ..|> B                  (realization)
//   A "1" --> "*" B : label   (with cardinality + label)
//   Animal : +String name     (inline attribute)
//   namespace MyNamespace { class A { } }
// ============================================================================

/**
 * Parse a Mermaid class diagram.
 * Expects the first line to be "classDiagram".
 */
export function parseClassDiagram(lines: string[]): ClassDiagram {
  const diagram: ClassDiagram = {
    classes: [],
    relationships: [],
    namespaces: [],
  }

  // Track classes by ID for deduplication
  const classMap = new Map<string, ClassNode>()
  // Track namespace nesting
  let currentNamespace: ClassNamespace | null = null
  // Track class body parsing
  let currentClass: ClassNode | null = null
  let braceDepth = 0

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!

    // --- Inside a class body block ---
    if (currentClass && braceDepth > 0) {
      if (line === '}') {
        braceDepth--
        if (braceDepth === 0) {
          currentClass = null
        }
        continue
      }

      // Check for annotation like <<interface>>
      const annotMatch = line.match(/^<<(\w+)>>$/)
      if (annotMatch) {
        currentClass.annotation = annotMatch[1]!
        continue
      }

      // Parse member: visibility, name, type, optional parens for method
      const member = parseMember(line)
      if (member) {
        if (member.isMethod) {
          currentClass.methods.push(member.member)
        } else {
          currentClass.attributes.push(member.member)
        }
      }
      continue
    }

    // --- Namespace block start ---
    const nsMatch = line.match(/^namespace\s+(\S+)\s*\{$/)
    if (nsMatch) {
      currentNamespace = { name: nsMatch[1]!, classIds: [] }
      continue
    }

    // --- Namespace end ---
    if (line === '}' && currentNamespace) {
      diagram.namespaces.push(currentNamespace)
      currentNamespace = null
      continue
    }

    // --- Class block start: `class ClassName {` or `class ClassName` ---
    const classBlockMatch = line.match(/^class\s+(\S+?)(?:\s*~(\w+)~)?\s*\{$/)
    if (classBlockMatch) {
      const id = classBlockMatch[1]!
      const generic = classBlockMatch[2]
      const cls = ensureClass(classMap, id)
      if (generic) {
        cls.label = `${id}<${generic}>`
      }
      currentClass = cls
      braceDepth = 1
      if (currentNamespace) {
        currentNamespace.classIds.push(id)
      }
      continue
    }

    // --- Standalone class declaration (no body): `class ClassName` ---
    const classOnlyMatch = line.match(/^class\s+(\S+?)(?:\s*~(\w+)~)?\s*$/)
    if (classOnlyMatch) {
      const id = classOnlyMatch[1]!
      const generic = classOnlyMatch[2]
      const cls = ensureClass(classMap, id)
      if (generic) {
        cls.label = `${id}<${generic}>`
      }
      if (currentNamespace) {
        currentNamespace.classIds.push(id)
      }
      continue
    }

    // --- Inline annotation: `class ClassName { <<interface>> }` (single line) ---
    const inlineAnnotMatch = line.match(/^class\s+(\S+?)\s*\{\s*<<(\w+)>>\s*\}$/)
    if (inlineAnnotMatch) {
      const cls = ensureClass(classMap, inlineAnnotMatch[1]!)
      cls.annotation = inlineAnnotMatch[2]!
      continue
    }

    // --- Inline attribute: `ClassName : +String name` ---
    const inlineAttrMatch = line.match(/^(\S+?)\s*:\s*(.+)$/)
    if (inlineAttrMatch) {
      // Make sure this isn't a relationship line (those have arrows)
      const rest = inlineAttrMatch[2]!
      if (!rest.match(/<\|--|--|\*--|o--|-->|\.\.>|\.\.\|>/)) {
        const cls = ensureClass(classMap, inlineAttrMatch[1]!)
        const member = parseMember(rest)
        if (member) {
          if (member.isMethod) {
            cls.methods.push(member.member)
          } else {
            cls.attributes.push(member.member)
          }
        }
        continue
      }
    }

    // --- Relationship ---
    // Pattern: [FROM] ["card"] [MARKER]LINE[MARKER] ["card"] [TO] [: label]
    // Lines: -- (solid), .. (dashed); markers on either end: <| |> * o < > ()
    const rel = parseRelationship(line)
    if (rel) {
      // Ensure both classes exist
      ensureClass(classMap, rel.from)
      ensureClass(classMap, rel.to)
      diagram.relationships.push(rel)
      continue
    }
  }

  diagram.classes = [...classMap.values()]
  return diagram
}

/** Ensure a class exists in the map, creating a default if needed */
function ensureClass(classMap: Map<string, ClassNode>, id: string): ClassNode {
  let cls = classMap.get(id)
  if (!cls) {
    cls = { id, label: id, attributes: [], methods: [] }
    classMap.set(id, cls)
  }
  return cls
}

/** Parse a class member line (attribute or method) */
function parseMember(line: string): { member: ClassMember; isMethod: boolean } | null {
  const trimmed = line.trim().replace(/;$/, '')
  if (!trimmed) return null

  // Extract visibility prefix
  let visibility: ClassMember['visibility'] = ''
  let rest = trimmed
  if (/^[+\-#~]/.test(rest)) {
    visibility = rest[0] as ClassMember['visibility']
    rest = rest.slice(1).trim()
  }

  // Check if it's a method (has parentheses)
  const methodMatch = rest.match(/^(.+?)\(([^)]*)\)(?:\s*(.+))?$/)
  if (methodMatch) {
    const name = methodMatch[1]!.trim()
    const params = methodMatch[2]?.trim() || undefined // Store the parameter string
    const type = methodMatch[3]?.trim()
    // Check for static ($) or abstract (*) markers
    const isStatic = name.endsWith('$') || rest.includes('$')
    const isAbstract = name.endsWith('*') || rest.includes('*')
    return {
      member: {
        visibility,
        name: name.replace(/[$*]$/, ''),
        type: type || undefined,
        isStatic,
        isAbstract,
        isMethod: true,
        params,
      },
      isMethod: true,
    }
  }

  // It's an attribute: [Type] name or name Type
  // Common patterns: "String name", "+int age", "name"
  const parts = rest.split(/\s+/)
  let name: string
  let type: string | undefined

  if (parts.length >= 2) {
    // "Type name" pattern
    type = parts[0]
    name = parts.slice(1).join(' ')
  } else {
    name = parts[0] ?? rest
  }

  const isStatic = name.endsWith('$')
  const isAbstract = name.endsWith('*')

  return {
    member: {
      visibility,
      name: name.replace(/[$*]$/, ''),
      type: type || undefined,
      isStatic,
      isAbstract,
      isMethod: false,
    },
    isMethod: false,
  }
}

/** Parse a relationship line into a ClassRelationship */
function parseRelationship(line: string): ClassRelationship | null {
  // Relationship regex — Mermaid's relation: an optional marker, a line, an optional marker
  // Pattern: FROM ["card"] [marker]LINE[marker] ["card"] TO [: label]
  const match = line.match(
    /^(\S+?)\s+(?:"([^"]*?)"\s+)?(<\||\*|o|<|\(\))?(--|\.\.)(\|>|\*|o|>|\(\))?\s+(?:"([^"]*?)"\s+)?(\S+?)(?:\s*:\s*(.+))?$/
  )
  if (!match) return null

  const from = match[1]!
  const rawFromCardinality = match[2]
  const fromCardinality = rawFromCardinality ? normalizeBrTags(rawFromCardinality) : undefined
  const fromEnd = END_MARKERS[match[3] ?? ''] ?? 'none'
  const dashed = match[4] === '..'
  const toEnd = END_MARKERS[match[5] ?? ''] ?? 'none'
  const rawToCardinality = match[6]
  const toCardinality = rawToCardinality ? normalizeBrTags(rawToCardinality) : undefined
  const to = match[7]!
  const rawLabel = match[8]?.trim()
  const label = rawLabel ? normalizeBrTags(rawLabel) : undefined

  const { type, markerAt } = summarizeEnds(fromEnd, toEnd, dashed)
  return { from, to, type, markerAt, label, fromCardinality, toCardinality, fromEnd, toEnd, dashed }
}

/** The marker each written end stands for */
const END_MARKERS: Record<string, ClassEndMarker> = {
  '<|': 'triangle', '|>': 'triangle',
  '*': 'filled-diamond',
  'o': 'diamond',
  '<': 'arrow', '>': 'arrow',
  '()': 'lollipop',
}

/** Which marker names a relationship's type when its ends differ, the first listed winning */
const MARKER_RANK: ClassEndMarker[] = ['triangle', 'filled-diamond', 'diamond', 'arrow', 'lollipop', 'none']

/**
 * The relationship type and marker side that summarize a relation's two ends, as the
 * single-marker arrows were read before (`<|--` inheritance at 'from', `-->`
 * association at 'to', `..>` dependency, `..|>` realization…). A relation with no
 * marker is a 'link'. Renderers draw both ends from fromEnd and toEnd.
 */
function summarizeEnds(fromEnd: ClassEndMarker, toEnd: ClassEndMarker, dashed: boolean): { type: RelationshipType; markerAt: 'from' | 'to' } {
  const markerAt = MARKER_RANK.indexOf(fromEnd) < MARKER_RANK.indexOf(toEnd) ? 'from' : 'to'
  const marker = markerAt === 'from' ? fromEnd : toEnd
  switch (marker) {
    case 'triangle': return { type: dashed ? 'realization' : 'inheritance', markerAt }
    case 'filled-diamond': return { type: 'composition', markerAt }
    case 'diamond': return { type: 'aggregation', markerAt }
    case 'arrow': return { type: dashed ? 'dependency' : 'association', markerAt }
    default: return { type: 'link', markerAt }
  }
}

/**
 * The markers at a relationship's two ends and its line style. The parser sets them;
 * a relationship built without them gets them from its type and marker side.
 */
export function relationshipEnds(rel: Pick<ClassRelationship, 'type' | 'markerAt' | 'fromEnd' | 'toEnd' | 'dashed'>): {
  fromEnd: ClassEndMarker
  toEnd: ClassEndMarker
  dashed: boolean
} {
  if (rel.fromEnd !== undefined || rel.toEnd !== undefined) {
    return { fromEnd: rel.fromEnd ?? 'none', toEnd: rel.toEnd ?? 'none', dashed: rel.dashed ?? false }
  }
  const byType: Record<RelationshipType, ClassEndMarker> = {
    inheritance: 'triangle', realization: 'triangle',
    composition: 'filled-diamond', aggregation: 'diamond',
    association: 'arrow', dependency: 'arrow',
    link: 'none',
  }
  const marker = byType[rel.type]
  return {
    fromEnd: rel.markerAt === 'from' ? marker : 'none',
    toEnd: rel.markerAt === 'to' ? marker : 'none',
    dashed: rel.dashed ?? (rel.type === 'dependency' || rel.type === 'realization'),
  }
}
