import { AssistantDictionaryAction, DictionaryDiffRow } from '@services/models/assistant.models';
import { DictDraft, DictEntryType } from '@services/models/novel.models';

import { NOVEL_ID } from '../screens/novel-translation.mocks';

function addedRow(
  src: string,
  dst: string,
  type: DictEntryType,
  count: number,
  note = '',
): DictionaryDiffRow {
  return {
    op: 'added',
    src,
    type,
    note,
    count,
    segments: [{ kind: 'added', text: dst }],
    fields: [],
  };
}

const ROWS: DictionaryDiffRow[] = [
  addedRow('林牧', 'Lâm Mục', 'name', 9374),
  addedRow('姬梧桐', 'Cơ Ngô Đồng', 'name', 5646),
  addedRow('林神醫', 'Lâm thần y', 'title', 908, '= 林牧'),
  addedRow('鎮遠將軍府', 'phủ Trấn Viễn tướng quân', 'place', 40),
  addedRow('藏劍山莊', 'Tàng Kiếm sơn trang', 'org', 140),
  {
    op: 'changed',
    src: '燕山城',
    type: 'place',
    note: 'Quê của Lâm Mục',
    count: 295,
    segments: [
      { kind: 'added', text: 'thành ' },
      { kind: 'same', text: 'Yên Sơn' },
      { kind: 'removed', text: ' thành' },
    ],
    fields: [{ field: 'note', from: '', to: 'Quê của Lâm Mục' }],
  },
  {
    op: 'removed',
    src: '掌柜',
    type: 'title',
    note: '',
    count: 0,
    segments: [{ kind: 'removed', text: 'chưởng quầy' }],
    fields: [],
  },
];

function isKept(row: DictionaryDiffRow): boolean {
  return row.op !== 'removed';
}

function toDraft({ src, type, note, segments }: DictionaryDiffRow): DictDraft {
  const kept = segments.filter((segment) => segment.kind !== 'removed');
  return { src, dst: kept.map((segment) => segment.text).join(''), type, note };
}

export const DICTIONARY_ACTION: AssistantDictionaryAction = {
  id: 'action-dictionary',
  kind: 'dictionary',
  novelId: NOVEL_ID,
  novelTitle: 'Thần Y Mắt Mù',
  targetId: `${NOVEL_ID}:VI`,
  lang: 'VI',
  summary:
    'Thêm 5 tên riêng và thuật ngữ còn thiếu, đổi một địa danh sang trật tự tiếng Việt và bỏ một từ thường.',
  diff: { stats: { added: 5, removed: 1, changed: 1 }, rows: ROWS },
  incoming: { entries: ROWS.filter(isKept).map(toDraft), removed: ['掌柜'] },
  status: 'pending',
  note: null,
  createdAt: '2026-11-09T09:15:00Z',
};
