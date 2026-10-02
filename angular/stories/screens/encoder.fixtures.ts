import { EncoderClip, EncoderMedia, EncoderMediaKind } from '@services/models/encoder.models';
import { EncoderMediaSource, EncoderRender, EncoderUnit } from '@services/models/encoder.models';
import { EncoderHardware, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderTrack } from '@services/models/encoder.models';

import { hifiArt } from './storyboard.hifi.art';

export const ENCODER_PROJECT = 3;

export type EncoderVariant = 'default' | 'empty' | 'rendering' | 'overlay' | 'manyTracks';

const PEAK_COUNT = 240;
const SECOND = 1000;
const STAMP = '2026-12-07T15:20:00Z';

const AMBER = '#e0a458';
const VIOLET = '#8b5cf6';
const TEAL = '#2dd4bf';
const ROSE = '#f472b6';
const SLATE = '#94a3b8';
const LOGO_SIZE = 512;
const IMPORT_FILE = 'harbor-badge-3fa91c07de.png';

function badgeArt(fill: string, label: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">` +
    `<circle cx="128" cy="128" r="116" fill="${fill}" stroke="#fff" stroke-width="8"/>` +
    `<text x="128" y="152" font-size="72" font-family="serif" text-anchor="middle" fill="#fff">` +
    `${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

interface MediaSeed {
  id: string;
  kind: EncoderMediaKind;
  source: EncoderMediaSource;
  name: string;
  group: string;
  seconds: number;
  unitId?: string;
  art?: [string[], boolean, number];
  image?: string;
  size?: [number, number];
}

type ClipSeed = [string, string, string, number, number, Partial<EncoderClip>?];

function peaksOf(seed: number, energy: number): number[] {
  const peaks: number[] = [];
  for (let index = 0; index < PEAK_COUNT; index++) {
    const wave = Math.abs(Math.sin(index * 0.37 + seed) * Math.cos(index * 0.11 + seed * 2));
    const swell = 0.55 + 0.45 * Math.sin(index / 18 + seed);
    peaks.push(Math.min(0.96, 0.08 + wave * swell * energy));
  }
  return peaks;
}

function mediaOf(seed: MediaSeed, index: number): EncoderMedia {
  const art = seed.art;
  return {
    id: seed.id,
    kind: seed.kind,
    source: seed.source,
    ref: seed.id,
    name: seed.name,
    group: seed.group,
    unitId: seed.unitId ?? null,
    durationMs: seed.seconds * SECOND,
    width: seed.size?.[0] ?? null,
    height: seed.size?.[1] ?? null,
    thumb: art ? hifiArt(art[0], art[1], art[2]) : (seed.image ?? null),
    url: seed.image ?? null,
    missing: false,
    peaks: seed.kind === 'audio' ? peaksOf(index, seed.source === 'audiobook' ? 0.8 : 1) : null,
  };
}

const MEDIA_SEEDS: MediaSeed[] = [
  {
    id: 'f1',
    unitId: 'u1',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch1 · Sc1 · Shot 1',
    group: 'Chợ đêm Harrowmere',
    seconds: 0,
    art: [[AMBER], true, 1],
  },
  {
    id: 'f2',
    unitId: 'u1',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch1 · Sc1 · Shot 2',
    group: 'Chợ đêm Harrowmere',
    seconds: 0,
    art: [[AMBER, VIOLET], true, 2],
  },
  {
    id: 'f3',
    unitId: 'u1',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch1 · Sc1 · Shot 4',
    group: 'Chợ đêm Harrowmere',
    seconds: 0,
    art: [[VIOLET], true, 4],
  },
  {
    id: 'f4',
    unitId: 'u1',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch1 · Sc2 · Shot 1',
    group: 'Bến cảng sương mù',
    seconds: 0,
    art: [[TEAL], false, 5],
  },
  {
    id: 'f5',
    unitId: 'u1',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch1 · Sc2 · Shot 3',
    group: 'Bến cảng sương mù',
    seconds: 0,
    art: [[TEAL, AMBER], false, 7],
  },
  {
    id: 'f6',
    unitId: 'u2',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch2 · Sc1 · Shot 1',
    group: 'Tháp đồng hồ',
    seconds: 0,
    art: [[ROSE], false, 8],
  },
  {
    id: 'f7',
    unitId: 'u2',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch2 · Sc1 · Shot 2',
    group: 'Tháp đồng hồ',
    seconds: 0,
    art: [[ROSE, SLATE, AMBER], false, 9],
  },
  {
    id: 'f8',
    unitId: 'u2',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch2 · Sc1 · Shot 3',
    group: 'Tháp đồng hồ',
    seconds: 0,
    art: [[SLATE], true, 11],
  },
  {
    id: 'f9',
    unitId: 'u2',
    kind: 'image',
    source: 'storyboard',
    name: 'Ch2 · Sc2 · Shot 1',
    group: 'Mái vòm kính',
    seconds: 0,
    art: [[VIOLET, TEAL], true, 12],
  },
  {
    id: 'k1',
    kind: 'video',
    source: 'canvas',
    name: 'Lantern crowd · v3',
    group: 'Image → Video · 6s',
    seconds: 6,
    art: [[AMBER, AMBER, VIOLET], true, 3],
  },
  {
    id: 'k2',
    kind: 'video',
    source: 'canvas',
    name: 'Harbor dolly · v2',
    group: 'Image → Video · 8s',
    seconds: 8,
    art: [[TEAL, SLATE], false, 6],
  },
  {
    id: 'k3',
    kind: 'video',
    source: 'canvas',
    name: 'Bell tower orbit · v1',
    group: 'Image → Video · 5s',
    seconds: 5,
    art: [[ROSE, VIOLET], false, 10],
  },
  {
    id: 'lib:image:1',
    kind: 'image',
    source: 'library',
    name: 'Dreamy logo',
    group: 'Library images',
    seconds: 0,
    image: badgeArt(VIOLET, 'D'),
    size: [LOGO_SIZE, LOGO_SIZE],
  },
  {
    id: `imp:${IMPORT_FILE}`,
    kind: 'image',
    source: 'import',
    name: IMPORT_FILE,
    group: 'Imported images',
    seconds: 0,
    image: badgeArt(TEAL, 'H'),
    size: [LOGO_SIZE, LOGO_SIZE],
  },
  {
    id: 'n1',
    unitId: 'u1',
    kind: 'audio',
    source: 'audiobook',
    name: 'Chương 1 · Phần 1',
    group: 'Giọng kể · Mai',
    seconds: 19,
  },
  {
    id: 'n2',
    unitId: 'u1',
    kind: 'audio',
    source: 'audiobook',
    name: 'Chương 1 · Phần 2',
    group: 'Giọng kể · Mai',
    seconds: 15,
  },
  {
    id: 'n3',
    unitId: 'u2',
    kind: 'audio',
    source: 'audiobook',
    name: 'Chương 2 · Phần 1',
    group: 'Giọng kể · Mai',
    seconds: 15,
  },
  {
    id: 'm1',
    kind: 'audio',
    source: 'library',
    name: 'Night theme',
    group: 'Nhạc nền · 0:40',
    seconds: 40,
  },
  {
    id: 'm2',
    kind: 'audio',
    source: 'library',
    name: 'Harbor dawn',
    group: 'Nhạc nền · 0:30',
    seconds: 30,
  },
  {
    id: 'm3',
    kind: 'audio',
    source: 'library',
    name: 'Glass dome pad',
    group: 'Nhạc nền · 0:45',
    seconds: 45,
  },
  {
    id: 's1',
    kind: 'audio',
    source: 'library',
    name: 'Crowd ambience',
    group: 'Hiệu ứng · 0:12',
    seconds: 12,
  },
  {
    id: 's2',
    kind: 'audio',
    source: 'library',
    name: 'Seagulls',
    group: 'Hiệu ứng · 0:08',
    seconds: 8,
  },
  {
    id: 's3',
    kind: 'audio',
    source: 'library',
    name: 'Clock bell',
    group: 'Hiệu ứng · 0:05',
    seconds: 5,
  },
  {
    id: 't1',
    kind: 'title',
    source: 'title',
    name: 'HARROWMERE',
    group: 'Tiêu đề mở đầu',
    seconds: 0,
  },
  {
    id: 't2',
    kind: 'title',
    source: 'title',
    name: 'Lower third',
    group: 'Chú thích cảnh',
    seconds: 0,
  },
  {
    id: 't3',
    kind: 'title',
    source: 'title',
    name: 'End credits',
    group: 'Danh đề cuối',
    seconds: 0,
  },
  {
    id: 'effect:spectrum',
    kind: 'spectrum',
    source: 'effect',
    name: 'Audio Spectrum',
    group: '',
    seconds: 0,
  },
];

const TRACKS: EncoderTrack[] = [
  { id: 'v2', kind: 'video', name: 'Titles', muted: false, locked: false, hidden: false },
  { id: 'v1', kind: 'video', name: 'Picture', muted: false, locked: false, hidden: false },
  { id: 'a1', kind: 'audio', name: 'Narration', muted: false, locked: false, hidden: false },
  { id: 'a2', kind: 'audio', name: 'Music', muted: false, locked: false, hidden: false },
  { id: 'a3', kind: 'audio', name: 'SFX', muted: false, locked: true, hidden: false },
];

const CLIP_SEEDS: ClipSeed[] = [
  ['c1', 'v1', 'f1', 0, 4.5, { motion: 'zoom-in', transition: 'fade', transitionMs: 1200 }],
  ['c2', 'v1', 'f2', 4.5, 5, { motion: 'pan-right' }],
  ['c3', 'v1', 'k1', 9.5, 6, { volume: 40 }],
  ['c4', 'v1', 'f3', 15.5, 4, { motion: 'zoom-out', transition: 'dissolve', transitionMs: 600 }],
  ['c5', 'v1', 'f4', 19.5, 5, { motion: 'zoom-in', transition: 'fade', transitionMs: 800 }],
  ['c6', 'v1', 'k2', 24.5, 7, { volume: 30 }],
  ['c7', 'v1', 'f5', 31.5, 4.5, { motion: 'pan-left' }],
  ['c8', 'v1', 'f6', 36, 5, { motion: 'zoom-in', transition: 'dissolve', transitionMs: 700 }],
  ['c9', 'v1', 'f7', 41, 6, { motion: 'pan-right' }],
  ['c10', 'v1', 'f8', 47, 5, { motion: 'zoom-out', transition: 'wipe', transitionMs: 500 }],
  ['c11', 'v2', 't1', 0.6, 3.6, { text: 'HARROWMERE', transition: 'fade', transitionMs: 900 }],
  [
    'c12',
    'v2',
    't2',
    19.8,
    3.2,
    { text: 'Bến cảng — trước bình minh', transition: 'fade', transitionMs: 400 },
  ],
  ['c13', 'v2', 't2', 36.3, 3.2, { text: 'Tháp đồng hồ', transition: 'fade', transitionMs: 400 }],
  ['c14', 'a1', 'n1', 0.8, 18.4, { volume: 100 }],
  ['c15', 'a1', 'n2', 20.2, 14.6, { volume: 100 }],
  ['c16', 'a1', 'n3', 36.6, 14.8, { volume: 100 }],
  ['c17', 'a2', 'm1', 0, 36, { volume: 35 }],
  ['c18', 'a2', 'm2', 36, 16, { volume: 35 }],
  ['c19', 'a3', 's1', 1.5, 8, { volume: 60 }],
  ['c20', 'a3', 's2', 20, 6, { volume: 55 }],
  ['c21', 'a3', 's3', 44, 4, { volume: 80 }],
];

function clipOf([id, trackId, mediaId, start, seconds, patch]: ClipSeed): EncoderClip {
  return {
    id,
    trackId,
    mediaId,
    startMs: start * SECOND,
    inMs: 0,
    durationMs: seconds * SECOND,
    volume: 0,
    opacity: 100,
    scale: 100,
    x: 0,
    y: 0,
    fit: 'cover',
    motion: 'none',
    transition: 'cut',
    transitionMs: 500,
    text: '',
    ...patch,
  };
}

const OVERLAY_SEED: ClipSeed = [
  'c22',
  'v2',
  'lib:image:1',
  4.5,
  14,
  { x: 35, y: -35, scale: 25, fit: 'contain' },
];

const MANY_TRACKS: EncoderTrack[] = [
  { id: 'v3', kind: 'video', name: 'Titles', muted: false, locked: false, hidden: false },
  { id: 'v2', kind: 'video', name: 'Overlay', muted: false, locked: false, hidden: false },
  { id: 'v1', kind: 'video', name: 'Picture', muted: false, locked: false, hidden: false },
  { id: 'a1', kind: 'audio', name: 'Narration', muted: false, locked: false, hidden: false },
  { id: 'a2', kind: 'audio', name: 'Music', muted: false, locked: false, hidden: false },
  { id: 'a3', kind: 'audio', name: 'SFX', muted: false, locked: true, hidden: false },
  { id: 'a4', kind: 'audio', name: 'Ambience', muted: true, locked: false, hidden: false },
];

const AMBIENCE_SEED: ClipSeed = ['c23', 'a4', 's2', 10, 6, { volume: 40 }];

const TITLE_MEDIA = ['t1', 't2'];

function onTitleTrack(clip: EncoderClip): EncoderClip {
  return TITLE_MEDIA.includes(clip.mediaId) ? { ...clip, trackId: 'v3' } : clip;
}

function seedsOf(variant: EncoderVariant): ClipSeed[] {
  if (variant === 'overlay') {
    return [...CLIP_SEEDS, OVERLAY_SEED];
  }
  return variant === 'manyTracks' ? [...CLIP_SEEDS, OVERLAY_SEED, AMBIENCE_SEED] : CLIP_SEEDS;
}

export function encoderTimeline(variant: EncoderVariant = 'default'): EncoderTimeline {
  const many = variant === 'manyTracks';
  const clips = seedsOf(variant).map(clipOf);
  return {
    sequence: { width: 1920, height: 1080, fps: 24, sampleRate: 48000 },
    media: encoderMedia(),
    tracks: structuredClone(many ? MANY_TRACKS : TRACKS),
    clips: many ? clips.map(onTitleTrack) : clips,
    updatedAt: STAMP,
  };
}

export function encoderUnits(): EncoderUnit[] {
  return [
    { id: 'u1', no: 1, title: 'Chợ đêm Harrowmere', frames: 5 },
    { id: 'u2', no: 2, title: 'Tháp đồng hồ', frames: 4 },
    { id: 'u3', no: 3, title: 'Hầm rượu cũ', frames: 0 },
  ];
}

export function encoderHardware(): EncoderHardware[] {
  return [
    {
      id: 'cpu',
      label: 'CPU (software)',
      codecs: ['h264', 'h265', 'prores', 'vp9'],
      available: true,
    },
    { id: 'nvenc', label: 'NVIDIA NVENC', codecs: ['h264', 'h265'], available: true },
    { id: 'qsv', label: 'Intel Quick Sync', codecs: ['h264', 'h265'], available: true },
    { id: 'amf', label: 'AMD AMF', codecs: [], available: false },
  ];
}

export function encoderMedia(): EncoderMedia[] {
  return MEDIA_SEEDS.map(mediaOf);
}

export function encoderImported(path: string): EncoderMedia {
  const fileName = path.split(/[\\/]/).pop() ?? IMPORT_FILE;
  return mediaOf(
    {
      id: `imp:${fileName}`,
      kind: 'image',
      source: 'import',
      name: fileName,
      group: 'Imported images',
      seconds: 0,
      image: badgeArt(ROSE, 'I'),
      size: [LOGO_SIZE, LOGO_SIZE],
    },
    0,
  );
}

export function encoderRenders(variant: EncoderVariant): EncoderRender[] {
  const history: EncoderRender[] = [
    {
      id: 2,
      fileName: 'harrowmere-teaser-shorts.mp4',
      presetId: 'shorts-vertical',
      summary: 'H.264 / AVC · 1080×1920 · 24fps · AAC 256k',
      status: 'done',
      progress: 1,
      etaSec: 0,
      sizeBytes: 61_400_000,
      durationMs: 38_000,
      createdAt: '2026-12-06T09:42:00Z',
      error: null,
      path: 'D:\\Dreamy\\exports\\harrowmere-teaser-shorts.mp4',
      subtitlePath: 'D:\\Dreamy\\exports\\harrowmere-teaser-shorts.srt',
      videoEncoder: 'h264_nvenc',
    },
    {
      id: 1,
      fileName: 'harrowmere-rough-cut.mov',
      presetId: 'master-prores',
      summary: 'Apple ProRes 422 · 1920×1080 · 24fps · PCM 1536k',
      status: 'failed',
      progress: 0.42,
      etaSec: 0,
      sizeBytes: 0,
      durationMs: 52_000,
      createdAt: '2026-12-05T17:10:00Z',
      error: 'Disk full: D:\\Dreamy\\exports',
      path: null,
      subtitlePath: null,
      videoEncoder: 'prores_ks',
    },
  ];
  return variant === 'empty' ? [] : history;
}
