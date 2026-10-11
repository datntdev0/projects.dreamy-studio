import { EncoderAssembleRequest, EncoderClip } from '@services/models/encoder.models';
import { EncoderExportSettings, EncoderHardware } from '@services/models/encoder.models';
import { EncoderMedia, EncoderRender, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderUnit, EncoderWaveform } from '@services/models/encoder.models';

import { encoderHardware, encoderImported, encoderMedia } from './encoder.fixtures';
import { encoderRenders } from './encoder.fixtures';
import { encoderTimeline } from './encoder.fixtures';
import { encoderUnits, EncoderVariant } from './encoder.fixtures';
import { IpcHandlers } from './screen.mocks';

const RENDER_MS = 14000;
const ASSEMBLE_DELAY_MS = 600;
const BYTES_PER_SECOND = 1_450_000;
const SECOND = 1000;
const WAVEFORM_RATE = 100;
const WAVEFORM_LEVEL_MAX = 255;
const FIRST_RENDER_ID = 100;
const EXPORT_DIR = 'D:\\Dreamy\\exports';
const NARRATION_TRACK = 'a1';
const SOFTWARE_ENCODERS: Record<string, string> = {
  h264: 'libx264',
  h265: 'libx265',
  prores: 'prores_ks',
  vp9: 'libvpx-vp9',
};
const HARDWARE_ENCODERS: Record<string, string> = { h264: 'h264_nvenc', h265: 'hevc_nvenc' };

interface ActiveRender {
  render: EncoderRender;
  startedAt: number | null;
}

interface EncoderMockState {
  timeline: EncoderTimeline | null;
  history: EncoderRender[];
  active: ActiveRender[];
  nextId: number;
}

function pause(ms: number): Promise<void> {
  return new Promise(resolveLater.bind(null, ms));
}

function resolveLater(ms: number, resolve: () => void): void {
  setTimeout(resolve, ms);
}

function timelineEnd(timeline: EncoderTimeline | null): number {
  let end = 0;
  for (const clip of timeline?.clips ?? []) {
    end = Math.max(end, clip.startMs + clip.durationMs);
  }
  return end;
}

function summaryOf(settings: EncoderExportSettings): string {
  const audio = `${settings.audioCodec.toUpperCase()} ${settings.audioKbps}k`;
  if (settings.videoCodec === 'none') {
    return audio;
  }
  return `${settings.videoCodec.toUpperCase()} · ${settings.width}×${settings.height} · ${settings.fps}fps · ${audio}`;
}

function videoEncoderOf(settings: EncoderExportSettings): string | null {
  const software = SOFTWARE_ENCODERS[settings.videoCodec] ?? null;
  const hardware = HARDWARE_ENCODERS[settings.videoCodec] ?? software;
  return settings.acceleration === 'cpu' ? software : hardware;
}

function queuedRender(state: EncoderMockState, settings: EncoderExportSettings): EncoderRender {
  const durationMs =
    settings.range === 'marks'
      ? settings.rangeOutMs - settings.rangeInMs
      : timelineEnd(state.timeline);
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
  };
}

function exportPremiere(state: EncoderMockState, args: Record<string, unknown>): EncoderRender {
  const settings = args['settings'] as EncoderExportSettings;
  const sequence = state.timeline?.sequence ?? { width: 1920, height: 1080, fps: 24 };
  const render: EncoderRender = {
    ...queuedRender(state, settings),
    fileName: settings.fileName,
    presetId: 'premiere-xml',
    summary: `Premiere Pro XML · ${sequence.width}×${sequence.height} · ${sequence.fps}fps`,
    status: 'done',
    progress: 1,
    etaSec: 0,
    sizeBytes: 48_000,
    path: `exports/${settings.fileName}.xml`,
    videoEncoder: null,
  };
  state.history = [render, ...state.history];
  return structuredClone(render);
}

function advance(state: EncoderMockState, now: number): void {
  const finished: EncoderRender[] = [];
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

function listRenders(state: EncoderMockState): EncoderRender[] {
  advance(state, Date.now());
  const active = state.active.map(renderOf).reverse();
  return structuredClone([...active, ...state.history]);
}

function renderOf(entry: ActiveRender): EncoderRender {
  return entry.render;
}

function startRender(state: EncoderMockState, args: Record<string, unknown>): EncoderRender {
  const render = queuedRender(state, args['settings'] as EncoderExportSettings);
  state.active.push({ render, startedAt: null });
  advance(state, Date.now());
  return structuredClone(render);
}

function cancelRender(state: EncoderMockState, args: Record<string, unknown>): void {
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
  state: EncoderMockState,
  args: Record<string, unknown>,
): Promise<EncoderTimeline> {
  const request = args['request'] as EncoderAssembleRequest;
  await pause(ASSEMBLE_DELAY_MS);
  const timeline = encoderTimeline();
  state.timeline = request.narrationMediaId
    ? timeline
    : { ...timeline, clips: timeline.clips.filter(isNotNarration) };
  return structuredClone(state.timeline);
}

function isNotNarration(clip: EncoderClip): boolean {
  return clip.trackId !== NARRATION_TRACK;
}

function listUnits(): EncoderUnit[] {
  return encoderUnits();
}

function listHardware(): EncoderHardware[] {
  return encoderHardware();
}

function listMedia(): EncoderMedia[] {
  return encoderMedia();
}

function importMedia(args: Record<string, unknown>): EncoderMedia[] {
  const paths = args['paths'] as string[];
  return paths.map(encoderImported);
}

function pickImages(): string[] {
  return ['D:\\Dreamy\\badges\\harbor-badge.png'];
}

function prepareMedia(args: Record<string, unknown>): EncoderMedia {
  const mediaId = String(args['mediaId']);
  return structuredClone(encoderMedia().find(hasMediaId.bind(null, mediaId)) as EncoderMedia);
}

function waveformLevel(envelope: number, index: number): number {
  const texture = Math.abs(Math.sin(index * 1.7) * Math.cos(index * 0.43 + 1));
  return Math.round(Math.min(1, envelope * (0.45 + 0.55 * texture)) * WAVEFORM_LEVEL_MAX);
}

function waveformPeaks(media: EncoderMedia): number[] {
  const envelope = media.peaks ?? [];
  const count = envelope.length === 0 ? 0 : Math.ceil((media.durationMs / SECOND) * WAVEFORM_RATE);
  const peaks: number[] = [];
  for (let index = 0; index < count; index++) {
    peaks.push(waveformLevel(envelope[Math.floor((index * envelope.length) / count)], index));
  }
  return peaks;
}

function waveformMedia(args: Record<string, unknown>): EncoderWaveform {
  const mediaId = String(args['mediaId']);
  const media = encoderMedia().find(hasMediaId.bind(null, mediaId));
  return { rate: WAVEFORM_RATE, peaks: media ? waveformPeaks(media) : [] };
}

function hasMediaId(id: string, media: EncoderMedia): boolean {
  return media.id === id;
}

function openRender(): void {
  return;
}

function saveTimeline(state: EncoderMockState, args: Record<string, unknown>): void {
  state.timeline = structuredClone(args['timeline'] as EncoderTimeline);
}

function getTimeline(state: EncoderMockState): EncoderTimeline | null {
  return state.timeline ? structuredClone(state.timeline) : null;
}

function initialState(variant: EncoderVariant): EncoderMockState {
  const state: EncoderMockState = {
    timeline: variant === 'empty' ? null : encoderTimeline(variant),
    history: encoderRenders(variant),
    active: [],
    nextId: FIRST_RENDER_ID,
  };
  if (variant === 'rendering') {
    seedRendering(state);
  }
  return state;
}

function seedRendering(state: EncoderMockState): void {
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
    render: queuedRender(state, youtube as EncoderExportSettings),
    startedAt: Date.now() - RENDER_MS * 0.38,
  });
  state.active.push({
    render: queuedRender(state, audio as EncoderExportSettings),
    startedAt: null,
  });
}

export function encoderHandlers(variant: EncoderVariant = 'default'): IpcHandlers {
  const state = initialState(variant);
  return {
    postproduction_encoder_get: getTimeline.bind(null, state),
    postproduction_encoder_save: saveTimeline.bind(null, state),
    postproduction_encoder_assemble: assemble.bind(null, state),
    postproduction_encoder_units: listUnits,
    postproduction_encoder_hardware: listHardware,
    postproduction_encoder_media: listMedia,
    postproduction_encoder_media_import: importMedia,
    library_image_pick: pickImages,
    postproduction_encoder_media_prepare: prepareMedia,
    postproduction_encoder_waveform: waveformMedia,
    postproduction_encoder_render_open: openRender,
    postproduction_encoder_renders: listRenders.bind(null, state),
    postproduction_encoder_render: startRender.bind(null, state),
    postproduction_encoder_render_cancel: cancelRender.bind(null, state),
    postproduction_encoder_premiere: exportPremiere.bind(null, state),
  };
}
