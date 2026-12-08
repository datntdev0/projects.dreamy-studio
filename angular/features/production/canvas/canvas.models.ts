export type CanvasSocketType = 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'MODEL' | 'ANY';

export type CanvasNodeCategory = 'input' | 'generate' | 'transform' | 'util';

export type CanvasNodeStatus = 'idle' | 'queued' | 'running' | 'done' | 'cached' | 'error';

export type CanvasGroupColor = 'primary' | 'info' | 'secondary' | 'success' | 'warning';

export type CanvasWidgetType = 'num' | 'combo' | 'str' | 'text' | 'bool' | 'resource';

export type CanvasResourceSource = 'image' | 'voice' | 'prompt' | 'project';

export type CanvasValue = string | number | boolean;

export interface CanvasCondition {
  key: string;
  values: CanvasValue[];
}

export interface CanvasSlotDef {
  name: string;
  type: CanvasSocketType;
  optional?: boolean;
  optionalWhen?: CanvasCondition;
  limit?: number;
}

export interface CanvasWidgetDef {
  key: string;
  type: CanvasWidgetType;
  value: CanvasValue;
  options?: string[];
  source?: CanvasResourceSource;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  visibleWhen?: CanvasCondition;
}

export interface CanvasNodeDef {
  type: string;
  titleKey: string;
  descKey: string;
  category: CanvasNodeCategory;
  width: number;
  inputs: CanvasSlotDef[];
  outputs: CanvasSlotDef[];
  widgets: CanvasWidgetDef[];
}

export interface CanvasResultSource {
  engine: string;
  model: string;
  aspect: string;
  prompt: string;
  remotePrompt: string;
  flowProjectId: string;
  mediaId: string;
  remoteUrl: string;
  generatedAt: number;
}

export interface CanvasResult {
  image?: string;
  video?: string;
  poster?: string;
  text?: string;
  meta?: string;
  width?: number;
  height?: number;
  source?: CanvasResultSource;
}

export interface CanvasNodeOutput {
  image: string | null;
  width: number;
  height: number;
  meta: CanvasResultSource | null;
}

export interface CanvasVersion {
  no: number;
  at: string;
  result: CanvasResult;
}

export interface CanvasNode {
  id: string;
  type: string;
  x: number;
  y: number;
  title: string;
  values: Record<string, CanvasValue>;
  enabled: boolean;
  collapsed: boolean;
  status: CanvasNodeStatus;
  progress: number;
  dirty: boolean;
  error: string | null;
  result: CanvasResult | null;
  versions: CanvasVersion[];
  version: number | null;
}

export interface CanvasEndpoint {
  node: string;
  slot: number;
}

export interface CanvasLink {
  id: string;
  from: CanvasEndpoint;
  to: CanvasEndpoint;
}

export interface CanvasGroup {
  id: string;
  title: string;
  color: CanvasGroupColor;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasView {
  x: number;
  y: number;
  scale: number;
}

export interface CanvasGraph {
  nodes: CanvasNode[];
  links: CanvasLink[];
  groups: CanvasGroup[];
}

export type CanvasStoredNode = Omit<CanvasNode, 'status' | 'progress' | 'error' | 'result'>;

export interface CanvasDocument {
  nodes: CanvasStoredNode[];
  links: CanvasLink[];
  groups: CanvasGroup[];
  view: CanvasView | null;
}

export interface CanvasRun {
  pipelineId: number | null;
  order: string[];
  index: number;
  startedAt: number;
}

export interface CanvasState {
  projectId: number;
  graph: CanvasGraph;
  view: CanvasView | null;
  selection: string[];
  snap: boolean;
  run: CanvasRun | null;
  unsaved: boolean;
}

export interface CanvasRunParams {
  order: string[];
  nodes: CanvasNode[];
  links: CanvasLink[];
}

export interface CanvasPendingLink {
  dir: 'in' | 'out';
  node: string;
  slot: number;
  type: CanvasSocketType;
}

export interface CanvasClipboard {
  nodes: CanvasNode[];
  links: CanvasLink[];
}

export type ProjectImageOrigin = 'storyboard' | 'lookbook';

export interface ProjectFrameWire {
  index: number;
  path: string;
}

export interface ProjectSceneWire {
  title: string;
  frames: ProjectFrameWire[];
}

export interface ProjectChapterWire {
  no: number;
  scenes: ProjectSceneWire[];
}

export interface ProjectStoryboardWire {
  chapters: ProjectChapterWire[];
}

export interface ProjectLookbookVersionWire {
  no: number;
  path: string;
}

export interface ProjectLookbookVariantWire {
  name: string;
  active: number | null;
  versions: ProjectLookbookVersionWire[];
}

export interface ProjectLookbookEntryWire {
  kind: string;
  name: string;
  variants: ProjectLookbookVariantWire[];
}

export interface ProjectLookbookWire {
  entries: ProjectLookbookEntryWire[];
}

export interface ProjectImageLabels {
  storyboard: string;
  frame: string;
  kinds: Record<string, string>;
}

export interface ProjectImageSet {
  projectId: number;
  storyboard: ProjectStoryboardWire | null;
  lookbook: ProjectLookbookWire | null;
}
