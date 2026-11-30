import { arrayAt, numberAt, stringAt } from '../rpc/wrb.js';

export interface GeneratedMedia {
  mediaId: string;
  projectId: string;
  workflowId: string;
  remoteUrl: string;
  width: number;
  height: number;
  mime: string;
  prompt: string;
}

const MEDIA_PATH = [0, 0];

export function parseGeneratedMedia(payload: unknown): GeneratedMedia {
  const media = arrayAt(payload, MEDIA_PATH, 'bOKtO media');
  return {
    mediaId: stringAt(media, [0], 'bOKtO media id'),
    projectId: stringAt(media, [1], 'bOKtO project id'),
    workflowId: stringAt(media, [2], 'bOKtO workflow id'),
    remoteUrl: stringAt(media, [5, 5], 'bOKtO image url'),
    width: numberAt(media, [6, 2, 0], 'bOKtO width'),
    height: numberAt(media, [6, 2, 1], 'bOKtO height'),
    mime: stringAt(media, [6, 0, 18], 'bOKtO mime'),
    prompt: stringAt(media, [6, 0, 7], 'bOKtO prompt'),
  };
}

export function parseUploadedMediaId(payload: unknown): string {
  return stringAt(payload, [0, 0], 'maseQ media id');
}
