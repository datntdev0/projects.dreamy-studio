import { computed, inject, Injectable, Signal, signal } from '@angular/core';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryImage, LibraryPrompt, LibraryVoice } from '@services/models/library.models';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { CanvasNode, CanvasResourceSource, CanvasResult, CanvasValue } from './canvas.models';
import { ProjectImageLabels, ProjectImageSet, ProjectLookbookWire } from './canvas.models';
import { ProjectStoryboardWire } from './canvas.models';
import { CANVAS_MEDIA_SCHEME } from './canvas.output';
import { lookbookImageOptions, projectImagePath, storyboardImageOptions } from './canvas.project';
import { ProjectImageOption } from './canvas.project';
import { CanvasResourceOption, parseResourceRef, resourceOption } from './canvas.resources';

const RESOURCE_NODES = new Set(['libimage', 'projimage']);
const LOOKBOOK_KINDS = ['character', 'location', 'artifact'];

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
  private readonly library = inject(LibraryContextService);
  private readonly ipc = inject(DesktopIpcService);
  private readonly language = inject(LanguageService);
  private readonly images = this.library.images;
  private readonly voices = this.library.voices;
  private readonly prompts = this.library.prompts;
  private readonly projectImages = signal<ProjectImageSet | null>(null);

  private readonly imageOptions = computed(this.buildImageOptions.bind(this));
  private readonly voiceOptions = computed(this.buildVoiceOptions.bind(this));
  private readonly promptOptions = computed(this.buildPromptOptions.bind(this));
  private readonly projectOptions = computed(this.buildProjectOptions.bind(this));
  private readonly projectLoaded = computed(this.buildProjectLoaded.bind(this));

  async ensureLoaded(projectId: number): Promise<void> {
    await Promise.all([
      this.images.ensureLoaded(),
      this.voices.ensureLoaded(),
      this.prompts.ensureLoaded(),
      this.loadProjectImages(projectId),
    ]);
  }

  async loadProjectImages(projectId: number): Promise<void> {
    const [storyboard, lookbook] = await Promise.all([
      this.fetchOrNull<ProjectStoryboardWire>('storyboard_get', projectId),
      this.fetchOrNull<ProjectLookbookWire>('lookbook_get', projectId),
    ]);
    this.projectImages.set({ projectId, storyboard, lookbook });
  }

  options(source: CanvasResourceSource): CanvasResourceOption[] {
    return this.optionsOf(source)();
  }

  loaded(source: CanvasResourceSource): boolean {
    return this.serviceOf(source).loaded();
  }

  find(value: CanvasValue | undefined): CanvasResourceOption | undefined {
    if (projectImagePath(value)) {
      return this.projectOptions().find((option) => option.ref === value);
    }
    const ref = parseResourceRef(value);
    return ref ? this.options(ref.source).find((option) => option.id === ref.id) : undefined;
  }

  resolves(value: CanvasValue | undefined): boolean {
    return this.find(value) !== undefined;
  }

  previewOf(node: CanvasNode): CanvasResult | null {
    const value = RESOURCE_NODES.has(node.type) ? node.values['asset'] : undefined;
    const option = this.find(value);
    const image = option ? this.thumb(option.ref) : null;
    return option ? { image: image ?? undefined, meta: `${option.label} · ${option.hint}` } : null;
  }

  promptText(id: number): string | null {
    return this.prompts.items().find((prompt) => prompt.id === id)?.text ?? null;
  }

  thumb(value: CanvasValue | undefined): string | null {
    const path = projectImagePath(value);
    if (path) {
      return this.ipc.mediaUrl(CANVAS_MEDIA_SCHEME, path);
    }
    const ref = parseResourceRef(value);
    return ref?.source === 'image' ? this.library.imageThumbs.get(ref.id) : null;
  }

  private async fetchOrNull<T>(command: string, projectId: number): Promise<T | null> {
    try {
      return await this.ipc.invoke<T | null>(command, { projectId });
    } catch {
      return null;
    }
  }

  private optionsOf(source: CanvasResourceSource): Signal<CanvasResourceOption[]> {
    switch (source) {
      case 'image':
        return this.imageOptions;
      case 'voice':
        return this.voiceOptions;
      case 'project':
        return this.projectOptions;
      default:
        return this.promptOptions;
    }
  }

  private serviceOf(source: CanvasResourceSource): { loaded: Signal<boolean> } {
    switch (source) {
      case 'image':
        return this.images;
      case 'voice':
        return this.voices;
      case 'project':
        return { loaded: this.projectLoaded };
      default:
        return this.prompts;
    }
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

  private buildProjectOptions(): ProjectImageOption[] {
    const set = this.projectImages();
    if (!set) {
      return [];
    }
    const labels = this.projectLabels();
    return [
      ...lookbookImageOptions(set.lookbook, labels),
      ...storyboardImageOptions(set.storyboard, labels),
    ];
  }

  private buildProjectLoaded(): boolean {
    return this.projectImages() !== null;
  }

  private projectLabels(): ProjectImageLabels {
    this.language.language();
    const kinds: Record<string, string> = {};
    for (const kind of LOOKBOOK_KINDS) {
      kinds[kind] = this.language.translate(`canvas.project.kind.${kind}` as LanguageKey);
    }
    return {
      storyboard: this.language.translate('canvas.project.storyboard'),
      frame: this.language.translate('canvas.project.frame'),
      kinds,
    };
  }
}
