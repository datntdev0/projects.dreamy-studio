import { markDirty } from './canvas.edit';
import { CanvasGraph, CanvasNode, CanvasResult, CanvasVersion } from './canvas.models';
import { nodeDef, nodeOf, outputLinks } from './canvas.rules';

const VERSIONED_CATEGORIES = ['generate', 'transform'];

export function isVersioned(node: CanvasNode): boolean {
  return VERSIONED_CATEGORIES.includes(nodeDef(node.type).category);
}

function nextVersionNo(node: CanvasNode): number {
  return Math.max(0, ...node.versions.map((version) => version.no)) + 1;
}

export function versionOf(node: CanvasNode, no: number | null): CanvasVersion | undefined {
  return node.versions.find((version) => version.no === no);
}

export function withNewVersion(node: CanvasNode, result: CanvasResult, at: string): CanvasNode {
  if (!isVersioned(node)) {
    return { ...node, result };
  }
  const version: CanvasVersion = { no: nextVersionNo(node), at, result };
  return { ...node, result, versions: [...node.versions, version], version: version.no };
}

function withActive(node: CanvasNode, version: CanvasVersion | undefined): CanvasNode {
  return { ...node, result: version?.result ?? null, version: version?.no ?? null };
}

function downstreamDirty(graph: CanvasGraph, nodeId: string): CanvasGraph {
  const children = outputLinks(graph, nodeId).map((link) => link.to.node);
  return children.length > 0 ? markDirty(graph, children) : graph;
}

function replaceNode(graph: CanvasGraph, next: CanvasNode): CanvasGraph {
  return { ...graph, nodes: graph.nodes.map((node) => (node.id === next.id ? next : node)) };
}

export function withVersion(graph: CanvasGraph, nodeId: string, no: number): CanvasGraph {
  const node = nodeOf(graph, nodeId);
  const version = node && versionOf(node, no);
  if (!node || !version || node.version === no) {
    return graph;
  }
  return downstreamDirty(replaceNode(graph, withActive(node, version)), nodeId);
}

export function withoutVersion(graph: CanvasGraph, nodeId: string, no: number): CanvasGraph {
  const node = nodeOf(graph, nodeId);
  if (!node || !versionOf(node, no)) {
    return graph;
  }
  const versions = node.versions.filter((version) => version.no !== no);
  const trimmed = { ...node, versions };
  if (node.version !== no) {
    return replaceNode(graph, trimmed);
  }
  const fallback = versions.at(-1);
  const next = { ...withActive(trimmed, fallback), dirty: fallback ? node.dirty : true };
  return downstreamDirty(replaceNode(graph, next), nodeId);
}
