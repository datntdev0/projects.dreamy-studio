import { PickerOption } from '@components/picker';
import { KnowledgeEntity, KnowledgeFact, KnowledgeItem } from '@services/models/novel.models';
import { NovelKnowledge } from '@services/models/novel.models';
import { PromptValues } from '@services/models/prompt.models';
import { LanguageKey, Translatable } from '@shared/language/language.models';

import { HifiCastMember, HifiDisplayStatus } from './storyboard.hifi.models';
import { HifiFrameState } from './storyboard.hifi.models';
import { HifiIssue, HifiLookEntryWire, HifiLookKind, HifiLookPick } from './storyboard.hifi.models';
import { HifiLookbookWire, HifiLookVariantWire, HifiPickSource } from './storyboard.hifi.models';
import { HifiProgress, HifiRefRole, HifiRefSlot, HifiRender } from './storyboard.hifi.models';
import { HifiResolution, HifiResolveInput, HifiSceneState } from './storyboard.hifi.models';
import { HifiLocationChoice, HifiSketchInputs } from './storyboard.hifi.models';
import { HifiSettings } from './storyboard.hifi.models';
import { HifiStatus, HifiSubject, StoryboardHifi } from './storyboard.hifi.models';
import { AssetPick, StoryboardCharacter, StoryboardEngine } from './storyboard.models';
import { StoryboardScene } from './storyboard.models';

export interface HifiStatusMeta {
  labelKey: LanguageKey;
  badge: string;
  icon: string;
}

interface RankedSlot {
  rank: number;
  slot: HifiRefSlot;
}

export const HIFI_MAX_REFS: Record<StoryboardEngine, number> = { flow: 5, codex: 8 };

export const HIFI_ASPECT = '16:9';

export const HIFI_LOOKBOOK_SCHEME = 'dreamy-lookbook';

const STATIC_PREFIXES = ['data:', 'assets/', 'http:', 'https:', 'blob:'];

export const EMPTY_LOOKBOOK: HifiLookbookWire = { entries: [] };

export const HIFI_DEFAULT_SETTINGS: HifiSettings = {
  refPolicy: 'gate',
};

export const HIFI_STATUS: Record<HifiDisplayStatus, HifiStatusMeta> = {
  pending: { labelKey: 'storyboard.hifi.status.pending', badge: '', icon: 'clock' },
  queued: { labelKey: 'storyboard.hifi.status.queued', badge: 'badge-info', icon: 'list' },
  resolving: { labelKey: 'storyboard.hifi.status.resolving', badge: 'badge-running', icon: 'link' },
  generating: {
    labelKey: 'storyboard.hifi.status.generating',
    badge: 'badge-running',
    icon: 'spark',
  },
  done: { labelKey: 'storyboard.hifi.status.done', badge: 'badge-success', icon: 'check-circle' },
  blocked: { labelKey: 'storyboard.hifi.status.blocked', badge: 'badge-danger', icon: 'alert' },
  failed: { labelKey: 'storyboard.hifi.status.failed', badge: 'badge-danger', icon: 'x-circle' },
  stale: { labelKey: 'storyboard.hifi.status.stale', badge: 'badge-warning', icon: 'refresh' },
};

export const HIFI_ROLE_KEYS: Record<HifiRefRole, LanguageKey> = {
  layout: 'storyboard.hifi.role.layout',
  character: 'storyboard.hifi.role.character',
  location: 'storyboard.hifi.role.location',
  artifact: 'storyboard.hifi.role.artifact',
};

const PICK_REASONS: Record<HifiPickSource, LanguageKey> = {
  frame: 'storyboard.hifi.reason.manual',
  scene: 'storyboard.hifi.reason.scene',
  inherited: 'storyboard.hifi.reason.inherited',
  single: 'storyboard.hifi.reason.single',
  time: 'storyboard.hifi.reason.time',
  guessed: 'storyboard.hifi.reason.guessed',
};

const HIFI_KINDS: HifiLookKind[] = ['character', 'location', 'artifact'];
const PERSONA_OF = 'persona_of';
const RUNNABLE: HifiDisplayStatus[] = ['pending', 'failed', 'blocked', 'stale'];
const ACTIVE: HifiStatus[] = ['queued', 'resolving', 'generating'];
const LOCATION_RANK = 1;
const LEAD_RANK = 2;
const SUPPORT_RANK = 3;
const PROP_RANK = 5;
const EXTRA_RANK = 6;
const TIME_WORDS: string[][] = [
  ['night', 'đêm'],
  ['dusk', 'sunset', 'hoàng hôn', 'chạng vạng'],
  ['dawn', 'morning', 'bình minh', 'buổi sáng'],
  ['day', 'noon', 'ban ngày', 'buổi trưa'],
];

export function emptyHifi(projectId: number): StoryboardHifi {
  return { projectId, settings: { ...HIFI_DEFAULT_SETTINGS }, scenes: {}, frames: {} };
}

export function emptyFrameState(): HifiFrameState {
  return {
    status: 'pending',
    renders: [],
    active: null,
    cast: null,
    extra: [],
    removed: [],
    note: '',
    prompt: '',
  };
}

export function frameStateOf(stored: Partial<HifiFrameState> | undefined): HifiFrameState {
  return { ...emptyFrameState(), ...stored };
}

export function hasCustomRefs(state: HifiFrameState): boolean {
  return state.cast !== null || state.extra.length > 0 || state.removed.length > 0;
}

export function emptySceneState(): HifiSceneState {
  return { looks: {}, location: null, locationVariant: null, cast: null, props: [] };
}

export function sceneStateOf(stored: Partial<HifiSceneState> | undefined): HifiSceneState {
  return { ...emptySceneState(), ...stored };
}

export function isStaticPath(path: string): boolean {
  return STATIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function isLookbookRole(role: HifiRefRole): boolean {
  return role !== 'layout';
}

export function hifiFrameKey(sceneId: string, index: number): string {
  return `${sceneId}#${index}`;
}

export function hifiFrameLabel(sceneNo: string, index: number): string {
  return `${sceneNo}·${index + 1}`;
}

export function isHifiActive(status: HifiStatus): boolean {
  return ACTIVE.includes(status);
}

export function isHifiRunnable(status: HifiDisplayStatus): boolean {
  return RUNNABLE.includes(status);
}

function isEntity(item: KnowledgeItem): item is KnowledgeEntity {
  return item.kind === 'entity';
}

function isFact(item: KnowledgeItem): item is KnowledgeFact {
  return item.kind === 'fact';
}

function isHifiKind(type: string): type is HifiLookKind {
  return (HIFI_KINDS as string[]).includes(type);
}

function personaNames(persona: KnowledgeEntity): string[] {
  const own = persona.name.includes('·') ? [] : [persona.name];
  return [...own, ...persona.aliases, ...persona.titles];
}

function subjectNames(
  entity: KnowledgeEntity,
  facts: KnowledgeFact[],
  all: KnowledgeEntity[],
): string[] {
  const personaIds = facts
    .filter((fact) => fact.pred === PERSONA_OF && fact.object === entity.id)
    .map((fact) => fact.subject);
  const personas = all.filter((item) => personaIds.includes(item.id)).flatMap(personaNames);
  return [...new Set([entity.name, ...entity.aliases, ...personas].map(cleanName).filter(Boolean))];
}

function cleanName(name: string): string {
  return name.trim();
}

export function hifiSubjects(knowledge: NovelKnowledge | null): HifiSubject[] {
  if (!knowledge) {
    return [];
  }
  const facts = knowledge.items.filter(isFact);
  const entities = knowledge.items.filter(isEntity);
  return entities
    .filter((entity) => isHifiKind(entity.type))
    .map(subjectOf.bind(null, facts, entities));
}

function subjectOf(
  facts: KnowledgeFact[],
  all: KnowledgeEntity[],
  entity: KnowledgeEntity,
): HifiSubject {
  return {
    kbId: entity.id,
    kind: entity.type as HifiLookKind,
    name: entity.name,
    names: subjectNames(entity, facts, all),
  };
}

function castMemberOf(subjects: HifiSubject[], character: StoryboardCharacter): HifiCastMember {
  const subject = subjects.find((item) => item.kbId === character.id);
  const names = [character.name, ...(subject?.names ?? [])].map(cleanName).filter(Boolean);
  return {
    kbId: character.id,
    name: character.name,
    color: character.color,
    swatch: character.swatch,
    names: [...new Set(names)],
  };
}

export function hifiCast(
  characters: StoryboardCharacter[],
  subjects: HifiSubject[],
): HifiCastMember[] {
  return characters.map(castMemberOf.bind(null, subjects));
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function positionOf(text: string, name: string): number {
  const pattern = new RegExp(`(^|[^\\p{L}])${escaped(name)}(?=[^\\p{L}]|$)`, 'iu');
  const match = pattern.exec(text);
  return match ? match.index : -1;
}

function firstMention(text: string, names: string[]): number {
  const hits = names.map((name) => positionOf(text, name)).filter((index) => index >= 0);
  return hits.length > 0 ? Math.min(...hits) : -1;
}

function sceneText(scene: StoryboardScene): string {
  return `${scene.title}\n${scene.description}`;
}

export function detectCast(scene: StoryboardScene, cast: HifiCastMember[]): HifiCastMember[] {
  const text = sceneText(scene);
  return cast
    .map((member) => ({ member, at: firstMention(text, member.names) }))
    .filter((item) => item.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((item) => item.member);
}

export function frameCast(
  state: Pick<HifiFrameState, 'cast'>,
  detected: HifiCastMember[],
  cast: HifiCastMember[],
): HifiCastMember[] {
  if (state.cast === null) {
    return detected;
  }
  const ids = state.cast;
  return cast.filter((member) => ids.includes(member.kbId));
}

export function lookEntries(book: HifiLookbookWire, kind: HifiLookKind): HifiLookEntryWire[] {
  return book.entries.filter((entry) => entry.kind === kind && hasLookImage(entry));
}

export function entryById(book: HifiLookbookWire, id: string | null): HifiLookEntryWire | null {
  return book.entries.find((entry) => entry.id === id) ?? null;
}

export function entryOfKb(book: HifiLookbookWire, kbId: string): HifiLookEntryWire | null {
  return book.entries.find((entry) => entry.kbId === kbId && hasLookImage(entry)) ?? null;
}

export function variantById(
  entry: HifiLookEntryWire,
  id: string | null,
): HifiLookVariantWire | null {
  return entry.variants.find((variant) => variant.id === id && activePath(variant)) ?? null;
}

export function activePath(variant: HifiLookVariantWire): string | null {
  const version = variant.versions.find((item) => item.no === variant.active);
  return (version ?? variant.versions.at(-1))?.path ?? null;
}

export function hasLookImage(entry: HifiLookEntryWire): boolean {
  return entry.variants.some((variant) => activePath(variant) !== null);
}

export function costumes(entry: HifiLookEntryWire): HifiLookVariantWire[] {
  return entry.variants.filter((variant) => !variant.base && activePath(variant) !== null);
}

function baseVariant(entry: HifiLookEntryWire): HifiLookVariantWire | null {
  const usable = entry.variants.filter((variant) => activePath(variant) !== null);
  return usable.find((variant) => variant.base) ?? usable[0] ?? null;
}

export function detectLocation(
  scene: StoryboardScene,
  locations: HifiSubject[],
  book: HifiLookbookWire,
): HifiLookEntryWire | null {
  const text = sceneText(scene);
  const hits = locations
    .map((subject) => ({ subject, at: firstMention(text, subject.names) }))
    .filter((item) => item.at >= 0 && entryOfKb(book, item.subject.kbId) !== null)
    .sort((a, b) => a.at - b.at);
  return hits.length > 0 ? entryOfKb(book, hits[0].subject.kbId) : null;
}

function timeGroupOf(text: string): string[] | null {
  return TIME_WORDS.find((words) => firstMention(text, words) >= 0) ?? null;
}

export function timeVariant(
  scene: StoryboardScene,
  entry: HifiLookEntryWire,
): HifiLookVariantWire | null {
  const words = timeGroupOf(sceneText(scene));
  return words
    ? (costumes(entry).find((variant) => firstMention(variant.name, words) >= 0) ?? null)
    : null;
}

function pickCostume(input: HifiResolveInput, entry: HifiLookEntryWire): HifiLookPick | null {
  const assigned = variantById(entry, input.sceneState.looks[entry.kbId ?? ''] ?? null);
  if (assigned) {
    return { entry, variant: assigned, source: 'scene' };
  }
  const inherited = variantById(entry, input.inherited[entry.kbId ?? ''] ?? null);
  if (inherited) {
    return { entry, variant: inherited, source: 'inherited' };
  }
  const options = costumes(entry);
  if (options.length <= 1) {
    const variant = options[0] ?? baseVariant(entry);
    return variant ? { entry, variant, source: 'single' } : null;
  }
  return input.settings.refPolicy === 'guess'
    ? { entry, variant: options[0], source: 'guessed' }
    : null;
}

const SETTING_PATTERN = /^lb:([^/]+)(?:\/(.+))?$/;

export function sketchLocation(
  book: HifiLookbookWire,
  scene: StoryboardScene,
): HifiLocationChoice | null {
  const match = SETTING_PATTERN.exec(scene.setting?.id ?? '');
  const entry = match ? entryById(book, match[1]) : null;
  return entry ? { entry, variantId: match?.[2] ?? null } : null;
}

export function locationBaseImage(book: HifiLookbookWire, scene: StoryboardScene): string | null {
  const entry = sketchLocation(book, scene)?.entry;
  const variant = entry ? baseVariant(entry) : null;
  return variant ? activePath(variant) : null;
}

export function pickLocation(input: HifiResolveInput): HifiLookPick | null {
  const assigned = sketchLocation(input.book, input.scene);
  const entry = assigned?.entry ?? detectLocation(input.scene, input.locations, input.book);
  if (!entry) {
    return null;
  }
  const chosen = variantById(entry, assigned?.variantId ?? null);
  if (chosen) {
    return { entry, variant: chosen, source: 'scene' };
  }
  const timed = timeVariant(input.scene, entry);
  if (timed) {
    return { entry, variant: timed, source: 'time' };
  }
  const variant = baseVariant(entry);
  return variant ? { entry, variant, source: assigned ? 'scene' : 'single' } : null;
}

function lookLabel(pick: HifiLookPick): string {
  return pick.variant.base ? pick.entry.name : `${pick.entry.name} · ${pick.variant.name}`;
}

function sourceOf(pick: HifiLookPick): string {
  const version = pick.variant.active ?? pick.variant.versions.at(-1)?.no ?? 1;
  return `Lookbook › ${pick.entry.name} › ${pick.variant.name} · v${version}`;
}

function slotOf(
  key: string,
  role: HifiRefRole,
  pick: HifiLookPick,
  reason: Translatable,
  color: string | null,
): HifiRefSlot {
  return {
    key,
    no: 0,
    role,
    label: lookLabel(pick),
    source: sourceOf(pick),
    path: activePath(pick.variant) ?? '',
    reason,
    color,
    locked: false,
    guessed: pick.source === 'guessed',
  };
}

function layoutSlot(input: HifiResolveInput): HifiRefSlot {
  return {
    key: 'layout',
    no: 1,
    role: 'layout',
    label: `Frame ${hifiFrameLabel(input.sceneNo, input.frame.index)}`,
    source: `Storyboard › ${input.sceneNo} › ${input.frame.index + 1}`,
    path: input.frame.path,
    reason: { key: 'storyboard.hifi.reason.layout' },
    color: null,
    locked: true,
    guessed: false,
  };
}

function castSlot(
  input: HifiResolveInput,
  member: HifiCastMember,
  order: number,
  issues: HifiIssue[],
): RankedSlot | null {
  const entry = entryOfKb(input.book, member.kbId);
  if (!entry) {
    issues.push({
      code: 'missing',
      text: { key: 'storyboard.hifi.issue.missing', params: { name: member.name } },
      blocking: input.settings.refPolicy === 'gate',
      entryId: null,
    });
    return null;
  }
  const pick = pickCostume(input, entry);
  if (!pick) {
    issues.push({
      code: 'ambiguous',
      text: {
        key: 'storyboard.hifi.issue.ambiguous',
        params: { name: entry.name, n: costumes(entry).length, no: input.sceneNo },
      },
      blocking: true,
      entryId: entry.id,
    });
    return null;
  }
  if (pick.source === 'guessed') {
    issues.push({
      code: 'guessed',
      text: { key: 'storyboard.hifi.issue.guessed', params: { name: lookLabel(pick) } },
      blocking: false,
      entryId: entry.id,
    });
  }
  const reason = { key: PICK_REASONS[pick.source], params: { no: input.sceneNo } };
  const slot = slotOf(`char:${entry.id}`, 'character', pick, reason, member.color);
  return { rank: order === 0 ? LEAD_RANK : SUPPORT_RANK, slot };
}

function locationSlot(input: HifiResolveInput, issues: HifiIssue[]): RankedSlot | null {
  const pick = pickLocation(input);
  if (!pick) {
    issues.push({
      code: 'noLocation',
      text: { key: 'storyboard.hifi.issue.noLocation', params: { no: input.sceneNo } },
      blocking: false,
      entryId: null,
    });
    return null;
  }
  const reason = { key: locationReason(input, pick), params: { no: input.sceneNo } };
  return {
    rank: LOCATION_RANK,
    slot: slotOf(`loc:${pick.entry.id}`, 'location', pick, reason, null),
  };
}

function locationReason(input: HifiResolveInput, pick: HifiLookPick): LanguageKey {
  if (pick.source === 'time') {
    return PICK_REASONS.time;
  }
  return sketchLocation(input.book, input.scene)
    ? 'storyboard.hifi.reason.assigned'
    : 'storyboard.hifi.reason.detected';
}

function entrySlot(
  input: HifiResolveInput,
  entryId: string,
  prefix: string,
  reason: Translatable,
  rank: number,
): RankedSlot | null {
  const entry = entryById(input.book, entryId);
  const variant = entry ? baseVariant(entry) : null;
  if (!entry || !variant) {
    return null;
  }
  const role: HifiRefRole = isHifiKind(entry.kind) ? (entry.kind as HifiRefRole) : 'artifact';
  const pick: HifiLookPick = { entry, variant, source: 'frame' };
  return { rank, slot: slotOf(`${prefix}:${entry.id}`, role, pick, reason, null) };
}

function extraSlot(input: HifiResolveInput, entryId: string): RankedSlot | null {
  return entrySlot(input, entryId, 'extra', { key: PICK_REASONS.frame }, EXTRA_RANK);
}

function propSlot(input: HifiResolveInput, entryId: string): RankedSlot | null {
  const reason = { key: 'storyboard.hifi.reason.prop' as const, params: { no: input.sceneNo } };
  return entrySlot(input, entryId, 'prop', reason, PROP_RANK);
}

function entryNames(entry: HifiLookEntryWire, subjects: HifiSubject[]): string[] {
  const subject = subjects.find((item) => item.kbId === entry.kbId);
  return [entry.name, ...(subject?.names ?? [])];
}

export function detectProps(
  scene: StoryboardScene,
  book: HifiLookbookWire,
  subjects: HifiSubject[],
): HifiLookEntryWire[] {
  const text = sceneText(scene);
  return lookEntries(book, 'artifact').filter(
    (entry) => hasLookImage(entry) && firstMention(text, entryNames(entry, subjects)) >= 0,
  );
}

function outfitVariant(pick: AssetPick): string | null {
  return SETTING_PATTERN.exec(pick.id ?? '')?.[2] ?? null;
}

function sketchLooks(scene: StoryboardScene): Record<string, string> {
  const looks: Record<string, string> = {};
  for (const [kbId, pick] of Object.entries(scene.outfits)) {
    const variantId = outfitVariant(pick);
    if (variantId) {
      looks[kbId] = variantId;
    }
  }
  return looks;
}

export function sketchSceneState(
  stored: HifiSceneState,
  scene: StoryboardScene,
  inputs: HifiSketchInputs,
): HifiSceneState {
  return {
    ...stored,
    looks: sketchLooks(scene),
    location: null,
    locationVariant: null,
    cast: sketchCast(scene, inputs.cast).map((member) => member.kbId),
    props: detectProps(scene, inputs.book, inputs.subjects).map((entry) => entry.id),
  };
}

function isPresent(item: RankedSlot | null): item is RankedSlot {
  return item !== null;
}

function byRank(a: RankedSlot, b: RankedSlot): number {
  return a.rank - b.rank;
}

function numbered(slot: HifiRefSlot, index: number): HifiRefSlot {
  return { ...slot, no: index + 1 };
}

function uniqueByPath(slots: RankedSlot[]): RankedSlot[] {
  const unique: RankedSlot[] = [];
  for (const item of slots) {
    if (!unique.some((kept) => kept.slot.path === item.slot.path)) {
      unique.push(item);
    }
  }
  return unique;
}

export function resolveHifiRefs(
  input: HifiResolveInput,
  members: HifiCastMember[],
): HifiResolution {
  const issues: HifiIssue[] = [];
  const ranked = [
    ...members.map((member, order) => castSlot(input, member, order, issues)),
    locationSlot(input, issues),
    ...input.sceneState.props.map((id) => propSlot(input, id)),
    ...input.frameState.extra.map((id) => extraSlot(input, id)),
  ]
    .filter(isPresent)
    .filter((item) => !input.frameState.removed.includes(item.slot.key))
    .sort(byRank);
  const slots = uniqueByPath(ranked).map((item) => item.slot);
  const budget = HIFI_MAX_REFS[input.engine] - 1;
  const dropped = slots.slice(budget);
  if (dropped.length > 0) {
    issues.push({
      code: 'overBudget',
      text: {
        key: 'storyboard.hifi.issue.overBudget',
        params: { max: budget + 1, n: dropped.length },
      },
      blocking: false,
      entryId: null,
    });
  }
  return {
    slots: [layoutSlot(input), ...slots.slice(0, budget)].map(numbered),
    dropped,
    issues,
  };
}

function mappingLine(slot: HifiRefSlot): string {
  const image = `Image ${slot.no}`;
  if (slot.role === 'character') {
    return `- ${slot.color ?? 'colored'} figure → ${slot.label} from ${image}`;
  }
  if (slot.role === 'location') {
    return `- background and setting → ${slot.label} from ${image}`;
  }
  return `- ${slot.label} → match ${image}`;
}

const FRAME_HEADER = /^\s*(?:frame|khung|panel)\s*(\d+)\s*[:.\-–]/i;

function frameNoOf(line: string): number | null {
  const match = FRAME_HEADER.exec(line);
  return match ? Number(match[1]) : null;
}

function frameBlock(lines: string[], start: number): string[] {
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => frameNoOf(line) !== null);
  return [lines[start].replace(FRAME_HEADER, ''), ...(end < 0 ? rest : rest.slice(0, end))];
}

function compactLines(lines: string[]): string {
  return lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

function frameBlockText(description: string, no: number): string | null {
  const lines = description.split('\n');
  const start = lines.findIndex((line) => frameNoOf(line) === no);
  return start < 0 ? null : compactLines(frameBlock(lines, start));
}

export function frameBeat(description: string, no: number): string {
  return frameBlockText(description, no) ?? compactLines(description.split('\n'));
}

export function beatCast(
  scene: StoryboardScene,
  index: number,
  sceneCast: HifiCastMember[],
): HifiCastMember[] {
  const text = frameBlockText(scene.description, index + 1);
  if (text === null) {
    return sceneCast;
  }
  const named = sceneCast.filter((member) => firstMention(text, member.names) >= 0);
  return named.length > 0 ? named : sceneCast;
}

export function hifiPromptValues(
  scene: StoryboardScene,
  index: number,
  slots: HifiRefSlot[],
): PromptValues {
  return {
    'scene.title': scene.title.trim(),
    'frame.no': String(index + 1),
    'frame.beat': frameBeat(scene.description, index + 1),
    'characters.mapping': slots
      .filter((slot) => slot.role !== 'layout')
      .map(mappingLine)
      .join('\n'),
    aspect: HIFI_ASPECT,
  };
}

function lookPaths(slots: HifiRefSlot[]): string[] {
  return slots
    .filter((slot) => slot.role !== 'layout')
    .map((slot) => slot.path)
    .sort();
}

export function renderRefs(slots: HifiRefSlot[]): string[] {
  return lookPaths(slots);
}

export function hifiDisplayStatus(
  state: HifiFrameState,
  render: HifiRender | null,
  resolution: HifiResolution,
): HifiDisplayStatus {
  if (state.status !== 'done' || !render) {
    return state.status;
  }
  const current = lookPaths(resolution.slots).join('|');
  return current === [...render.refs].sort().join('|') ? state.status : 'stale';
}

export function hifiProgress(statuses: HifiDisplayStatus[]): HifiProgress {
  return {
    total: statuses.length,
    done: statuses.filter((status) => status === 'done').length,
    blocked: statuses.filter((status) => status === 'blocked' || status === 'failed').length,
    pending: statuses.filter(isHifiRunnable).length,
  };
}

function lookbookOption(
  entry: HifiLookEntryWire,
  variant: HifiLookVariantWire | null,
): PickerOption {
  return {
    value: variant ? `lb:${entry.id}/${variant.id}` : `lb:${entry.id}`,
    label: variant ? `${entry.name} · ${variant.name}` : entry.name,
    icon: 'globe',
  };
}

function locationOptions(entry: HifiLookEntryWire): PickerOption[] {
  const variants = entry.variants.filter((variant) => !variant.base);
  return [
    lookbookOption(entry, null),
    ...variants.map((variant) => lookbookOption(entry, variant)),
  ];
}

function withNone(options: PickerOption[], none: string): PickerOption[] {
  return options.length > 0 ? [{ value: '', label: none }, ...options] : [];
}

export function settingOptions(book: HifiLookbookWire, none: string): PickerOption[] {
  const entries = lookEntries(book, 'location');
  return withNone(
    entries.flatMap((entry) => locationOptions(entry)),
    none,
  );
}

export function outfitOptions(
  book: HifiLookbookWire,
  member: HifiCastMember,
  none: string,
): PickerOption[] {
  const entry = entryOfKb(book, member.kbId);
  if (!entry) {
    return [];
  }
  const variants = entry.variants
    .filter((variant) => !variant.base)
    .map((variant) => ({
      value: `lb:${entry.id}/${variant.id}`,
      label: variant.name,
      icon: 'shirt',
    }));
  return withNone(variants, none);
}

export function sketchCast(scene: StoryboardScene, cast: HifiCastMember[]): HifiCastMember[] {
  if (scene.cast !== null) {
    return scene.cast
      .map((id) => cast.find((member) => member.kbId === id))
      .filter((member): member is HifiCastMember => member !== undefined);
  }
  const detected = new Set(detectCast(scene, cast).map((member) => member.kbId));
  return cast.filter(
    (member) => detected.has(member.kbId) || scene.outfits[member.kbId] !== undefined,
  );
}

export function characterOptions(cast: HifiCastMember[], taken: Set<string>): PickerOption[] {
  return cast
    .filter((member) => !taken.has(member.kbId))
    .map((member) => ({
      value: member.kbId,
      label: member.name,
      keywords: member.names.join(' '),
    }));
}
