// ============================================================================
// Class diagram types
//
// Models the parsed and positioned representations of a Mermaid class diagram.
// Class diagrams show UML class relationships, inheritance, composition, etc.
// ============================================================================

/** Parsed class diagram — logical structure from mermaid text */
export interface ClassDiagram {
  /** All class definitions */
  classes: ClassNode[]
  /** Relationships between classes */
  relationships: ClassRelationship[]
  /** Optional namespace groupings */
  namespaces: ClassNamespace[]
}

export interface ClassNode {
  id: string
  label: string
  /** Annotation like <<interface>>, <<abstract>>, <<service>>, <<enumeration>> */
  annotation?: string
  /** Class attributes (fields/properties) */
  attributes: ClassMember[]
  /** Class methods (functions) */
  methods: ClassMember[]
}

export interface ClassMember {
  /** Visibility: + public, - private, # protected, ~ package */
  visibility: '+' | '-' | '#' | '~' | ''
  /** Member name */
  name: string
  /** Type annotation (e.g., "String", "int", "void") */
  type?: string
  /** Whether the member is static (underlined in UML) */
  isStatic?: boolean
  /** Whether the member is abstract (italic in UML) */
  isAbstract?: boolean
  /** Whether the member is a method (renders with parentheses) */
  isMethod?: boolean
  /** Method parameters (e.g., "data", "key, val") — only for methods */
  params?: string
}

/** Relationship types following UML conventions */
export type RelationshipType =
  | 'inheritance'   // A <|-- B   (solid line, hollow triangle)
  | 'composition'   // A *-- B    (solid line, filled diamond)
  | 'aggregation'   // A o-- B    (solid line, hollow diamond)
  | 'association'   // A --> B    (solid line, open arrow)
  | 'dependency'    // A ..> B    (dashed line, open arrow)
  | 'realization'   // A ..|> B   (dashed line, hollow triangle)
  | 'link'          // A -- B, A .. B (solid or dashed line, no marker)

/**
 * The marker at one end of a relationship line. Mermaid writes a relation as an
 * optional marker, a line (`--` solid, `..` dashed) and an optional marker, so each
 * end has its own: `<|`/`|>` triangle, `*` filled diamond, `o` diamond, `<`/`>`
 * arrow, `()` lollipop.
 */
export type ClassEndMarker = 'none' | 'triangle' | 'filled-diamond' | 'diamond' | 'arrow' | 'lollipop'

export interface ClassRelationship {
  from: string
  to: string
  type: RelationshipType
  /**
   * Which end of the relationship line has the UML marker (triangle, diamond, arrow).
   * Determined by the arrow syntax direction:
   *   - Prefix markers like `<|--`, `*--`, `o--` → 'from' (marker on left/from side)
   *   - Suffix markers like `..|>`, `-->`, `..>`, `--*`, `--o` → 'to' (marker on right/to side)
   */
  markerAt: 'from' | 'to'
  /** Label on the relationship line */
  label?: string
  /** Cardinality at the "from" end (e.g., "1", "*", "0..1") */
  fromCardinality?: string
  /** Cardinality at the "to" end */
  toCardinality?: string
  /**
   * The markers at the two ends and the line's style, as written. The parser sets
   * them; where they are left out (relationships built in code), they follow from
   * `type` and `markerAt` (see relationshipEnds in parser.ts).
   */
  fromEnd?: ClassEndMarker
  toEnd?: ClassEndMarker
  dashed?: boolean
}

export interface ClassNamespace {
  name: string
  classIds: string[]
}

// ============================================================================
// Positioned class diagram — ready for SVG rendering
// ============================================================================

export interface PositionedClassDiagram {
  width: number
  height: number
  classes: PositionedClassNode[]
  relationships: PositionedClassRelationship[]
  /** The frames of the namespaces, drawn behind their classes */
  namespaces?: Array<{ name: string; x: number; y: number; width: number; height: number }>
}

export interface PositionedClassNode {
  id: string
  label: string
  annotation?: string
  attributes: ClassMember[]
  methods: ClassMember[]
  x: number
  y: number
  width: number
  height: number
  /** Height of the header section (name + annotation) */
  headerHeight: number
  /** Height of the attributes section */
  attrHeight: number
  /** Height of the methods section */
  methodHeight: number
}

export interface PositionedClassRelationship {
  from: string
  to: string
  type: RelationshipType
  /** Which end of the line has the UML marker — propagated from ClassRelationship */
  markerAt: 'from' | 'to'
  label?: string
  fromCardinality?: string
  toCardinality?: string
  /** The markers at the two ends and the line's style — propagated from ClassRelationship */
  fromEnd?: ClassEndMarker
  toEnd?: ClassEndMarker
  dashed?: boolean
  /** Path points from source to target */
  points: Array<{ x: number; y: number }>
  /** Dagre-computed label center position (avoids overlaps between nearby edges) */
  labelPosition?: { x: number; y: number }
}
