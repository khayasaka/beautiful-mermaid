// ============================================================================
// ASCII renderer — subgraphs drawn as sections of their own
//
// The grid layout draws a subgraph as a frame around its nodes' cells, laid out
// with every other node, and has no node for the subgraph itself. So an edge to
// or from a subgraph (a state diagram's transition to a composite state, or a
// flowchart's X --> S where S is a subgraph) was dropped, and in a state diagram
// a state outside a composite could land inside its frame. Box drawing changed
// the diagram's meaning.
//
// So such a subgraph is "split": where it stands, it is drawn as a box the edges
// attach to, and its contents are drawn below in a frame titled with its name, in
// a section of their own, its own split subgraphs again as boxes, and so on down,
// in document order:
//
//   ●            ┌ Active ─────┐
//   ▼            │ ● → Low     │
//   Active       └─────────────┘
//   ▼
//   Done
//
// A state diagram splits every composite state; a flowchart splits only the
// subgraphs an edge points to, and keeps the others as frames, as before, since a
// flowchart's edges often join nodes inside a subgraph to nodes outside it.
//
// An edge from outside a split subgraph to a node inside it (Idle --> Low, with
// Low in Active) is drawn at the level where both ends are seen, to the split
// subgraph that holds the inner node (Idle --> Active): less precise, but true.
// ============================================================================

import type { MermaidGraph, MermaidNode, MermaidEdge, MermaidSubgraph } from '../types.ts'

/**
 * Split a graph into the graphs of its sections: the top level first, then each split
 * subgraph's contents, framed, in document order. A graph that splits no subgraph is
 * returned as it is, alone.
 */
export function splitSections(graph: MermaidGraph, isSplit: (sg: MermaidSubgraph) => boolean): MermaidGraph[] {
  // Each subgraph's parent, by walking the tree, and each subgraph by id
  const parentOf = new Map<MermaidSubgraph, MermaidSubgraph | null>()
  const byId = new Map<string, MermaidSubgraph>()
  const inOrder: MermaidSubgraph[] = []
  const walk = (sg: MermaidSubgraph, parent: MermaidSubgraph | null): void => {
    parentOf.set(sg, parent)
    byId.set(sg.id, sg)
    inOrder.push(sg)
    for (const child of sg.children) walk(child, sg)
  }
  for (const sg of graph.subgraphs) walk(sg, null)

  const split = inOrder.filter(isSplit)
  if (split.length === 0) return [graph]
  const splitSet = new Set(split)

  // The subgraph each node belongs to: the innermost that lists it, a child's claim
  // coming before its parent's, as the box-drawing converter decides (deduplicateSubgraphNodes)
  const owner = new Map<string, MermaidSubgraph>()
  const claim = (sg: MermaidSubgraph): void => {
    for (const child of sg.children) claim(child)
    for (const id of sg.nodeIds) if (!owner.has(id)) owner.set(id, sg)
  }
  for (const sg of graph.subgraphs) claim(sg)

  /** The subgraphs holding a node or a subgraph, innermost first (a subgraph is listed first itself) */
  const chainOf = (id: string): MermaidSubgraph[] => {
    const chain: MermaidSubgraph[] = []
    let sg: MermaidSubgraph | null | undefined = byId.get(id) ?? owner.get(id)
    while (sg) {
      chain.push(sg)
      sg = parentOf.get(sg) ?? null
    }
    return chain
  }

  /**
   * What stands for a node or subgraph in a section (scope null for the top): the outermost
   * split subgraph holding it inside the scope, else the node itself; undefined where it lies
   * outside the scope, is the scope's own subgraph, or is a subgraph drawn as a frame.
   */
  const standIn = (id: string, scope: MermaidSubgraph | null): string | undefined => {
    if (scope && id === scope.id) return undefined
    const chain = chainOf(id)
    const at = scope ? chain.indexOf(scope) : chain.length
    if (at < 0) return undefined
    const inside = chain.slice(0, at)
    for (let i = inside.length - 1; i >= 0; i--) {
      if (splitSet.has(inside[i]!)) return inside[i]!.id
    }
    return byId.has(id) ? undefined : id
  }

  const section = (scope: MermaidSubgraph | null): MermaidGraph => {
    const nodes = new Map<string, MermaidNode>()
    const add = (id: string | undefined): void => {
      if (id === undefined || nodes.has(id)) return
      const sg = byId.get(id)
      // A split subgraph stands as a box with its name
      nodes.set(id, sg ? { id, label: sg.label, shape: 'rounded' } : graph.nodes.get(id)!)
    }
    // Nodes in the order the section's edges reach them, sources before targets, then the
    // rest in document order. The grid layout takes nodes reached first as roots, so a split
    // subgraph's box, which comes where its first inner node was written, would otherwise
    // stand as a root before the node whose edge points to it
    for (const edge of graph.edges) {
      const source = standIn(edge.source, scope)
      const target = standIn(edge.target, scope)
      if (source === undefined || target === undefined || (source === target && byId.has(source))) continue
      add(source)
      add(target)
    }
    for (const id of graph.nodes.keys()) add(standIn(id, scope))
    for (const sg of inOrder) if (splitSet.has(sg)) add(standIn(sg.id, scope))

    const edges: MermaidEdge[] = []
    const seen = new Set<string>()
    for (const edge of graph.edges) {
      const source = standIn(edge.source, scope)
      const target = standIn(edge.target, scope)
      if (source === undefined || target === undefined) continue
      // An edge inside a split subgraph of this section is drawn in that subgraph's section
      if (source === target && byId.has(source)) continue
      add(source)
      add(target)
      // Edges that come to the same ends in this section are drawn once
      const key = JSON.stringify([source, target, edge.label ?? '', edge.style, edge.hasArrowStart, edge.hasArrowEnd])
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ ...edge, source, target })
    }

    // The subgraphs kept as frames in this section, with the nodes and boxes shown in them
    const frame = (sg: MermaidSubgraph): MermaidSubgraph => ({
      ...sg,
      nodeIds: [...nodes.keys()].filter(id => {
        const chain = chainOf(id)
        // A split subgraph's box sits in its parent's frame; a node in its owner's
        return (byId.has(id) ? chain[1] : chain[0]) === sg
      }),
      children: sg.children.filter(child => !splitSet.has(child)).map(frame),
    })
    const tops = (scope ? scope.children : graph.subgraphs).filter(sg => !splitSet.has(sg)).map(frame)
    const subgraphs: MermaidSubgraph[] = scope
      ? [{ id: scope.id, label: scope.label, nodeIds: [...nodes.keys()], children: tops }]
      : tops
    return {
      ...graph,
      direction: scope?.direction ?? graph.direction,
      nodes,
      edges,
      subgraphs,
      // linkStyle counts the edges as written, which no longer line up with a section's
      linkStyles: new Map(),
    }
  }

  return [section(null), ...split.map(sg => section(sg))]
}

/** A state diagram's sections: every composite state is split */
export function splitStateComposites(graph: MermaidGraph): MermaidGraph[] {
  return splitSections(graph, () => true)
}

/** A flowchart's sections: only the subgraphs an edge points to are split */
export function splitLinkedSubgraphs(graph: MermaidGraph): MermaidGraph[] {
  const linked = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]))
  return splitSections(graph, sg => linked.has(sg.id))
}
