import { EncoderSpectrumFrameRequest } from '@services/models/encoder.models';

import { EncoderMonitorSpectrum } from './encoder.models';
import { SPECTRUM_PREVIEW_MAX_WIDTH } from './encoder.spectrum';

export type EncoderSpectrumFetch = (request: EncoderSpectrumFrameRequest) => Promise<ArrayBuffer>;

interface PreviewJob {
  canvas: HTMLCanvasElement;
  request: EncoderSpectrumFrameRequest;
  key: string;
}

interface PreviewSlot {
  busy: boolean;
  pending: PreviewJob | null;
  drawnKey: string | null;
  canvas: HTMLCanvasElement | null;
}

const PNG = 'image/png';

export function previewRequest(
  layer: EncoderMonitorSpectrum,
  cssWidth: number,
  cssHeight: number,
  referenceHeight: number,
): EncoderSpectrumFrameRequest | null {
  if (cssWidth <= 0 || cssHeight <= 0) {
    return null;
  }
  const scale = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(Math.min(SPECTRUM_PREVIEW_MAX_WIDTH, cssWidth * scale)));
  const height = Math.max(1, Math.round((width * cssHeight) / cssWidth));
  return { ...layer.source, spectrum: layer.spectrum, width, height, referenceHeight };
}

function emptySlot(): PreviewSlot {
  return { busy: false, pending: null, drawnKey: null, canvas: null };
}

function clearCanvas(canvas: HTMLCanvasElement): void {
  canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
}

function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap): void {
  if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
  }
  const context = canvas.getContext('2d');
  context?.clearRect(0, 0, canvas.width, canvas.height);
  context?.drawImage(bitmap, 0, 0);
  bitmap.close();
}

export class EncoderSpectrumPreview {
  private readonly slots = new Map<string, PreviewSlot>();

  constructor(private readonly fetchFrame: EncoderSpectrumFetch) {}

  draw(clipId: string, canvas: HTMLCanvasElement, request: EncoderSpectrumFrameRequest): void {
    const slot = this.slots.get(clipId) ?? emptySlot();
    this.slots.set(clipId, slot);
    const key = JSON.stringify(request);
    if (slot.canvas === canvas && (slot.drawnKey === key || slot.pending?.key === key)) {
      return;
    }
    const job: PreviewJob = { canvas, request, key };
    if (slot.busy) {
      slot.pending = job;
      return;
    }
    void this.run(slot, job);
  }

  retain(clipIds: string[]): void {
    for (const clipId of [...this.slots.keys()]) {
      if (!clipIds.includes(clipId)) {
        this.slots.delete(clipId);
      }
    }
  }

  private async run(slot: PreviewSlot, job: PreviewJob): Promise<void> {
    slot.busy = true;
    slot.canvas = job.canvas;
    slot.drawnKey = job.key;
    try {
      const buffer = await this.fetchFrame(job.request);
      paint(job.canvas, await createImageBitmap(new Blob([buffer], { type: PNG })));
    } catch {
      clearCanvas(job.canvas);
    } finally {
      slot.busy = false;
      this.runPending(slot);
    }
  }

  private runPending(slot: PreviewSlot): void {
    const next = slot.pending;
    slot.pending = null;
    if (next && (next.key !== slot.drawnKey || next.canvas !== slot.canvas)) {
      void this.run(slot, next);
    }
  }
}
