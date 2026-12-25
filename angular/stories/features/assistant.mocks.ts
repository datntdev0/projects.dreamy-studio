import { WORKSPACE_SCOPE } from '@features/assistant/assistant.rules';
import { novelScope } from '@services/models/assistant.models';
import { projectScope } from '@services/models/assistant.models';
import { AssistantEvent } from '@services/models/assistant.models';
import { AssistantMessage, AssistantScope } from '@services/models/assistant.models';
import { AssistantAction } from '@services/models/assistant.models';
import { AssistantSession, AssistantSessionSummary } from '@services/models/assistant.models';
import { NovelSummary } from '@services/models/novel.models';
import type { Decorator } from '@storybook/angular-vite';

import { knowledgeScreenHandlers } from '../screens/novel-knowledge.mocks';
import { NOVEL_ID } from '../screens/novel-translation.mocks';
import { IpcHandlers, withScreen } from '../screens/screen.mocks';
import { CHAPTER_ACTION, EPISODE_ACTION } from './assistant-card.mocks';
import { DICTIONARY_ACTION } from './assistant-card-dictionary.mocks';
import { CHARACTER_LOOKBOOK_ACTION } from './assistant-card-lookbook.mocks';
import { LOCATION_LOOKBOOK_ACTION } from './assistant-card-lookbook.mocks';

export const SECOND_NOVEL_ID = 2;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const REPLY_DELAY_MS = 900;
const ACCEPT_DELAY_MS = 300;

export interface AssistantScenario {
  sessions?: boolean;
  failSend?: boolean;
  replyDelayMs?: number;
  novels?: number;
}

interface MockState {
  scenario: AssistantScenario;
  sessions: AssistantSession[];
  nextSession: number;
  nextMessage: number;
}

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  activities?: string[];
  citations?: AssistantMessage['citations'];
  actionId?: string;
  actions?: AssistantAction[];
}

interface MockChannel {
  emit: (event: AssistantEvent) => void;
}

function visibleCount(messages: AssistantMessage[]): number {
  return messages.filter((item) => item.actionId === null).length;
}

function ago(ms: number): string {
  return new Date(Date.now() - ms).toISOString();
}

function message(id: string, turn: Turn, createdAt: string): AssistantMessage {
  return {
    id,
    role: turn.role,
    text: turn.text,
    createdAt,
    activities: turn.activities ?? [],
    citations: turn.citations ?? [],
    actionId: turn.actionId ?? null,
    actions: structuredClone(turn.actions ?? []),
  };
}

function session(
  id: string,
  title: string,
  scope: AssistantScope,
  updatedMs: number,
  turns: Turn[],
): AssistantSession {
  const updatedAt = ago(updatedMs);
  const step = 2 * 60 * 1000;
  const messages = turns.map((turn, index) =>
    message(`${id}-m${index + 1}`, turn, ago(updatedMs + (turns.length - 1 - index) * step)),
  );
  const last = turns[turns.length - 1];
  return {
    id,
    title,
    scope,
    createdAt: messages[0]?.createdAt ?? updatedAt,
    updatedAt,
    messageCount: visibleCount(messages),
    preview: last ? last.text.split('\n')[0] : '',
    messages,
  };
}

const NAMES_TURNS: Turn[] = [
  {
    role: 'user',
    text: 'Rà soát giúp tôi cách dịch tên riêng trong 2 chương đã dịch đã nhất quán chưa?',
  },
  {
    role: 'assistant',
    text: 'Mình đã đối chiếu 14 tên riêng trong KB với bản dịch chương 1–2. Có 2 tên chưa nhất quán:\n\n- “Harrowmere”: 9 lần giữ nguyên, 2 lần dịch thành “Cảng Sương”.\n- “守灯人”: 6 lần “người giữ đèn”, 1 lần “người canh đèn”.\n\nĐề xuất thêm vào từ điển: Harrowmere → Harrowmere (place), 守灯人 → người giữ đèn (title). Bạn có muốn mình thêm và sửa lại 3 đoạn bị lệch không?',
    activities: [
      'kb_search(type=persona|location) → 14 entity',
      'name_renderings(14 tên) → 2 chương',
      'dictionary_list → 8 mục',
    ],
    citations: [
      { novelId: NOVEL_ID, chapter: 1, p: 4, quote: 'Sương mù trên Cảng Sương dày đến mức…' },
      { novelId: NOVEL_ID, chapter: 2, p: 11, quote: 'Người canh đèn không trả lời.' },
    ],
  },
  { role: 'user', text: 'Thêm vào từ điển giúp tôi.' },
  {
    role: 'assistant',
    text: 'Mình chỉ có quyền đọc nên không thể sửa từ điển hay bản dịch. Bạn có thể thêm 2 mục trên trong tab Từ điển, sau đó dịch lại 3 đoạn bị lệch: ch1 ¶4, ch1 ¶9 và ch2 ¶11.',
  },
];

const RELATION_TURNS: Turn[] = [
  { role: 'user', text: 'Mối quan hệ giữa Wren và Maro Quill là gì?' },
  {
    role: 'assistant',
    text: 'Theo knowledgebase (đến chương 3), Wren là người giữ đèn cuối cùng của Harrowmere, còn Maro Quill là thư lại được Hội đồng phái đến để kiểm kê.\n\nHọ chưa có quan hệ đồng minh được văn bản xác nhận. Ban đầu Maro đến với tư cách người đánh giá, nhưng ở chương 3 Wren đưa Maro lên Tháp Đèn. Đây là dấu hiệu tin tưởng (suy luận, chưa có fact ally_of).',
    activities: [
      'kb_entity(Wren · người giữ đèn)',
      'kb_facts(subject=Wren, object=Maro)',
      'read_paragraphs(ch3 ¶2–¶8)',
    ],
    citations: [
      { novelId: NOVEL_ID, chapter: 2, p: 3, quote: 'Tôi được cử đến để đếm những gì còn lại.' },
      {
        novelId: NOVEL_ID,
        chapter: 3,
        p: 6,
        quote: 'Wren dẫn anh lên bậc thang xoắn của Tháp Đèn.',
      },
    ],
  },
];

const REALM_TURNS: Turn[] = [
  { role: 'user', text: 'Tách giúp tôi các term về chuông và thủy triều thành nhóm riêng.' },
  {
    role: 'assistant',
    text: 'Mình tìm thấy 5 term liên quan. Trước khi đề xuất gộp, bạn muốn giữ “Chuông triều” là term riêng hay gộp vào “Chiếc chuông không được rung”?',
    activities: ['kb_search(type=term) → 5 term'],
  },
];

const SCRIPT_TURNS: Turn[] = [
  { role: 'user', text: 'Script chương 1 có bao nhiêu lời thoại và ai nói nhiều nhất?' },
  {
    role: 'assistant',
    text: 'Script chương 1 có 24 block, trong đó 9 block lời thoại. Wren nói nhiều nhất với 5 lời thoại, Maro Quill có 3 và một người lạ chưa có trong dàn nhân vật có 1.',
    activities: ['read_script → 1 unit', 'script_speakers(unit 1) → 3 người nói'],
  },
];

const REWRITE_TURNS: Turn[] = [
  { role: 'user', text: 'Viết lại cảnh bến cảng tập 3 và thêm câu đáp của Bà Hạ ở chương 2.' },
  {
    role: 'assistant',
    text: 'Mình đã soạn 2 đề xuất chỉnh sửa kịch bản. Bạn xem diff bên dưới và chấp nhận hoặc từ chối từng đề xuất; khi chấp nhận, mình sẽ ghi nguyên unit vào kịch bản.',
    activities: [
      'read_project_scripting(U03, C2)',
      'diff_project_scripting(U03) → ok',
      'diff_project_scripting(C2) → ok',
    ],
    actions: [EPISODE_ACTION, CHAPTER_ACTION],
  },
];

const DICTIONARY_TURNS: Turn[] = [
  {
    role: 'user',
    text: 'Tìm tên riêng và thuật ngữ còn thiếu trong từ điển rồi đề xuất cách dịch.',
  },
  {
    role: 'assistant',
    text: 'Mình đã quét toàn bộ truyện và đề xuất 5 mục mới: 2 tên người, 1 chức danh, 1 địa danh và 1 tổ chức. Địa danh theo trật tự tiếng Việt như "thành Yên Sơn".',
    activities: [
      'read_novel_dictionary(novel 1, VI) → 2/2 mục',
      'scan_novel_terms(novel 1, VI) → 200/500 ứng viên',
      'diff_novel_dictionary(novel 1, VI) → +5 -1 ~1',
    ],
    actions: [DICTIONARY_ACTION],
  },
];

const LOOKBOOK_TURNS: Turn[] = [
  { role: 'user', text: 'Cập nhật mô tả lookbook của Lâm Triều và bến cảng theo chương 4.' },
  {
    role: 'assistant',
    text: 'Mình đã soạn 2 đề xuất sửa mô tả lookbook. Bạn xem diff bên dưới và chấp nhận hoặc từ chối từng đề xuất; khi chấp nhận, mô tả mới sẽ được ghi vào lookbook.',
    activities: [
      'read_project_lookbook(L1, L7)',
      'diff_project_lookbook(L1) → ~3',
      'diff_project_lookbook(L7) → ~1',
    ],
    actions: [CHARACTER_LOOKBOOK_ACTION, LOCATION_LOOKBOOK_ACTION],
  },
];

const REJECT_REPLY: Turn = {
  role: 'assistant',
  text: 'Mình đã ghi nhận lý do từ chối và giữ nguyên kịch bản hiện tại. Bạn mô tả thêm nếu muốn mình đề xuất lại theo hướng khác.',
  activities: ['read_project_scripting'],
};

const WORKSPACE_TURNS: Turn[] = [
  { role: 'user', text: 'Novel nào còn nhiều chương chưa dịch?' },
  {
    role: 'assistant',
    text: 'Workspace có 2 novel:\n\n- Người giữ đèn Harrowmere: 2/12 chương đã dịch.\n- Thành phố Muối: chưa dịch chương nào.\n\nBạn nên ưu tiên dịch thử 1 chương của Thành phố Muối để xem chi phí ước tính.',
    activities: ['novel_outline × 2'],
  },
];

function baseSessions(): AssistantSession[] {
  return [
    session(
      's-rewrite',
      'Viết lại cảnh bến cảng tập 3',
      projectScope(EPISODE_ACTION.projectId),
      2 * DAY_MS,
      REWRITE_TURNS,
    ),
    session(
      's-lookbook',
      'Cập nhật mô tả lookbook',
      projectScope(CHARACTER_LOOKBOOK_ACTION.projectId),
      3 * HOUR_MS,
      LOOKBOOK_TURNS,
    ),
    session('s-script', 'Lời thoại script chương 1', projectScope(1), 12 * 60 * 1000, SCRIPT_TURNS),
    session(
      's-names',
      'Rà soát tên riêng chương 1–2',
      novelScope(NOVEL_ID),
      25 * 60 * 1000,
      NAMES_TURNS,
    ),
    session(
      's-relations',
      'Quan hệ giữa Wren và Maro',
      novelScope(NOVEL_ID),
      3 * HOUR_MS,
      RELATION_TURNS,
    ),
    session(
      's-workspace',
      'Tiến độ dịch toàn workspace',
      WORKSPACE_SCOPE,
      DAY_MS + 2 * HOUR_MS,
      WORKSPACE_TURNS,
    ),
    session(
      's-terms',
      'Tách nhóm term chuông và thủy triều',
      novelScope(NOVEL_ID),
      4 * DAY_MS,
      REALM_TURNS,
    ),
    session(
      's-dictionary',
      'Từ điển tiếng Việt',
      novelScope(NOVEL_ID),
      2 * DAY_MS,
      DICTIONARY_TURNS,
    ),
    session('s-salt', 'Bối cảnh Thành phố Muối', novelScope(SECOND_NOVEL_ID), 16 * DAY_MS, [
      { role: 'user', text: 'Tóm tắt bối cảnh của Thành phố Muối.' },
      {
        role: 'assistant',
        text: 'Novel này chưa được phân tích nên mình chỉ có thể đọc trực tiếp nội dung chương. Bạn có muốn mình tóm tắt 3 chương đầu không?',
      },
    ]),
  ];
}

function summaryOf(value: AssistantSession): AssistantSessionSummary {
  const { messages: _messages, ...summary } = value;
  return summary;
}

function clone(value: AssistantSession): AssistantSession {
  return structuredClone(value);
}

function find(state: MockState, id: string): AssistantSession {
  const found = state.sessions.find((item) => item.id === id);
  if (!found) {
    throw { code: 'not_found', detail: `session ${id}` };
  }
  return found;
}

function titleOf(text: string): string {
  const line = text.trim().split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 47)}…` : line;
}

function replyFor(text: string, scope: AssistantScope): Turn {
  const lower = text.toLowerCase();
  if (lower.includes('quan hệ')) {
    return RELATION_TURNS[1];
  }
  if (lower.includes('tên riêng')) {
    return NAMES_TURNS[1];
  }
  if (scope.kind === 'workspace') {
    return WORKSPACE_TURNS[1];
  }
  return {
    role: 'assistant',
    text: 'Mình đã đọc các chương liên quan trong phạm vi novel này.\n\nĐây là câu trả lời mẫu trong Storybook. Khi nối backend, nội dung sẽ được sinh bởi provider đã cấu hình trong Settings > Agents > Assistant.',
    activities: ['novel_outline', 'search_text("' + titleOf(text).slice(0, 24) + '")'],
    citations: [{ novelId: NOVEL_ID, chapter: 1, p: 2, quote: 'Ngọn đèn cuối cùng vẫn còn cháy.' }],
  };
}

function create(state: MockState, args: Record<string, unknown>): AssistantSession {
  const scope = args['scope'] as AssistantScope;
  const now = new Date().toISOString();
  const created: AssistantSession = {
    id: `s-new-${state.nextSession++}`,
    title: '',
    scope: { ...scope },
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    preview: '',
    messages: [],
  };
  state.sessions.unshift(created);
  return clone(created);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function playActivities(
  args: Record<string, unknown>,
  activities: string[],
  total: number,
): Promise<void> {
  const channel = args['onEvent'] as MockChannel | undefined;
  const gap = total / (activities.length + 1);
  for (const label of activities) {
    await delay(gap);
    channel?.emit({ kind: 'activity', label });
  }
  await delay(gap);
}

async function send(state: MockState, args: Record<string, unknown>): Promise<AssistantSession> {
  const total = state.scenario.replyDelayMs ?? REPLY_DELAY_MS;
  await failIfRequested(state, total);
  const target = find(state, String(args['sessionId']));
  const text = String(args['text']);
  const reply = replyFor(text, target.scope);
  await playActivities(args, reply.activities ?? [], total);
  const now = new Date().toISOString();
  target.messages.push(message(`m-${state.nextMessage++}`, { role: 'user', text }, now));
  target.messages.push(message(`m-${state.nextMessage++}`, reply, now));
  target.title = target.title || titleOf(text);
  target.updatedAt = now;
  target.messageCount = visibleCount(target.messages);
  target.preview = reply.text.split('\n')[0];
  return clone(target);
}

function findAction(target: AssistantSession, id: string): AssistantAction {
  for (const item of target.messages) {
    const found = item.actions.find((action) => action.id === id);
    if (found) {
      return found;
    }
  }
  throw { code: 'not_found', detail: `action ${id}` };
}

function answerTarget(action: AssistantAction): string {
  if (action.kind === 'dictionary') {
    return `dictionary="${action.targetId}"`;
  }
  return action.kind === 'lookbook' ? `entry="${action.entryId}"` : `unit="${action.unitId}"`;
}

function answerText(action: AssistantAction, note: string): string {
  return `<action-answer ${answerTarget(action)} decision="reject">\n${note}\n</action-answer>`;
}

async function failIfRequested(state: MockState, total: number): Promise<void> {
  if (state.scenario.failSend) {
    await delay(total);
    throw { code: 'task', detail: 'Claude Code CLI exited with exit code: 1: not logged in.' };
  }
}

function pendingAction(target: AssistantSession, args: Record<string, unknown>): AssistantAction {
  const action = findAction(target, String(args['actionId']));
  if (action.status !== 'pending') {
    throw { code: 'invalid', detail: `action ${action.id} already answered` };
  }
  return action;
}

async function accept(state: MockState, args: Record<string, unknown>): Promise<AssistantSession> {
  await failIfRequested(state, ACCEPT_DELAY_MS);
  const target = find(state, String(args['sessionId']));
  pendingAction(target, args).status = 'accepted';
  await delay(ACCEPT_DELAY_MS);
  target.updatedAt = new Date().toISOString();
  return clone(target);
}

async function reject(state: MockState, args: Record<string, unknown>): Promise<AssistantSession> {
  const note = String(args['note'] ?? '').trim();
  const total = note === '' ? ACCEPT_DELAY_MS : (state.scenario.replyDelayMs ?? REPLY_DELAY_MS);
  await failIfRequested(state, total);
  const target = find(state, String(args['sessionId']));
  const action = pendingAction(target, args);
  action.status = 'rejected';
  action.note = note === '' ? null : note;
  const now = new Date().toISOString();
  target.updatedAt = now;
  if (note === '') {
    await delay(total);
    return clone(target);
  }
  await playActivities(args, REJECT_REPLY.activities ?? [], total);
  const hidden: Turn = { role: 'user', text: answerText(action, note), actionId: action.id };
  target.messages.push(message(`m-${state.nextMessage++}`, hidden, now));
  target.messages.push(message(`m-${state.nextMessage++}`, REJECT_REPLY, now));
  target.messageCount = visibleCount(target.messages);
  target.preview = REJECT_REPLY.text.split('\n')[0];
  return clone(target);
}

function secondNovel(base: NovelSummary): NovelSummary {
  return {
    ...base,
    id: SECOND_NOVEL_ID,
    title: '盐之城',
    name: 'Thành phố Muối',
    author: 'Corin Vale',
    description: 'Một thành phố xây trên mỏ muối cổ.',
    updatedAt: ago(30 * DAY_MS),
    chapterCount: 24,
    wordCount: 61000,
    translated: { VI: 0, EN: 0 },
    analyzed: { src: 0, VI: 0, EN: 0 },
    tags: ['奇幻'],
  };
}

const EXTRA_NOVELS: { title: string; name: string; author: string }[] = [
  { title: '剑起天南', name: 'Kiếm Khởi Thiên Nam', author: 'Lục Thanh Vân' },
  { title: '大梦主', name: 'Đại Mộng Chủ', author: 'Tiểu Phong' },
  { title: '星河彼岸', name: 'Bờ Bên Kia Tinh Hà', author: 'Mạc Ly' },
  { title: '长夜行', name: 'Đêm Dài Lữ Hành', author: 'Tạ Văn' },
  { title: '青山剑意', name: 'Kiếm Ý Thanh Sơn', author: 'Giang Hạc' },
  { title: '龙脉守护者', name: 'Người Giữ Long Mạch', author: 'Phương Dịch' },
  { title: '雾都侦探', name: 'Thám Tử Sương Đô', author: 'Hạ Lâm' },
  { title: '我在异界开酒馆', name: 'Mở Quán Rượu Ở Dị Giới', author: 'Tô Mặc' },
  { title: '寒江雪', name: 'Tuyết Trên Hàn Giang', author: 'Liễu Yên' },
  { title: '诸神黄昏', name: 'Hoàng Hôn Chư Thần', author: 'Bạch Khởi' },
  { title: '九州风云录', name: 'Phong Vân Cửu Châu', author: 'Đoàn Sinh' },
  { title: '机械纪元', name: 'Kỷ Nguyên Cơ Giới', author: 'Triệu Ngôn' },
  { title: '月下听潮', name: 'Nghe Thủy Triều Dưới Trăng', author: 'Thẩm Y' },
  { title: '', name: 'Ký sự Hải Đăng Phương Bắc', author: 'Corin Vale' },
  { title: '北境王座', name: 'Vương Tọa Bắc Cảnh', author: 'Hàn Lập' },
  { title: '山海异闻', name: 'Dị Văn Sơn Hải', author: 'Kỷ Nguyên' },
  { title: 'Clockwork Orchard', name: '', author: 'Ivy Marsh' },
  { title: '烬余之城', name: 'Thành Phố Tro Tàn', author: 'Úc Ly' },
  { title: '半夏听雨', name: 'Bán Hạ Nghe Mưa', author: 'Lăng Tố' },
  { title: '天机阁', name: 'Thiên Cơ Các', author: 'Ôn Dạ' },
  { title: '落日城的信使', name: 'Sứ Giả Thành Lạc Nhật', author: 'Cố Minh' },
  { title: '万象之书', name: 'Vạn Tượng Chi Thư', author: 'Phó Chu' },
  { title: 'Glass Tide', name: 'Thủy Triều Thủy Tinh', author: 'Noor Hale' },
  { title: '逆剑狂歌', name: 'Nghịch Kiếm Cuồng Ca', author: 'Tần Tiêu' },
];

function extraNovel(base: NovelSummary, index: number): NovelSummary {
  const entry = EXTRA_NOVELS[index % EXTRA_NOVELS.length];
  const round = Math.floor(index / EXTRA_NOVELS.length);
  const chapterCount = 8 + ((index * 37) % 1400);
  const translated = Math.min(chapterCount, (index * 11) % 90);
  const analyzed = Math.min(chapterCount, (index * 7) % 60);
  return {
    ...base,
    id: SECOND_NOVEL_ID + 1 + index,
    title: entry.title || entry.name,
    name: round === 0 ? entry.name : entry.name ? `${entry.name} ${round + 1}` : '',
    author: entry.author,
    description: '',
    chapterCount,
    wordCount: chapterCount * 2600,
    translated: { VI: translated, EN: 0 },
    analyzed: { src: analyzed, VI: 0, EN: 0 },
    tags: [],
    updatedAt: ago((index + 1) * 19 * HOUR_MS + index * 7 * 60 * 1000),
  };
}

function extraNovels(base: NovelSummary, count: number): NovelSummary[] {
  const rows: NovelSummary[] = [];
  for (let index = 0; index < count; index += 1) {
    rows.push(extraNovel(base, index));
  }
  return rows;
}

function assistantHandlers(scenario: AssistantScenario): IpcHandlers {
  const base = knowledgeScreenHandlers({});
  const state: MockState = {
    scenario,
    sessions: scenario.sessions === false ? [] : baseSessions(),
    nextSession: 1,
    nextMessage: 1,
  };
  const listNovels = base['novel_list'];
  return {
    ...base,
    novel_list: (args) => {
      const rows = listNovels(args) as NovelSummary[];
      const first = rows[0];
      if (!first) {
        return rows;
      }
      return [
        { ...first, name: 'Người giữ đèn Harrowmere', analyzed: { ...first.analyzed, src: 3 } },
        secondNovel(first),
        ...extraNovels(first, scenario.novels ?? 0),
      ];
    },
    assistant_session_list: () =>
      state.sessions.filter((item) => item.messageCount > 0).map(summaryOf),
    assistant_session_get: (args) => clone(find(state, String(args['id']))),
    assistant_session_create: (args) => create(state, args),
    assistant_message_send: (args) => send(state, args),
    assistant_action_accept: (args) => accept(state, args),
    assistant_action_reject: (args) => reject(state, args),
    assistant_session_delete: (args) => {
      state.sessions = state.sessions.filter((item) => item.id !== String(args['id']));
      return null;
    },
  };
}

export function withAssistant(scenario: AssistantScenario = {}): { decorators: Decorator[] } {
  return withScreen(assistantHandlers(scenario));
}
