import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

export const LIBRARY_IMAGE = {
  fileName: 'forest.png',
  height: 3,
  width: 4,
} as const;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BIT_DEPTH = 8;
const COLOR_TYPE_RGBA = 6;
const FILTER_NONE = 0;
const HEADER_SIZE = 13;
const OPAQUE_GREEN = [34, 139, 34, 255];

export function libraryImagePath(root: string): string {
  return join(root, 'images', LIBRARY_IMAGE.fileName);
}

export async function writeLibraryImage(file: string): Promise<string> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, pngOf(LIBRARY_IMAGE.width, LIBRARY_IMAGE.height));
  return file;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, checksum]);
}

function header(width: number, height: number): Buffer {
  const data = Buffer.alloc(HEADER_SIZE);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data.writeUInt8(BIT_DEPTH, 8);
  data.writeUInt8(COLOR_TYPE_RGBA, 9);
  return data;
}

function pixels(width: number, height: number): Buffer {
  const row = Buffer.concat([
    Buffer.from([FILTER_NONE]),
    Buffer.from(Array.from({ length: width }, () => OPAQUE_GREEN).flat()),
  ]);
  return Buffer.concat(Array.from({ length: height }, () => row));
}

function pngOf(width: number, height: number): Buffer {
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header(width, height)),
    chunk('IDAT', deflateSync(pixels(width, height))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
