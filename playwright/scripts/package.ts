import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';

interface TranslatedChapter {
  chapterContent: string;
  chapterTitle: string;
}

interface ZipEntry {
  data: Buffer;
  name: string;
}

export const NOVEL_PACKAGE = {
  displayName: 'This is the name of novel',
  english: {
    chapterContent: 'this is chapter 1 content',
    chapterTitle: 'This is chapter 1',
  },
  original: {
    chapterContent: '这是第一章的内容',
    chapterTitle: '这是第一章',
    novelTitle: '这是小说的名字',
  },
  vietnamese: {
    chapterContent: 'đây là nội dung chương 1',
    chapterTitle: 'Đây là chương 1',
  },
} as const;

const CHAPTER_FILE = 'chapters/001.xhtml';
const PACKAGE_FILE = 'content.opf';
const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_ARCHIVE = 0x06054b50;
const ZIP_VERSION = 20;
const UTF8_FLAG = 0x0800;
const STORED_METHOD = 0;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_OF_ARCHIVE_SIZE = 22;

export async function writeNovelPackage(
  file: string,
  paragraphs: readonly string[] = [NOVEL_PACKAGE.original.chapterContent],
): Promise<string> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, zipOf(novelEntries(paragraphs)));
  return file;
}

export function novelPackagePath(root: string): string {
  return join(root, 'packages', 'novel.epub');
}

function chapterDocument(title: string, paragraphs: readonly string[]): string {
  const body = paragraphs.map((text) => `<p>${escapeXml(text)}</p>`).join('');
  return `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>${escapeXml(title)}</h1>${body}</body></html>`;
}

function centralRecord(entry: ZipEntry, offset: number): Buffer {
  const name = Buffer.from(entry.name);
  const record = Buffer.alloc(CENTRAL_HEADER_SIZE);
  record.writeUInt32LE(CENTRAL_HEADER, 0);
  record.writeUInt16LE(ZIP_VERSION, 4);
  record.writeUInt16LE(ZIP_VERSION, 6);
  record.writeUInt16LE(UTF8_FLAG, 8);
  record.writeUInt16LE(STORED_METHOD, 10);
  record.writeUInt32LE(crc32(entry.data), 16);
  record.writeUInt32LE(entry.data.length, 20);
  record.writeUInt32LE(entry.data.length, 24);
  record.writeUInt16LE(name.length, 28);
  record.writeUInt32LE(offset, 42);
  return Buffer.concat([record, name]);
}

function endRecord(count: number, size: number, offset: number): Buffer {
  const record = Buffer.alloc(END_OF_ARCHIVE_SIZE);
  record.writeUInt32LE(END_OF_ARCHIVE, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

function containerDocument(): string {
  return [
    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
    `<rootfiles><rootfile full-path="${PACKAGE_FILE}" media-type="application/oebps-package+xml"/></rootfiles>`,
    '</container>',
  ].join('');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function localRecord(entry: ZipEntry): Buffer {
  const name = Buffer.from(entry.name);
  const record = Buffer.alloc(LOCAL_HEADER_SIZE);
  record.writeUInt32LE(LOCAL_HEADER, 0);
  record.writeUInt16LE(ZIP_VERSION, 4);
  record.writeUInt16LE(UTF8_FLAG, 6);
  record.writeUInt16LE(STORED_METHOD, 8);
  record.writeUInt32LE(crc32(entry.data), 14);
  record.writeUInt32LE(entry.data.length, 18);
  record.writeUInt32LE(entry.data.length, 22);
  record.writeUInt16LE(name.length, 26);
  return Buffer.concat([record, name, entry.data]);
}

function novelEntries(paragraphs: readonly string[]): ZipEntry[] {
  const { original } = NOVEL_PACKAGE;
  return [
    { data: Buffer.from('application/epub+zip'), name: 'mimetype' },
    { data: Buffer.from(containerDocument()), name: 'META-INF/container.xml' },
    { data: Buffer.from(packageDocument()), name: PACKAGE_FILE },
    { data: Buffer.from(chapterDocument(original.chapterTitle, paragraphs)), name: CHAPTER_FILE },
    translationEntry('en', NOVEL_PACKAGE.english, paragraphs),
    translationEntry('vi', NOVEL_PACKAGE.vietnamese, paragraphs),
  ];
}

function packageDocument(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" prefix="dreamy: urn:dreamy-studio:epub:">',
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `<dc:title>${escapeXml(NOVEL_PACKAGE.original.novelTitle)}</dc:title>`,
    '<dc:language>zh</dc:language>',
    `<meta property="dreamy:name">${escapeXml(NOVEL_PACKAGE.displayName)}</meta>`,
    '</metadata>',
    `<manifest><item id="c1" href="${CHAPTER_FILE}" media-type="application/xhtml+xml"/></manifest>`,
    '<spine><itemref idref="c1"/></spine>',
    '</package>',
  ].join('');
}

function translationEntry(
  dir: string,
  chapter: TranslatedChapter,
  originals: readonly string[],
): ZipEntry {
  const translation = {
    paragraphs: originals.map((original) => ({
      note: '',
      originalHashcheck: hashOf(original),
      text: chapter.chapterContent,
    })),
    title: chapter.chapterTitle,
  };
  return { data: Buffer.from(JSON.stringify(translation)), name: `translation/${dir}/001.json` };
}

function zipOf(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const local = localRecord(entry);
    centrals.push(centralRecord(entry, offset));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  return Buffer.concat([...locals, directory, endRecord(entries.length, directory.length, offset)]);
}
