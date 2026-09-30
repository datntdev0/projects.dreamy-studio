import { PickerOption } from '@components/picker';
import { Translatable } from '@shared/language/language.models';

import { AssetPick, StoryboardEngine, StoryboardFrame } from './storyboard.models';
import { StoryboardScene } from './storyboard.models';

export type HifiLookKind = 'character' | 'location' | 'artifact';

export type HifiRefRole = 'layout' | 'character' | 'location' | 'artifact';

export type HifiStatus =
  'pending' | 'queued' | 'resolving' | 'generating' | 'done' | 'blocked' | 'failed';

export type HifiDisplayStatus = HifiStatus | 'stale';

export type HifiRefPolicy = 'gate' | 'guess';

export type HifiIssueCode = 'ambiguous' | 'missing' | 'noLocation' | 'overBudget' | 'guessed';

export type HifiPickSource = 'frame' | 'scene' | 'inherited' | 'single' | 'time' | 'guessed';

export interface HifiLookVersionWire {
  no: number;
  path: string;
}

export interface HifiLookVariantWire {
  id: string;
  name: string;
  base: boolean;
  active: number | null;
  versions: HifiLookVersionWire[];
}

export interface HifiLookEntryWire {
  id: string;
  kind: string;
  kbId: string | null;
  name: string;
  variants: HifiLookVariantWire[];
}

export interface HifiLookbookWire {
  entries: HifiLookEntryWire[];
}

export interface HifiSubject {
  kbId: string;
  kind: HifiLookKind;
  name: string;
  names: string[];
}

export interface HifiRender {
  no: number;
  path: string;
  at: string;
  refs: string[];
}

export interface HifiFrameState {
  status: HifiStatus;
  renders: HifiRender[];
  active: number | null;
  cast: string[] | null;
  extra: string[];
  removed: string[];
  note: string;
  prompt: string;
}

export interface HifiSceneState {
  looks: Record<string, string>;
  location: string | null;
  locationVariant: string | null;
  cast: string[] | null;
  props: string[];
}

export interface HifiSettings {
  refPolicy: HifiRefPolicy;
}

export interface StoryboardHifi {
  projectId: number;
  settings: HifiSettings;
  scenes: Record<string, HifiSceneState>;
  frames: Record<string, HifiFrameState>;
}

export interface HifiRefSlot {
  key: string;
  no: number;
  role: HifiRefRole;
  label: string;
  source: string;
  path: string;
  reason: Translatable;
  color: string | null;
  locked: boolean;
  guessed: boolean;
}

export interface HifiIssue {
  code: HifiIssueCode;
  text: Translatable;
  blocking: boolean;
  entryId: string | null;
}

export interface HifiResolution {
  slots: HifiRefSlot[];
  dropped: HifiRefSlot[];
  issues: HifiIssue[];
}

export interface HifiCastMember {
  kbId: string;
  name: string;
  color: string;
  swatch: string;
  names: string[];
}

export interface HifiResolveInput {
  book: HifiLookbookWire;
  engine: StoryboardEngine;
  settings: HifiSettings;
  scene: StoryboardScene;
  sceneNo: string;
  sceneState: HifiSceneState;
  inherited: Record<string, string>;
  frame: StoryboardFrame;
  frameState: HifiFrameState;
  cast: HifiCastMember[];
  locations: HifiSubject[];
}

export interface HifiLookPick {
  entry: HifiLookEntryWire;
  variant: HifiLookVariantWire;
  source: HifiPickSource;
}

export interface HifiRow {
  key: string;
  frame: StoryboardFrame;
  cast: string[];
  state: HifiFrameState;
  status: HifiDisplayStatus;
  resolution: HifiResolution;
  render: HifiRender | null;
  current: boolean;
}

export interface HifiSketchInputs {
  book: HifiLookbookWire;
  cast: HifiCastMember[];
  subjects: HifiSubject[];
}

export interface HifiLocationChoice {
  entry: HifiLookEntryWire;
  variantId: string | null;
}

export interface HifiSceneView {
  scene: StoryboardScene;
  no: string;
  rows: HifiRow[];
  progress: HifiProgress;
}

export interface HifiProgress {
  total: number;
  done: number;
  blocked: number;
  pending: number;
}

export interface HifiSelection {
  view: HifiSceneView;
  row: HifiRow;
  removed: HifiRefSlot[];
  addable: PickerOption[];
  customRefs: boolean;
}

export interface HifiContext {
  projectId: number;
  loaded: boolean;
  cast: HifiCastMember[];
  scenes: HifiSceneView[];
  progress: HifiProgress;
  runnable: string[];
  selection: HifiSelection | null;
  settings: HifiSettings;
  running: boolean;
  paused: boolean;
  maxRefs: number;
}

export interface HifiGenerateRequest {
  projectId: number;
  sceneId: string;
  index: number;
  engine: StoryboardEngine;
  prompt: string;
  references: string[];
}

export interface HifiGenerateResult {
  path: string;
}

export interface HifiRunTarget {
  sceneId: string;
  index: number;
}

export interface SketchCastRow {
  member: HifiCastMember;
  pick: AssetPick | null;
  options: PickerOption[];
  characterOptions: PickerOption[];
}

export interface SketchAssets {
  settingOptions: PickerOption[];
  castIds: string[];
  cast: SketchCastRow[];
  addable: PickerOption[];
}
