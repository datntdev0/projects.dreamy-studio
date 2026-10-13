import { stdin, stdout } from 'node:process';

import { ANALYSIS_STORY, type StoryFact } from './story.ts';

interface SourceJson {
  paragraphs: string[];
  title?: string;
}

const MOCK_ACCOUNT = { email: 'mock.agent@example.com', loggedIn: true };
const MOCK_VERSION = '2.1.332 (Claude Code)';
const MOCK_TITLE = 'Mock title';
const CANDIDATES_MARK = 'list the named entities they mention';
const ENTITY_LINE = /^- (E\d+) \| \w+ \| (.+?)(?: \| (?:aliases|titles): .*)?$/gm;
const FACTS_MARK = 'extract the facts it states';
const SOURCE_END = 'Reply with only one JSON object';
const SOURCE_START = 'The source is this JSON:';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) {
    chunks.push(Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sourceOf(prompt: string): SourceJson {
  const start = prompt.indexOf(SOURCE_START) + SOURCE_START.length;
  const end = prompt.indexOf(SOURCE_END, start);
  return JSON.parse(prompt.slice(start, end).trim()) as SourceJson;
}

function translationOf(source: SourceJson): Record<string, unknown> {
  const paragraphs = source.paragraphs.map((text) => `Mock: ${text}`);
  return source.title === undefined ? { paragraphs } : { paragraphs, title: MOCK_TITLE };
}

function candidatesOf(): Record<string, unknown> {
  const entities = ANALYSIS_STORY.names.map((name) => ({
    aliases: [],
    name,
    titles: [],
    type: ANALYSIS_STORY.kind,
  }));
  return { entities, facts: [] };
}

function idsOf(prompt: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const [, id, name] of prompt.matchAll(ENTITY_LINE)) {
    ids.set(name, id);
  }
  return ids;
}

function factOf(fact: StoryFact, ids: Map<string, string>): Record<string, unknown> {
  const reply: Record<string, unknown> = {
    ev: [{ p: fact.paragraph, q: fact.quote }],
    pred: fact.pred,
    subject: ids.get(fact.subject),
  };
  if (fact.object !== undefined) {
    reply['object'] = ids.get(fact.object);
  }
  return reply;
}

function factsOf(prompt: string): Record<string, unknown> {
  const ids = idsOf(prompt);
  return { facts: ANALYSIS_STORY.facts.map((fact) => factOf(fact, ids)) };
}

function replyTo(prompt: string): Record<string, unknown> {
  if (prompt.includes(CANDIDATES_MARK)) {
    return candidatesOf();
  }
  if (prompt.includes(FACTS_MARK)) {
    return factsOf(prompt);
  }
  return translationOf(sourceOf(prompt));
}

async function main(args: string[]): Promise<void> {
  if (args.includes('--version')) {
    stdout.write(`${MOCK_VERSION}\n`);
    return;
  }
  if (args[0] === 'auth' && args[1] === 'status') {
    stdout.write(JSON.stringify(MOCK_ACCOUNT));
    return;
  }
  const prompt = await readStdin();
  stdout.write(JSON.stringify(replyTo(prompt)));
}

await main(process.argv.slice(2));
