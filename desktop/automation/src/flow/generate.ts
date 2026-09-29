import { access } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

import type { BrowserHost } from '../browser.js';
import type { CancelToken } from '../cancel.js';
import { invalidRequest } from '../errors.js';
import { optionalString, requireOneOf, requireString, stringList } from '../protocol/args.js';
import { attachImage, generate, startNewSession } from './chat.js';
import { downloadImage } from './download.js';
import { type Aspect, ASPECTS, MODEL_KEYS, type ModelKey } from './models.js';
import { ensureProject } from './project.js';
import { applyImageDefaults } from './settings.js';

export type GenerateStage =
  'project' | 'settings' | 'session' | 'upload' | 'generating' | 'downloading';

export interface GenerateImageArgs {
  projectName: string;
  flowProjectId: string | null;
  model: ModelKey;
  aspect: Aspect;
  prompt: string;
  images: string[];
  out: string;
}

export interface GenerateImageResult {
  flowProjectId: string;
  mediaId: string;
  workflowId: string;
  remoteUrl: string;
  width: number;
  height: number;
  mime: string;
  prompt: string;
  reusedImages: number;
}

export interface GenerateContext {
  token: CancelToken;
  progress: (stage: GenerateStage) => void;
}

export async function readGenerateImageArgs(
  args: Record<string, unknown>,
): Promise<GenerateImageArgs> {
  const request: GenerateImageArgs = {
    projectName: requireString(args, 'projectName'),
    flowProjectId: optionalString(args, 'flowProjectId'),
    model: requireOneOf(args, 'model', MODEL_KEYS),
    aspect: requireOneOf(args, 'aspect', ASPECTS),
    prompt: requireString(args, 'prompt'),
    images: stringList(args, 'images'),
    out: requireString(args, 'out'),
  };
  for (const path of [...request.images, request.out]) {
    assertAbsolute(path);
  }
  for (const image of request.images) {
    await access(image).catch(throwMissingImage.bind(null, image));
  }
  return request;
}

export async function generateImage(
  host: BrowserHost,
  request: GenerateImageArgs,
  { token, progress }: GenerateContext,
): Promise<GenerateImageResult> {
  const page = await token.guard(host.page());
  progress('project');
  const flowProjectId = await ensureProject(
    page,
    request.projectName,
    request.flowProjectId,
    token,
  );
  progress('settings');
  await token.guard(applyImageDefaults(page, request.model, request.aspect));
  progress('session');
  await token.guard(startNewSession(page));
  progress('upload');
  let reusedImages = 0;
  for (const image of request.images) {
    if ((await attachImage(page, image, token)) === 'library') {
      reusedImages += 1;
    }
  }
  progress('generating');
  const media = await generate(page, request.prompt, request.aspect, flowProjectId, token);
  progress('downloading');
  await token.guard(downloadImage(page, media.remoteUrl, request.out));
  return {
    flowProjectId,
    mediaId: media.mediaId,
    workflowId: media.workflowId,
    remoteUrl: media.remoteUrl,
    width: media.width,
    height: media.height,
    mime: media.mime,
    prompt: media.prompt,
    reusedImages,
  };
}

function assertAbsolute(path: string): void {
  if (!isAbsolute(path)) {
    throw invalidRequest(`Path must be absolute: ${path}`);
  }
}

function throwMissingImage(image: string): never {
  throw invalidRequest(`Image not found: ${image}`);
}
