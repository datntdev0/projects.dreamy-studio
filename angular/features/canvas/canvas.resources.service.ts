import { computed, inject, Injectable, Signal } from '@angular/core';

import { LibraryImage } from '../library/library.images.models';
import { LibraryImageService } from '../library/library.images.service';
import { LibraryPrompt } from '../library/library.prompts.models';
import { LibraryPromptService } from '../library/library.prompts.service';
import { LibraryVoice } from '../library/library.voices.models';
import { LibraryVoiceService } from '../library/library.voices.service';
import { CanvasNode, CanvasResourceSource, CanvasResult, CanvasValue } from './canvas.models';
import { CanvasResourceOption, parseResourceRef, resourceOption } from './canvas.resources';

function imageOption(image: LibraryImage): CanvasResourceOption {
  return resourceOption('image', image, `${image.width}×${image.height} · ${image.ext}`);
}

function voiceOption(voice: LibraryVoice): CanvasResourceOption {
  return resourceOption('voice', voice, [voice.engine, voice.language].filter(Boolean).join(' · '));
}

function promptOption(prompt: LibraryPrompt): CanvasResourceOption {
  return resourceOption('prompt', prompt, prompt.text);
}

@Injectable({ providedIn: 'root' })
export class CanvasResourceService {
  private readonly images = inject(LibraryImageService);
  private readonly voices = inject(LibraryVoiceService);
  private readonly prompts = inject(LibraryPromptService);

  private readonly imageOptions = computed(this.buildImageOptions.bind(this));
  private readonly voiceOptions = computed(this.buildVoiceOptions.bind(this));
  private readonly promptOptions = computed(this.buildPromptOptions.bind(this));

  async ensureLoaded(): Promise<void> {
    await Promise.all([
      this.images.ensureLoaded(),
      this.voices.ensureLoaded(),
      this.prompts.ensureLoaded(),
    ]);
  }

  options(source: CanvasResourceSource): CanvasResourceOption[] {
    return this.optionsOf(source)();
  }

  loaded(source: CanvasResourceSource): boolean {
    return this.serviceOf(source).loaded();
  }

  find(value: CanvasValue | undefined): CanvasResourceOption | undefined {
    const ref = parseResourceRef(value);
    return ref ? this.options(ref.source).find((option) => option.id === ref.id) : undefined;
  }

  resolves(value: CanvasValue | undefined): boolean {
    return this.find(value) !== undefined;
  }

  previewOf(node: CanvasNode): CanvasResult | null {
    const value = node.type === 'libimage' ? node.values['asset'] : undefined;
    const option = this.find(value);
    const image = option ? this.thumb(option.ref) : null;
    return option ? { image: image ?? undefined, meta: `${option.label} · ${option.hint}` } : null;
  }

  promptText(id: number): string | null {
    return this.prompts.items().find((prompt) => prompt.id === id)?.text ?? null;
  }

  thumb(value: CanvasValue | undefined): string | null {
    const ref = parseResourceRef(value);
    return ref?.source === 'image' ? this.images.thumb(ref.id) : null;
  }

  private optionsOf(source: CanvasResourceSource): Signal<CanvasResourceOption[]> {
    if (source === 'image') {
      return this.imageOptions;
    }
    return source === 'voice' ? this.voiceOptions : this.promptOptions;
  }

  private serviceOf(source: CanvasResourceSource): { loaded: Signal<boolean> } {
    if (source === 'image') {
      return this.images;
    }
    return source === 'voice' ? this.voices : this.prompts;
  }

  private buildImageOptions(): CanvasResourceOption[] {
    return this.images.items().map(imageOption);
  }

  private buildVoiceOptions(): CanvasResourceOption[] {
    return this.voices.items().map(voiceOption);
  }

  private buildPromptOptions(): CanvasResourceOption[] {
    return this.prompts.items().map(promptOption);
  }
}
