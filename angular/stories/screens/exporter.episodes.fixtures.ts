import { ExporterEpisode, ExporterEpisodePlan } from '@services/models/exporter.models';
import { ExporterMedia, ExporterRender, ExporterUnit } from '@services/models/exporter.models';

const CHAPTER_TITLES = [
  'Chợ đêm Harrowmere',
  'Tháp đồng hồ',
  'Hầm rượu cũ',
  'Người gác đèn',
  'Bến cảng sương mù',
  'Lá thư không tên',
  'Con đường lát đá',
  'Khu vườn bỏ hoang',
  'Tiếng chuông nửa đêm',
  'Chiếc la bàn bạc',
  'Gánh xiếc lang thang',
  'Phố thợ rèn',
  'Cơn bão đầu mùa',
  'Ngọn hải đăng',
  'Thư viện dưới lòng đất',
  'Bản đồ rách',
  'Lời thề bên giếng',
  'Đêm hội hóa trang',
  'Kẻ đưa tin',
  'Cầu treo phía bắc',
  'Mùa đông dài',
  'Tu viện trên núi',
  'Chuyến tàu cuối',
  'Vết sẹo cũ',
  'Hòn đảo không tên',
  'Bức tượng đá',
  'Phiên chợ mùa thu',
  'Ánh lửa trong rừng',
  'Người thợ đồng hồ',
  'Cánh cửa thứ bảy',
  'Thành phố chìm',
  'Bài ca của gió',
  'Đêm trước trận chiến',
  'Lời tiên tri',
  'Ngai vàng bỏ trống',
  'Bình minh ở Harrowmere',
];
const STORY_FRAMES: Record<number, number> = { 1: 5, 2: 4 };
const EPISODE_SIZE = 6;
const ASSEMBLED_EPISODES = ['ep0001', 'ep0002', 'ep0003'];
const STAMP = '2026-12-18T10:00:00Z';
const FIRST_VOICED = 3;
const SECOND = 1000;

function unitAt(title: string, index: number): ExporterUnit {
  const no = index + 1;
  return {
    id: `u${no}`,
    no,
    title,
    frames: STORY_FRAMES[no] ?? 0,
    chapterFrom: no,
    chapterTo: no,
  };
}

function episodeAt(units: ExporterUnit[], index: number): ExporterEpisode {
  const no = index + 1;
  const ids = units.slice(index * EPISODE_SIZE, no * EPISODE_SIZE).map(unitIdOf);
  return { id: `ep${String(no).padStart(4, '0')}`, no, title: `Tập ${no}`, unitIds: ids };
}

function unitIdOf(unit: ExporterUnit): string {
  return unit.id;
}

function doneRender(id: number, episodeNo: number, durationMs: number): ExporterRender {
  const name = `harrowmere-e${String(episodeNo).padStart(2, '0')}.mp4`;
  return {
    id,
    fileName: name,
    presetId: 'youtube-1080',
    summary: 'H.264 / AVC · 1920×1080 · 24fps · AAC 320k',
    status: 'done',
    progress: 1,
    etaSec: 0,
    sizeBytes: 75_400_000,
    durationMs,
    createdAt: STAMP,
    error: null,
    path: `D:\\Dreamy\\exporter\\output\\${name}`,
    subtitlePath: null,
    videoEncoder: 'h264_nvenc',
    episodeId: `ep${String(episodeNo).padStart(4, '0')}`,
  };
}

export function episodeUnits(): ExporterUnit[] {
  return CHAPTER_TITLES.map(unitAt);
}

export function episodePlan(): ExporterEpisodePlan {
  return { mode: 'auto', basis: 'chapter', size: EPISODE_SIZE, title: 'Tập {no}' };
}

export function episodeList(): ExporterEpisode[] {
  const units = episodeUnits();
  const episodes: ExporterEpisode[] = [];
  for (let index = 0; index * EPISODE_SIZE < units.length; index++) {
    episodes.push(episodeAt(units, index));
  }
  return episodes;
}

export function assembledEpisodeIds(): string[] {
  return ASSEMBLED_EPISODES;
}

export function episodeRenders(durationMs: number): ExporterRender[] {
  return [doneRender(11, 1, durationMs)];
}

function narrationOf(unit: ExporterUnit): ExporterMedia {
  const id = `ab:3:${unit.id}`;
  return {
    id,
    kind: 'audio',
    source: 'audiobook',
    ref: id,
    name: `Chương ${unit.no} · ${unit.title}`,
    group: 'Audiobook',
    unitId: unit.id,
    durationMs: (95 + ((unit.no * 37) % 120)) * SECOND,
    width: null,
    height: null,
    thumb: null,
    url: null,
    peaks: null,
    frames: null,
    missing: false,
    hasAudio: true,
  };
}

function isVoiced(unit: ExporterUnit): boolean {
  return unit.no >= FIRST_VOICED && unit.no % 11 !== 0;
}

export function episodeNarrations(): ExporterMedia[] {
  return episodeUnits().filter(isVoiced).map(narrationOf);
}
