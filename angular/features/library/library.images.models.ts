import { AssetCheck, AssetCheckStatus, AssetPatch } from '@services/models/library.models';
import { AssetRights, AssetUploadInput } from '@services/models/library.models';

import { ASSET_RATIOS, ASSET_RIGHTS } from './library.models';

export type ImageRights = AssetRights;
export type ImageViewMode = 'grid' | 'list';
export type ImageCheckStatus = AssetCheckStatus;
export type ImageCheck = AssetCheck;
export type ImagePatch = AssetPatch;
export type ImageUploadInput = AssetUploadInput;

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'] as const;
export const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
export const IMAGE_RIGHTS: ImageRights[] = ASSET_RIGHTS;
export const IMAGE_RATIOS = ASSET_RATIOS;
