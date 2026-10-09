import { AssistantAction, AssistantActionStatus } from '@services/models/assistant.models';
import { AssistantScriptingAction } from '@services/models/assistant.models';
import { BlockType, CastMember, ScriptBlock } from '@services/models/scripting.models';
import { narratorMember } from '@services/models/scripting.models';

import { scriptingDiff } from './assistant-card.diff';

const PROJECT_ID = 3;
const FILLER_BLOCKS = 8;
const HOUR_MS = 60 * 60 * 1000;

function ago(hours: number): string {
  return new Date(Date.now() - hours * HOUR_MS).toISOString();
}

const FILM_CAST: CastMember[] = [
  { id: 'E1', name: 'Lâm Triều', kind: 'kb', c: 0 },
  { id: 'E3', name: 'Bà Hạ', kind: 'kb', c: 1 },
  { id: 'E5', name: 'Người gác đèn', kind: 'kb', c: 2 },
  { id: 'X1', name: 'Lính canh', kind: 'extra', c: 3 },
];

const AUDIO_CAST: CastMember[] = [narratorMember(), ...FILM_CAST.slice(0, 2)];

function block(id: string, type: BlockType, text: string, extra: Partial<ScriptBlock> = {}) {
  return {
    id,
    type,
    text,
    who: '',
    paren: '',
    ms: 0,
    loc: '',
    time: '',
    shot: 'WIDE',
    ext: '',
    ref: null,
    beat: '',
    refs: [],
    chars: [],
    ...extra,
  } satisfies ScriptBlock;
}

const EPISODE_CURRENT: ScriptBlock[] = [
  block('B1', 'scene', '', { loc: 'BẾN CẢNG CŨ', time: 'ĐÊM' }),
  block('B2', 'action', 'Sương phủ kín mặt nước. Ngọn đèn cuối cùng trên cầu tàu chập chờn.'),
  block('B3', 'dialogue', 'Ai cho phép cậu thắp đèn vào giờ này?', { who: 'E5' }),
  block('B4', 'dialogue', 'Tôi chỉ muốn nhìn rõ con tàu.', { who: 'E1', paren: 'khẽ' }),
  block('B5', 'sfx', 'Tiếng chuông xa vọng lại, ba hồi ngắn.'),
  block('B6', 'action', 'Lâm Triều lùi lại một bước, tay vẫn cầm chiếc đèn bão.'),
  block('B7', 'dialogue', 'Con tàu đó không trở về nữa đâu.', { who: 'X1' }),
];

const EPISODE_INCOMING: ScriptBlock[] = [
  block('B1', 'scene', '', { loc: 'BẾN CẢNG CŨ', time: 'ĐÊM' }),
  block(
    'B2',
    'action',
    'Sương phủ kín mặt nước. Ngọn đèn cuối cùng trên cầu tàu chập chờn rồi tắt.',
  ),
  block('B3', 'dialogue', 'Ai cho phép cậu thắp đèn vào giờ này?', { who: 'E5' }),
  block('B4', 'dialogue', 'Tôi chỉ muốn nhìn rõ con tàu một lần nữa.', {
    who: 'E1',
    paren: 'run giọng',
  }),
  block('B8', 'shot', 'Lâm Triều nhìn ra khơi.', { shot: 'CLOSE' }),
  block('B6', 'action', 'Lâm Triều lùi lại một bước, tay vẫn cầm chiếc đèn bão.'),
  block('B7', 'dialogue', 'Con tàu đó không trở về nữa đâu.', { who: 'E3' }),
];

function filler(index: number): ScriptBlock {
  return block(`F${index}`, 'narration', `Đoạn dẫn số ${index} giữ nguyên, không có thay đổi nào.`);
}

const CHAPTER_FILLER = Array.from({ length: FILLER_BLOCKS }, (_, index) => filler(index + 1));

const CHAPTER_CURRENT: ScriptBlock[] = [
  block('H1', 'heading', 'Chương 2. Người thư ký từ bến cảng'),
  ...CHAPTER_FILLER.slice(0, 4),
  block('D1', 'dialogue', 'Bà có biết vì sao chuông không còn đổ?', { who: 'E1' }),
  ...CHAPTER_FILLER.slice(4),
  block('P1', 'pause', '', { ms: 1500 }),
];

const CHAPTER_INCOMING: ScriptBlock[] = [
  block('H1', 'heading', 'Chương 2. Người thư ký từ bến cảng'),
  ...CHAPTER_FILLER.slice(0, 4),
  block('D1', 'dialogue', 'Bà có biết vì sao chuông triều không còn đổ nữa?', { who: 'E1' }),
  block('D2', 'dialogue', 'Vì không còn ai đủ can đảm kéo dây.', { who: 'E3', paren: 'cười khẽ' }),
  ...CHAPTER_FILLER.slice(4),
  block('P1', 'pause', '', { ms: 2500 }),
];

export const EPISODE_ACTION: AssistantScriptingAction = {
  id: 'act-episode-3',
  kind: 'scripting',
  projectId: PROJECT_ID,
  unitId: 'U03',
  unit: 'episode',
  unitNo: 3,
  unitTitle: 'Chuông triều',
  summary:
    'Làm rõ cảm xúc của Lâm Triều ở cảnh bến cảng, thay tiếng chuông bằng một cận cảnh và giao câu thoại cuối cho Bà Hạ.',
  cast: FILM_CAST,
  diff: scriptingDiff(EPISODE_CURRENT, EPISODE_INCOMING),
  incoming: EPISODE_INCOMING,
  status: 'pending',
  note: null,
  createdAt: ago(20),
};

export const CHAPTER_ACTION: AssistantScriptingAction = {
  id: 'act-chapter-2',
  kind: 'scripting',
  projectId: PROJECT_ID,
  unitId: 'C2',
  unit: 'chapter',
  unitNo: 2,
  unitTitle: 'Người thư ký từ bến cảng',
  summary: 'Thêm câu đáp của Bà Hạ và kéo dài khoảng lặng cuối chương.',
  cast: AUDIO_CAST,
  diff: scriptingDiff(CHAPTER_CURRENT, CHAPTER_INCOMING),
  incoming: CHAPTER_INCOMING,
  status: 'pending',
  note: null,
  createdAt: ago(1),
};

export const UNCHANGED_ACTION: AssistantScriptingAction = {
  ...EPISODE_ACTION,
  id: 'act-unchanged',
  summary: '',
  diff: scriptingDiff(EPISODE_CURRENT, EPISODE_CURRENT),
  incoming: EPISODE_CURRENT,
};

export function withStatus<T extends AssistantAction>(
  action: T,
  status: AssistantActionStatus,
  extra: Partial<T> = {},
): T {
  return { ...action, status, ...extra };
}

export const ACTION_STREAM: AssistantScriptingAction[] = [
  withStatus({ ...EPISODE_ACTION, id: 'act-episode-2', unitId: 'U02', unitNo: 2 }, 'accepted', {
    unitTitle: 'Người gác đèn',
  }),
  withStatus({ ...CHAPTER_ACTION, id: 'act-chapter-1', unitNo: 1 }, 'rejected', {
    unitTitle: 'Ngọn đèn cuối cùng',
    note: 'Giữ nguyên khoảng lặng cũ, chỉ thêm câu đáp của Bà Hạ thôi.',
  }),
  EPISODE_ACTION,
];
