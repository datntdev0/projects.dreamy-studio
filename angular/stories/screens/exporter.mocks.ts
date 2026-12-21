import { clipEnd } from '@features/postproduction/exporter/exporter.rules';
import { demoLevels, SPECTRUM_BANDS } from '@features/postproduction/exporter/exporter.spectrum';
import { ExporterAssembleRequest, ExporterAssembleSegment } from '@services/models/exporter.models';
import { ExporterClip } from '@services/models/exporter.models';
import { ExporterHardware, ExportSettings } from '@services/models/exporter.models';
import { ExporterMedia, ExporterRender, ExporterTimeline } from '@services/models/exporter.models';
import { ExporterSpectrumPayload } from '@services/models/exporter.models';
import { ExporterEpisode, ExporterEpisodeBook } from '@services/models/exporter.models';
import { ExporterEpisodePlan, ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterUnit, ExporterWaveform } from '@services/models/exporter.models';
import { MAIN_EPISODE_ID, timelineEndMs } from '@services/models/exporter.models';

import { assembledEpisodeIds, episodeList, episodePlan } from './exporter.episodes.fixtures';
import { episodeNarrations, episodeRenders, episodeUnits } from './exporter.episodes.fixtures';
import { exporterHardware, exporterImported, exporterMedia } from './exporter.fixtures';
import { exporterRenders } from './exporter.fixtures';
import { exporterTimeline } from './exporter.fixtures';
import { exporterUnits, ExporterVariant } from './exporter.fixtures';
import { IpcHandlers } from './screen.mocks';

const RENDER_MS = 14000;
const ASSEMBLE_DELAY_MS = 600;
const BYTES_PER_SECOND = 1_450_000;
const SECOND = 1000;
const WAVEFORM_RATE = 100;
const WAVEFORM_LEVEL_MAX = 255;
const SPECTRUM_RATE = 30;
const FIRST_RENDER_ID = 100;
const EXPORT_DIR = 'D:\\Dreamy\\exporter\\output';
const NARRATION_TRACK = 'a1';
const PICTURE_TRACK = 'v1';
const SOFTWARE_ENCODERS: Record<string, string> = {
  h264: 'libx264',
  h265: 'libx265',
  prores: 'prores_ks',
  vp9: 'libvpx-vp9',
};
const HARDWARE_ENCODERS: Record<string, string> = { h264: 'h264_nvenc', h265: 'hevc_nvenc' };

interface ActiveRender {
  render: ExporterRender;
  startedAt: number | null;
}

interface ExporterMockState {
  timelines: Record<string, ExporterTimeline | null>;
  plan: ExporterEpisodePlan;
  episodes: ExporterEpisode[];
  units: ExporterUnit[];
  media: ExporterMedia[];
  history: ExporterRender[];
  active: ActiveRender[];
  nextId: number;
  nextEpisode: number;
}

function pause(ms: number): Promise<void> {
  return new Promise(resolveLater.bind(null, ms));
}

function resolveLater(ms: number, resolve: () => void): void {
  setTimeout(resolve, ms);
}

function timelineEnd(timeline: ExporterTimeline | null): number {
  let end = 0;
  for (const clip of timeline?.clips ?? []) {
    end = Math.max(end, clip.startMs + clip.durationMs);
  }
  return end;
}

function summaryOf(settings: ExportSettings): string {
  const audio = `${settings.audioCodec.toUpperCase()} ${settings.audioKbps}k`;
  if (settings.videoCodec === 'none') {
    return audio;
  }
  return `${settings.videoCodec.toUpperCase()} · ${settings.width}×${settings.height} · ${settings.fps}fps · ${audio}`;
}

function videoEncoderOf(settings: ExportSettings): string | null {
  const software = SOFTWARE_ENCODERS[settings.videoCodec] ?? null;
  const hardware = HARDWARE_ENCODERS[settings.videoCodec] ?? software;
  return settings.acceleration === 'cpu' ? software : hardware;
}

function queuedRender(state: ExporterMockState, settings: ExportSettings): ExporterRender {
  const durationMs =
    settings.range === 'marks'
      ? settings.rangeOutMs - settings.rangeInMs
      : timelineEnd(state.timelines[settings.episodeId ?? MAIN_EPISODE_ID] ?? null);
  return {
    id: state.nextId++,
    fileName: `${settings.fileName}.${settings.container}`,
    presetId: settings.presetId,
    summary: summaryOf(settings),
    status: 'queued',
    progress: 0,
    etaSec: Math.round(RENDER_MS / SECOND),
    sizeBytes: 0,
    durationMs,
    createdAt: new Date().toISOString(),
    error: null,
    path: null,
    subtitlePath: null,
    videoEncoder: videoEncoderOf(settings),
    episodeId: settings.episodeId ?? null,
  };
}

function advance(state: ExporterMockState, now: number): void {
  const finished: ExporterRender[] = [];
  let clock = now;
  for (const entry of state.active) {
    entry.startedAt ??= clock;
    const progress = Math.min(1, (clock - entry.startedAt) / RENDER_MS);
    entry.render = {
      ...entry.render,
      status: progress >= 1 ? 'done' : 'running',
      progress,
      etaSec: Math.ceil(((1 - progress) * RENDER_MS) / SECOND),
      sizeBytes: Math.round((entry.render.durationMs / SECOND) * BYTES_PER_SECOND * progress),
      path: progress >= 1 ? `${EXPORT_DIR}\\${entry.render.fileName}` : null,
    };
    if (progress < 1) {
      break;
    }
    finished.push(entry.render);
    clock = entry.startedAt + RENDER_MS;
  }
  state.active = state.active.slice(finished.length);
  state.history = [...finished.reverse(), ...state.history];
}

function listRenders(state: ExporterMockState): ExporterRender[] {
  advance(state, Date.now());
  const active = state.active.map(renderOf).reverse();
  return structuredClone([...active, ...state.history]);
}

function renderOf(entry: ActiveRender): ExporterRender {
  return entry.render;
}

function startRender(state: ExporterMockState, args: Record<string, unknown>): ExporterRender {
  const render = queuedRender(state, args['settings'] as ExportSettings);
  state.active.push({ render, startedAt: null });
  advance(state, Date.now());
  return structuredClone(render);
}

function cancelRender(state: ExporterMockState, args: Record<string, unknown>): void {
  const id = Number(args['renderId']);
  const index = state.active.findIndex(hasRenderId.bind(null, id));
  if (index < 0) {
    return;
  }
  const [entry] = state.active.splice(index, 1);
  state.history = [{ ...entry.render, status: 'cancelled', etaSec: 0 }, ...state.history];
  if (index === 0 && state.active[0]) {
    state.active[0].startedAt = Date.now();
  }
}

function hasRenderId(id: number, entry: ActiveRender): boolean {
  return entry.render.id === id;
}

async function assemble(
  state: ExporterMockState,
  args: Record<string, unknown>,
): Promise<ExporterTimeline> {
  const request = args['request'] as ExporterAssembleRequest;
  await pause(ASSEMBLE_DELAY_MS);
  const timeline = { ...exporterTimeline(), media: state.media };
  const clips: ExporterClip[] = [];
  let startMs = 0;
  for (const segment of request.segments) {
    const parts = segmentClips(timeline, segment, startMs);
    clips.push(...parts);
    startMs = Math.max(startMs, ...parts.map(clipEnd));
  }
  const assembled = { ...timeline, clips, updatedAt: new Date().toISOString() };
  state.timelines[episodeKey(args)] = assembled;
  return structuredClone(assembled);
}

function segmentClips(
  timeline: ExporterTimeline,
  segment: ExporterAssembleSegment,
  startMs: number,
): ExporterClip[] {
  const story = timeline.media.find(isStoryOf.bind(null, segment.unitId));
  const narration = timeline.media.find(hasMediaId.bind(null, segment.narrationMediaId ?? ''));
  const clips: ExporterClip[] = [];
  if (story) {
    clips.push(assembledClip(timeline, story, PICTURE_TRACK, startMs));
  }
  if (narration) {
    clips.push(assembledClip(timeline, narration, NARRATION_TRACK, startMs));
  }
  return clips;
}

function assembledClip(
  timeline: ExporterTimeline,
  media: ExporterMedia,
  trackId: string,
  startMs: number,
): ExporterClip {
  const id = `${trackId}-${startMs}`;
  const { durationMs } = media;
  return { ...timeline.clips[0], id, trackId, mediaId: media.id, startMs, inMs: 0, durationMs };
}

function isStoryOf(unitId: string, media: ExporterMedia): boolean {
  return media.source === 'storybook' && media.unitId === unitId;
}

function listUnits(state: ExporterMockState): ExporterUnit[] {
  return structuredClone(state.units);
}

function episodeKey(args: Record<string, unknown>): string {
  return String(args['episodeId'] ?? MAIN_EPISODE_ID);
}

function summaryOfEpisode(
  state: ExporterMockState,
  episode: ExporterEpisode,
): ExporterEpisodeSummary {
  const timeline = state.timelines[episode.id] ?? null;
  return {
    ...episode,
    assembled: timeline !== null,
    durationMs: timeline ? timelineEndMs(timeline) : 0,
    updatedAt: timeline?.updatedAt ?? '',
  };
}

function listEpisodes(state: ExporterMockState): ExporterEpisodeBook {
  const main: ExporterEpisode = { id: MAIN_EPISODE_ID, no: 1, title: '', unitIds: [] };
  const episodes = state.plan.mode === 'single' ? [main] : state.episodes;
  return structuredClone({
    plan: state.plan,
    episodes: episodes.map(summaryOfEpisode.bind(null, state)),
  });
}

function saveEpisodes(
  state: ExporterMockState,
  args: Record<string, unknown>,
): ExporterEpisodeBook {
  const plan = args['plan'] as ExporterEpisodePlan;
  const incoming = plan.mode === 'single' ? [] : (args['episodes'] as ExporterEpisode[]);
  const previous = state.episodes;
  state.plan = structuredClone(plan);
  state.episodes = incoming.map(assignEpisodeId.bind(null, state, previous));
  for (const episode of previous) {
    if (!state.episodes.some(hasEpisodeId.bind(null, episode.id))) {
      delete state.timelines[episode.id];
    }
  }
  return listEpisodes(state);
}

function assignEpisodeId(
  state: ExporterMockState,
  previous: ExporterEpisode[],
  episode: ExporterEpisode,
  index: number,
): ExporterEpisode {
  const kept = previous.find(sameEpisodeUnits.bind(null, episode));
  const id = episode.id || kept?.id || `ep${String(state.nextEpisode++).padStart(4, '0')}`;
  return { ...episode, id, no: index + 1 };
}

function sameEpisodeUnits(left: ExporterEpisode, right: ExporterEpisode): boolean {
  return left.unitIds.join('|') === right.unitIds.join('|');
}

function hasEpisodeId(id: string, episode: ExporterEpisode): boolean {
  return episode.id === id;
}

function listHardware(): ExporterHardware[] {
  return exporterHardware();
}

function listMedia(state: ExporterMockState): ExporterMedia[] {
  return structuredClone(state.media);
}

function importMedia(args: Record<string, unknown>): ExporterMedia[] {
  const paths = args['paths'] as string[];
  return paths.map(exporterImported);
}

function pickImages(): string[] {
  return ['D:\\Dreamy\\badges\\harbor-badge.png'];
}

function prepareMedia(args: Record<string, unknown>): ExporterMedia {
  const mediaId = String(args['mediaId']);
  return structuredClone(exporterMedia().find(hasMediaId.bind(null, mediaId)) as ExporterMedia);
}

function waveformLevel(envelope: number, index: number): number {
  const texture = Math.abs(Math.sin(index * 1.7) * Math.cos(index * 0.43 + 1));
  return Math.round(Math.min(1, envelope * (0.45 + 0.55 * texture)) * WAVEFORM_LEVEL_MAX);
}

function waveformPeaks(media: ExporterMedia): number[] {
  const envelope = media.peaks ?? [];
  const count = envelope.length === 0 ? 0 : Math.ceil((media.durationMs / SECOND) * WAVEFORM_RATE);
  const peaks: number[] = [];
  for (let index = 0; index < count; index++) {
    peaks.push(waveformLevel(envelope[Math.floor((index * envelope.length) / count)], index));
  }
  return peaks;
}

function waveformMedia(args: Record<string, unknown>): ExporterWaveform {
  const mediaId = String(args['mediaId']);
  const media = exporterMedia().find(hasMediaId.bind(null, mediaId));
  return { rate: WAVEFORM_RATE, peaks: media ? waveformPeaks(media) : [] };
}

function spectrumByte(level: number): string {
  return String.fromCharCode(Math.round(level * WAVEFORM_LEVEL_MAX));
}

function spectrumMedia(args: Record<string, unknown>): ExporterSpectrumPayload {
  const media = exporterMedia().find(hasMediaId.bind(null, String(args['mediaId'])));
  const count = Math.ceil(((media?.durationMs ?? 0) / SECOND) * SPECTRUM_RATE);
  let binary = '';
  for (let frame = 0; frame < count; frame++) {
    binary += demoLevels(frame / SPECTRUM_RATE)
      .map(spectrumByte)
      .join('');
  }
  return { rate: SPECTRUM_RATE, bands: SPECTRUM_BANDS, levels: btoa(binary) };
}

function hasMediaId(id: string, media: ExporterMedia): boolean {
  return media.id === id;
}

function openRender(): void {
  return;
}

function saveTimeline(state: ExporterMockState, args: Record<string, unknown>): void {
  state.timelines[episodeKey(args)] = structuredClone(args['timeline'] as ExporterTimeline);
}

function getTimeline(
  state: ExporterMockState,
  args: Record<string, unknown>,
): ExporterTimeline | null {
  const timeline = state.timelines[episodeKey(args)] ?? null;
  return timeline ? structuredClone(timeline) : null;
}

function initialState(variant: ExporterVariant): ExporterMockState {
  if (variant === 'episodes') {
    return episodeState();
  }
  const state: ExporterMockState = {
    timelines: { [MAIN_EPISODE_ID]: variant === 'empty' ? null : exporterTimeline(variant) },
    plan: { mode: 'single', basis: 'chapter', size: 10, title: '' },
    episodes: [],
    units: exporterUnits(),
    media: exporterMedia(),
    history: exporterRenders(variant),
    active: [],
    nextId: FIRST_RENDER_ID,
    nextEpisode: 1,
  };
  if (variant === 'rendering') {
    seedRendering(state);
  }
  return state;
}

function episodeState(): ExporterMockState {
  const timelines: Record<string, ExporterTimeline | null> = {};
  for (const id of assembledEpisodeIds()) {
    timelines[id] = exporterTimeline();
  }
  const episodes = episodeList();
  const state: ExporterMockState = {
    timelines,
    plan: episodePlan(),
    episodes,
    units: episodeUnits(),
    media: [...exporterMedia(), ...episodeNarrations()],
    history: episodeRenders(timelineEndMs(exporterTimeline())),
    active: [],
    nextId: FIRST_RENDER_ID,
    nextEpisode: episodes.length + 1,
  };
  seedEpisodeRender(state);
  return state;
}

function seedEpisodeRender(state: ExporterMockState): void {
  const settings = {
    presetId: 'youtube-1080',
    fileName: 'harrowmere-e02',
    container: 'mp4',
    videoCodec: 'h264',
    width: 1920,
    height: 1080,
    fps: 24,
    audioCodec: 'aac',
    audioKbps: 320,
    range: 'all',
    rangeInMs: 0,
    rangeOutMs: 0,
    loudness: -14,
    acceleration: 'auto',
    episodeId: 'ep0002',
  };
  state.active.push({
    render: queuedRender(state, settings as ExportSettings),
    startedAt: Date.now() - RENDER_MS * 0.42,
  });
}

function seedRendering(state: ExporterMockState): void {
  const base = {
    range: 'all',
    rangeInMs: 0,
    rangeOutMs: 0,
    loudness: -14,
    acceleration: 'auto',
  } as const;
  const youtube = {
    ...base,
    presetId: 'youtube-1080',
    fileName: 'harrowmere-phim-ep1',
    container: 'mp4',
    videoCodec: 'h264',
    width: 1920,
    height: 1080,
    fps: 24,
    audioCodec: 'aac',
    audioKbps: 320,
  };
  const audio = {
    ...base,
    presetId: 'audio-only',
    fileName: 'harrowmere-phim-ep1-mix',
    container: 'wav',
    videoCodec: 'none',
    width: 0,
    height: 0,
    fps: 24,
    audioCodec: 'pcm',
    audioKbps: 1536,
  };
  state.active.push({
    render: queuedRender(state, youtube as ExportSettings),
    startedAt: Date.now() - RENDER_MS * 0.38,
  });
  state.active.push({
    render: queuedRender(state, audio as ExportSettings),
    startedAt: null,
  });
}

export function exporterHandlers(variant: ExporterVariant = 'default'): IpcHandlers {
  const state = initialState(variant);
  return {
    postproduction_exporter_get: getTimeline.bind(null, state),
    postproduction_exporter_save: saveTimeline.bind(null, state),
    postproduction_exporter_assemble: assemble.bind(null, state),
    postproduction_exporter_units: listUnits.bind(null, state),
    postproduction_exporter_episodes: listEpisodes.bind(null, state),
    postproduction_exporter_episodes_save: saveEpisodes.bind(null, state),
    postproduction_exporter_hardware: listHardware,
    postproduction_exporter_media: listMedia.bind(null, state),
    postproduction_exporter_media_import: importMedia,
    library_image_pick: pickImages,
    postproduction_exporter_media_prepare: prepareMedia,
    postproduction_exporter_waveform: waveformMedia,
    postproduction_exporter_spectrum: spectrumMedia,
    postproduction_exporter_render_open: openRender,
    postproduction_exporter_renders: listRenders.bind(null, state),
    postproduction_exporter_render: startRender.bind(null, state),
    postproduction_exporter_render_cancel: cancelRender.bind(null, state),
  };
}
