import { formatStamp } from '@features/novel/novel.rules';

import { CanvasGraph, CanvasNode, CanvasSocketType, CanvasVersion } from '../canvas.models';
import { nodeDef } from '../canvas.rules';
import { isVersioned } from '../canvas.versions';

export interface OutputItem {
  nodeId: string;
  title: string;
  no: number;
  at: string;
  meta: string;
  thumb: string | null;
  icon: string;
  active: boolean;
}

export interface VersionNav {
  index: number;
  count: number;
  prev: number | null;
  next: number | null;
}

const OUTPUT_ICONS: Partial<Record<CanvasSocketType, string>> = {
  IMAGE: 'image',
  VIDEO: 'film',
  AUDIO: 'music',
  TEXT: 'prompt',
};

const FALLBACK_ICON = 'cube';

function iconOf(node: CanvasNode): string {
  const type = nodeDef(node.type).outputs[0]?.type;
  return (type && OUTPUT_ICONS[type]) ?? FALLBACK_ICON;
}

function itemOf(node: CanvasNode, version: CanvasVersion): OutputItem {
  const result = version.result;
  return {
    nodeId: node.id,
    title: node.title,
    no: version.no,
    at: formatStamp(version.at),
    meta: result.meta ?? result.text ?? '',
    thumb: result.image ?? result.poster ?? null,
    icon: iconOf(node),
    active: node.version === version.no,
  };
}

function newestFirst(a: OutputItem, b: OutputItem): number {
  return b.at.localeCompare(a.at) || b.no - a.no;
}

export function versionItems(node: CanvasNode): OutputItem[] {
  return node.versions.map((version) => itemOf(node, version));
}

export function outputItems(graph: CanvasGraph): OutputItem[] {
  return graph.nodes.filter(isVersioned).flatMap(versionItems).sort(newestFirst);
}

export function versionNav(node: CanvasNode, no: number | null = node.version): VersionNav {
  const index = node.versions.findIndex((version) => version.no === no);
  return {
    index: index + 1,
    count: node.versions.length,
    prev: node.versions[index - 1]?.no ?? null,
    next: index >= 0 ? (node.versions[index + 1]?.no ?? null) : null,
  };
}

export function thumbStyle(thumb: string | null): string | null {
  return thumb ? `url("${thumb.replaceAll('"', '%22')}")` : null;
}
