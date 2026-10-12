import { inject, Injectable, signal } from '@angular/core';
import { narrationMediaId } from '@services/models/storybook.models';
import { ExporterStoreService } from '@services/postproduction-exporter-store.service';

import { StorybookPlayerState } from './storybook.models';
import { idlePlayer, isPlayerOn } from './storybook.rules';

const MILLISECONDS = 1000;

@Injectable({ providedIn: 'root' })
export class StorybookPlayerService {
  private readonly exporter = inject(ExporterStoreService);
  private readonly onTime = this.syncTime.bind(this);
  private readonly onMeta = this.syncDuration.bind(this);
  private readonly onEnded = this.finish.bind(this);
  private readonly onError = this.fail.bind(this);
  private audio: HTMLAudioElement | null = null;
  private token = 0;

  readonly state = signal<StorybookPlayerState>(idlePlayer());

  isOn(projectId: number, chapterId: string): boolean {
    return isPlayerOn(this.state(), projectId, chapterId);
  }

  async play(projectId: number, chapterId: string, fromMs: number): Promise<void> {
    if (this.isOn(projectId, chapterId) && this.state().status !== 'failed') {
      this.seek(fromMs);
      this.resume();
      return;
    }
    const token = this.restart(projectId, chapterId, fromMs);
    try {
      const media = await this.exporter.mediaPrepare(
        projectId,
        narrationMediaId(projectId, chapterId),
      );
      if (token === this.token) {
        this.attach(media.url);
      }
    } catch {
      if (token === this.token) {
        this.fail();
      }
    }
  }

  toggle(): void {
    if (this.state().playing) {
      this.pause();
    } else {
      this.resume();
    }
  }

  pause(): void {
    this.audio?.pause();
    this.patch({ playing: false });
  }

  seek(positionMs: number): void {
    const position = Math.max(0, positionMs);
    if (this.audio) {
      this.audio.currentTime = position / MILLISECONDS;
    }
    this.patch({ positionMs: position });
  }

  stop(): void {
    this.token += 1;
    this.release();
    this.state.set(idlePlayer());
  }

  private resume(): void {
    if (this.audio && this.state().status === 'ready') {
      void this.audio.play().catch(this.onError);
      this.patch({ playing: true });
    }
  }

  private restart(projectId: number, chapterId: string, fromMs: number): number {
    this.token += 1;
    this.release();
    this.state.set({
      ...idlePlayer(),
      projectId,
      chapterId,
      status: 'loading',
      positionMs: fromMs,
    });
    return this.token;
  }

  private attach(url: string | null): void {
    if (!url) {
      this.fail();
      return;
    }
    const audio = new Audio(url);
    audio.addEventListener('timeupdate', this.onTime);
    audio.addEventListener('loadedmetadata', this.onMeta);
    audio.addEventListener('ended', this.onEnded);
    audio.addEventListener('error', this.onError);
    audio.currentTime = this.state().positionMs / MILLISECONDS;
    this.audio = audio;
    this.patch({ status: 'ready' });
    this.resume();
  }

  private release(): void {
    const audio = this.audio;
    if (audio) {
      audio.pause();
      audio.removeEventListener('timeupdate', this.onTime);
      audio.removeEventListener('loadedmetadata', this.onMeta);
      audio.removeEventListener('ended', this.onEnded);
      audio.removeEventListener('error', this.onError);
      audio.removeAttribute('src');
    }
    this.audio = null;
  }

  private syncTime(): void {
    if (this.audio) {
      this.patch({ positionMs: Math.round(this.audio.currentTime * MILLISECONDS) });
    }
  }

  private syncDuration(): void {
    const seconds = this.audio?.duration ?? 0;
    if (Number.isFinite(seconds)) {
      this.patch({ durationMs: Math.round(seconds * MILLISECONDS) });
    }
  }

  private finish(): void {
    this.patch({ playing: false, positionMs: this.state().durationMs });
  }

  private fail(): void {
    this.release();
    this.patch({ status: 'failed', playing: false });
  }

  private patch(patch: Partial<StorybookPlayerState>): void {
    this.state.set({ ...this.state(), ...patch });
  }
}
