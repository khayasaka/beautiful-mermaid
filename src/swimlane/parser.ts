import { parseMermaid } from '../parser.ts'
import type { MermaidSubgraph } from '../types.ts'
import { DEFAULT_LANE_ID } from './types.ts'
import type { SwimlaneDiagram, SwimlaneDirection, SwimlaneLane } from './types.ts'

// ============================================================================
// Swimlane parser
//
// `swimlane-beta [TB|BT|LR|RL]` followed by flowchart statements. The statements
// are read by the flowchart parser; this module turns the top-level subgraphs
// into lanes, as Mermaid's swimlane layout does:
//   - a node belongs to the first lane that lists it
//   - a lane that loses every node it listed to earlier lanes is removed,
//     unless an edge points at it; a lane left empty on purpose stays
//   - a subgraph nested in a lane is not drawn; its nodes belong to the lane
//   - the nodes outside every lane go to an untitled default lane, drawn first
// ============================================================================

const HEADER = /^swimlane-beta(?:\s+(TB|TD|BT|LR|RL))?\s*$/i

export function parseSwimlaneDiagram(text: string): SwimlaneDiagram {
  const lines = text.split('\n')
  const headerIndex = lines.findIndex(line => {
    const trimmed = line.trim()
    return trimmed.length > 0 && !trimmed.startsWith('%%')
  })
  const header = headerIndex >= 0 ? lines[headerIndex]!.trim() : ''
  const headerMatch = header.match(HEADER)
  // The keyword is matched case-insensitively here so a wrongly cased one gets a clear error
  if (!headerMatch || !header.startsWith('swimlane-beta')) {
    throw new Error(`Invalid swimlane header: "${header}". Expected "swimlane-beta", optionally followed by TB, BT, LR or RL.`)
  }
  // TD is the flowchart spelling of TB; Mermaid's default direction is TB
  const written = (headerMatch[1] ?? 'TB').toUpperCase()
  const direction = (written === 'TD' ? 'TB' : written) as SwimlaneDirection

  // Read the statements as a flowchart with the same direction
  const flowchartLines = [...lines]
  flowchartLines[headerIndex] = `flowchart ${direction}`
  const graph = parseMermaid(flowchartLines.join('\n'))

  const laneIds = new Set(graph.subgraphs.map(sg => sg.id))
  // An edge to a subgraph makes the flowchart parser register the subgraph id as a node: it is not one.
  // A nested subgraph is not drawn, so an edge to it points at the lane around it instead.
  const laneOfNested = new Map<string, string>()
  for (const subgraph of graph.subgraphs) {
    for (const id of collectNestedIds(subgraph)) {
      if (!laneOfNested.has(id) && !laneIds.has(id)) laneOfNested.set(id, subgraph.id)
    }
  }
  for (const id of [...laneIds, ...laneOfNested.keys()]) graph.nodes.delete(id)
  for (const edge of graph.edges) {
    edge.source = laneOfNested.get(edge.source) ?? edge.source
    edge.target = laneOfNested.get(edge.target) ?? edge.target
  }
  const edgeEnds = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]))

  const assigned = new Set<string>()
  const lanes: SwimlaneLane[] = []
  for (const subgraph of graph.subgraphs) {
    const listed = collectNodeIds(subgraph).filter(id => !laneIds.has(id) && graph.nodes.has(id))
    const nodeIds = listed.filter(id => !assigned.has(id))
    for (const id of nodeIds) assigned.add(id)
    if (listed.length > 0 && nodeIds.length === 0 && !edgeEnds.has(subgraph.id)) continue
    lanes.push({ id: subgraph.id, label: subgraph.label, nodeIds })
  }

  const loose = [...graph.nodes.keys()].filter(id => !assigned.has(id))
  if (loose.length > 0) {
    lanes.unshift({ id: DEFAULT_LANE_ID, label: '', nodeIds: loose })
  }

  // The lanes replace the subgraphs; nested subgraphs are not drawn
  graph.subgraphs = []
  return { direction, graph, lanes }
}

/** The ids of the subgraphs nested in a subgraph, however deep */
function collectNestedIds(subgraph: MermaidSubgraph): string[] {
  return subgraph.children.flatMap(child => [child.id, ...collectNestedIds(child)])
}

/** The node ids a subgraph lists, its nested subgraphs' included, in the order they appear */
function collectNodeIds(subgraph: MermaidSubgraph): string[] {
  const ids: string[] = []
  const add = (id: string) => {
    if (!ids.includes(id)) ids.push(id)
  }
  subgraph.nodeIds.forEach(add)
  for (const child of subgraph.children) collectNodeIds(child).forEach(add)
  return ids
}
