/**
 * Class diagram layout engine (ELK.js).
 *
 * Each class box has 3 compartments:
 *   1. Header (class name + optional annotation)
 *   2. Attributes section
 *   3. Methods section
 */

import type { ElkNode, ElkExtendedEdge } from 'elkjs'
import type { ClassDiagram, ClassNode, ClassMember, PositionedClassDiagram, PositionedClassNode, PositionedClassRelationship } from './types.ts'
import type { RenderOptions, Point } from '../types.ts'
import { estimateTextWidth, estimateMonoTextWidth, FONT_SIZES, FONT_WEIGHTS } from '../styles.ts'
import { measureMultilineText } from '../text-metrics.ts'
import { elkLayoutSync } from '../elk-instance.ts'
import { relationshipEnds } from './parser.ts'

/** Layout constants for class diagrams */
export const CLS = {
  padding: 40,
  boxPadX: 8,
  headerBaseHeight: 32,
  annotationHeight: 16,
  memberRowHeight: 20,
  sectionPadY: 8,
  emptySectionHeight: 8,
  minWidth: 120,
  memberFontSize: 11,
  memberFontWeight: 400,
  nodeSpacing: 40,
  layerSpacing: 60,
} as const

/** The ids of the compound nodes that stand for namespaces in the ELK graph */
const NAMESPACE_PREFIX = '__namespace_'

type ClassSizeMap = Map<string, { width: number; height: number; headerHeight: number; attrHeight: number; methodHeight: number }>

/** Build ELK graph and size map from a class diagram. */
function buildClassElkGraph(
  diagram: ClassDiagram,
  _options: RenderOptions
): { elkGraph: ElkNode; classSizes: ClassSizeMap } {
  const classSizes: ClassSizeMap = new Map()

  for (const cls of diagram.classes) {
    const headerHeight = cls.annotation
      ? CLS.headerBaseHeight + CLS.annotationHeight
      : CLS.headerBaseHeight

    const attrHeight = cls.attributes.length > 0
      ? cls.attributes.length * CLS.memberRowHeight + CLS.sectionPadY
      : CLS.emptySectionHeight

    const methodHeight = cls.methods.length > 0
      ? cls.methods.length * CLS.memberRowHeight + CLS.sectionPadY
      : CLS.emptySectionHeight

    const headerTextW = estimateTextWidth(cls.label, FONT_SIZES.nodeLabel, FONT_WEIGHTS.nodeLabel)
    const maxAttrW = maxMemberWidth(cls.attributes)
    const maxMethodW = maxMemberWidth(cls.methods)
    const width = Math.max(CLS.minWidth, headerTextW + CLS.boxPadX * 2, maxAttrW + CLS.boxPadX * 2, maxMethodW + CLS.boxPadX * 2)
    const height = headerHeight + attrHeight + methodHeight

    classSizes.set(cls.id, { width, height, headerHeight, attrHeight, methodHeight })
  }

  const elkGraph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': String(CLS.nodeSpacing),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(CLS.layerSpacing),
      'elk.padding': `[top=${CLS.padding},left=${CLS.padding},bottom=${CLS.padding},right=${CLS.padding}]`,
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.edgeLabels.placement': 'CENTER',
    },
    children: [],
    edges: [],
  }

  // Namespaces are compound nodes holding their classes, with room for a header as flowchart
  // subgraphs have; edges stay at the root, and ELK routes them across the namespaces
  const namespaceOf = new Map<string, number>()
  diagram.namespaces.forEach((ns, i) => ns.classIds.forEach(id => namespaceOf.set(id, i)))
  const namespaceNodes: ElkNode[] = diagram.namespaces.map((_, i) => ({
    id: `${NAMESPACE_PREFIX}${i}`,
    layoutOptions: { 'elk.padding': '[top=44,left=16,bottom=16,right=16]' },
    children: [],
  }))
  if (namespaceNodes.length > 0) elkGraph.layoutOptions!['elk.hierarchyHandling'] = 'INCLUDE_CHILDREN'

  for (const cls of diagram.classes) {
    const size = classSizes.get(cls.id)!
    const ns = namespaceOf.get(cls.id)
    const parent = ns === undefined ? elkGraph : namespaceNodes[ns]!
    parent.children!.push({ id: cls.id, width: size.width, height: size.height })
  }
  // A namespace without classes is left out, as there is nothing to frame
  elkGraph.children!.push(...namespaceNodes.filter(n => n.children!.length > 0))

  for (let i = 0; i < diagram.relationships.length; i++) {
    const rel = diagram.relationships[i]!
    const edge: ElkExtendedEdge = { id: `e${i}`, sources: [rel.from], targets: [rel.to] }
    if (rel.label) {
      const metrics = measureMultilineText(rel.label, FONT_SIZES.edgeLabel, FONT_WEIGHTS.edgeLabel)
      edge.labels = [{ text: rel.label, width: metrics.width + 8, height: metrics.height + 6 }]
    }
    elkGraph.edges!.push(edge)
  }

  return { elkGraph, classSizes }
}

/** Extract positioned classes and relationships from ELK result. */
function extractClassLayout(
  result: ElkNode,
  diagram: ClassDiagram,
  classSizes: ClassSizeMap
): PositionedClassDiagram {
  const classLookup = new Map<string, ClassNode>()
  for (const cls of diagram.classes) classLookup.set(cls.id, cls)

  const positionedClasses: PositionedClassNode[] = []
  const namespaces: NonNullable<PositionedClassDiagram['namespaces']> = []
  // The classes at the root, and those in namespaces, whose positions are relative to the namespace
  const placed: Array<{ child: ElkNode; dx: number; dy: number }> = []
  for (const child of result.children ?? []) {
    if (child.id.startsWith(NAMESPACE_PREFIX)) {
      const ns = diagram.namespaces[Number(child.id.slice(NAMESPACE_PREFIX.length))]!
      namespaces.push({ name: ns.name, x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 })
      for (const inner of child.children ?? []) placed.push({ child: inner, dx: child.x ?? 0, dy: child.y ?? 0 })
    } else {
      placed.push({ child, dx: 0, dy: 0 })
    }
  }
  for (const { child, dx, dy } of placed) {
    const cls = classLookup.get(child.id)
    if (cls) {
      const size = classSizes.get(cls.id)!
      positionedClasses.push({
        id: cls.id,
        label: cls.label,
        annotation: cls.annotation,
        attributes: cls.attributes,
        methods: cls.methods,
        x: (child.x ?? 0) + dx,
        y: (child.y ?? 0) + dy,
        width: child.width ?? size.width,
        height: child.height ?? size.height,
        headerHeight: size.headerHeight,
        attrHeight: size.attrHeight,
        methodHeight: size.methodHeight,
      })
    }
  }

  // The namespace frame holding both classes, if one does
  const sameNamespace = (from: string, to: string) => {
    const ns = diagram.namespaces.find(n => n.classIds.includes(from) && n.classIds.includes(to))
    return ns === undefined ? undefined : namespaces.find(f => f.name === ns.name)
  }

  const relationships: PositionedClassRelationship[] = []
  for (const elkEdge of result.edges ?? []) {
    // By id, as edges are `e<index>` (buildClassElkGraph)
    const rel = diagram.relationships[Number(elkEdge.id.slice(1))]!
    // ELK gives an edge between two classes of one namespace relative to that namespace
    const home = sameNamespace(rel.from, rel.to)
    const dx = home?.x ?? 0
    const dy = home?.y ?? 0

    const points: Point[] = []
    if (elkEdge.sections && elkEdge.sections.length > 0) {
      const section = elkEdge.sections[0]!
      points.push({ x: section.startPoint.x + dx, y: section.startPoint.y + dy })
      if (section.bendPoints) {
        for (const bp of section.bendPoints) {
          points.push({ x: bp.x + dx, y: bp.y + dy })
        }
      }
      points.push({ x: section.endPoint.x + dx, y: section.endPoint.y + dy })
    }

    let labelPosition: Point | undefined
    if (elkEdge.labels && elkEdge.labels.length > 0) {
      const label = elkEdge.labels[0]!
      if (label.x != null && label.y != null) {
        labelPosition = {
          x: label.x + (label.width ?? 0) / 2 + dx,
          y: label.y + (label.height ?? 0) / 2 + dy,
        }
      }
    }

    relationships.push({
      from: rel.from,
      to: rel.to,
      type: rel.type,
      markerAt: rel.markerAt,
      label: rel.label,
      fromCardinality: rel.fromCardinality,
      toCardinality: rel.toCardinality,
      ...relationshipEnds(rel),
      points,
      labelPosition,
    })
  }

  return {
    width: result.width ?? 600,
    height: result.height ?? 400,
    classes: positionedClasses,
    relationships,
    ...(namespaces.length > 0 ? { namespaces } : {}),
  }
}

/**
 * Lay out a parsed class diagram using ELK.js (synchronous).
 */
export function layoutClassDiagramSync(
  diagram: ClassDiagram,
  options: RenderOptions = {}
): PositionedClassDiagram {
  if (diagram.classes.length === 0) {
    return { width: 0, height: 0, classes: [], relationships: [] }
  }

  const { elkGraph, classSizes } = buildClassElkGraph(diagram, options)
  const result = elkLayoutSync(elkGraph)
  return extractClassLayout(result, diagram, classSizes)
}

/** Calculate the max width of a list of class members (uses mono metrics) */
function maxMemberWidth(members: ClassMember[]): number {
  if (members.length === 0) return 0
  let maxW = 0
  for (const m of members) {
    const text = memberToString(m)
    const w = estimateMonoTextWidth(text, CLS.memberFontSize)
    if (w > maxW) maxW = w
  }
  return maxW
}

/** Convert a class member to its display string */
export function memberToString(m: ClassMember): string {
  const vis = m.visibility ? `${m.visibility} ` : ''
  const name = m.isMethod ? `${m.name}(${m.params || ''})` : m.name
  const type = m.type ? `: ${m.type}` : ''
  return `${vis}${name}${type}`
}
