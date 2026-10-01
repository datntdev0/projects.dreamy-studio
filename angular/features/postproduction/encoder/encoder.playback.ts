import { inject, Injectable } from '@angular/core';
import { EncoderClip, EncoderMedia, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderContextService } from '@services/postproduction-encoder-context.service';

import { EncoderMonitorVideo } from './encoder.models';
import { audibleClipsAt, mediaById } from './encoder.rules';

const DRIFT_SEC = 0.15;

const SECOND = 1000;
const FULL_VOLUME = 100;
const SEEK_EPSILON_SEC = 0.02;
const HAVE_FUTURE_DATA = 3;

interface Voice {
  projectId: number;
  url: string;
  audio: HTMLAudioElement;
}

function ignorePlayError(): void {
  return;
}

function volumeOf(clip: EncoderClip): number {
  return Math.min(1, Math.max(0, clip.volume / FULL_VOLUME));
}

function offsetSec(clip: EncoderClip, playheadMs: number): number {
  return (clip.inMs + playheadMs - clip.startMs) / SECOND;
}

function isDrifting(element: HTMLMediaElement, targetSec: number): boolean {
  const ready = element.readyState >= HAVE_FUTURE_DATA;
  return ready && Math.abs(element.currentTime - targetSec) > DRIFT_SEC;
}

function alignPlaying(element: HTMLMediaElement, targetSec: number): void {
  if (element.paused) {
    element.currentTime = targetSec;
    element.play().catch(ignorePlayError);
  } else if (isDrifting(element, targetSec)) {
    element.currentTime = targetSec;
  }
}

function alignPaused(element: HTMLMediaElement, targetSec: number): void {
  element.pause();
  if (Math.abs(element.currentTime - targetSec) > SEEK_EPSILON_SEC) {
    element.currentTime = targetSec;
  }
}

function discard(voice: Voice): void {
  voice.audio.pause();
  voice.audio.removeAttribute('src');
  voice.audio.load();
}

@Injectable({ providedIn: 'root' })
export class EncoderPlayback {
  private readonly context = inject(EncoderContextService);
  private readonly voices = new Map<string, Voice>();

  syncAudio(
    projectId: number,
    timeline: EncoderTimeline,
    playheadMs: number,
    playing: boolean,
  ): void {
    const live = new Set<string>();
    for (const clip of playing ? audibleClipsAt(timeline, playheadMs) : []) {
      const media = mediaById(timeline, clip.mediaId);
      if (media && this.drive(projectId, clip, media, playheadMs)) {
        live.add(this.keyOf(projectId, clip));
      }
    }
    this.release(projectId, live);
  }

  syncVideo(video: HTMLVideoElement, source: EncoderMonitorVideo, playing: boolean): void {
    const targetSec = source.mediaMs / SECOND;
    video.volume = source.volume;
    video.muted = source.volume <= 0;
    if (playing) {
      alignPlaying(video, targetSec);
    } else {
      alignPaused(video, targetSec);
    }
  }

  stop(projectId: number): void {
    this.release(projectId, new Set<string>());
  }

  private drive(
    projectId: number,
    clip: EncoderClip,
    media: EncoderMedia,
    playheadMs: number,
  ): boolean {
    if (!media.url) {
      void this.context.prepare(projectId, media.id);
      return false;
    }
    const voice = this.voiceFor(projectId, clip, media.url);
    voice.audio.volume = volumeOf(clip);
    alignPlaying(voice.audio, offsetSec(clip, playheadMs));
    return true;
  }

  private voiceFor(projectId: number, clip: EncoderClip, url: string): Voice {
    const key = this.keyOf(projectId, clip);
    const existing = this.voices.get(key);
    if (existing?.url === url) {
      return existing;
    }
    if (existing) {
      discard(existing);
    }
    const audio = new Audio(url);
    audio.preload = 'auto';
    const voice: Voice = { projectId, url, audio };
    this.voices.set(key, voice);
    return voice;
  }

  private release(projectId: number, live: Set<string>): void {
    for (const [key, voice] of this.voices) {
      if (voice.projectId === projectId && !live.has(key)) {
        discard(voice);
        this.voices.delete(key);
      }
    }
  }

  private keyOf(projectId: number, clip: EncoderClip): string {
    return `${projectId}:${clip.id}`;
  }
}
