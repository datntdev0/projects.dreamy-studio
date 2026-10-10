import { AssistantLookbookAction, LookbookIncoming } from '@services/models/assistant.models';

import { withStatus } from './assistant-card.mocks';
import { lookbookDiff, LookbookMockEntry } from './assistant-card-lookbook.diff';

const PROJECT_ID = 3;
const HOUR_MS = 60 * 60 * 1000;

function ago(hours: number): string {
  return new Date(Date.now() - hours * HOUR_MS).toISOString();
}

const CHARACTER: LookbookMockEntry = {
  id: 'L1',
  kind: 'character',
  name: 'Lâm Triều',
  description:
    'Thanh niên khoảng hai mươi tuổi, dáng gầy, tóc đen cắt ngắn, mắt sâu. Thường mặc áo vải thô màu xám.',
  variants: [
    { id: 'V0', name: 'Mặc định', base: true, description: '' },
    {
      id: 'V1',
      name: 'Áo thư ký',
      base: false,
      description: 'Áo sơ mi trắng cài kín cổ, quần tây đen, giày da cũ.',
    },
    {
      id: 'V2',
      name: 'Áo mưa đêm',
      base: false,
      description: 'Áo mưa vải dầu màu nâu sẫm, mũ trùm đầu, tay cầm đèn bão.',
    },
    { id: 'V3', name: 'Đồ tang', base: false, description: '' },
    {
      id: 'V4',
      name: 'Áo lính',
      base: false,
      description: 'Quân phục bạc màu, thắt lưng da, ủng cao cổ.',
    },
  ],
};

const CHARACTER_INCOMING: LookbookIncoming = {
  entry: null,
  added: [],
  description:
    'Thanh niên khoảng hai mươi tuổi, dáng gầy cao, tóc đen cắt ngắn rối, mắt sâu thâm quầng, vết sẹo nhỏ ở cằm trái. Thường mặc áo vải thô màu xám tro.',
  variants: [
    {
      id: 'V2',
      description:
        'Áo mưa vải dầu màu nâu sẫm sờn vai, mũ trùm đầu ướt sũng, tay phải cầm đèn bão đồng.',
    },
    { id: 'V3', description: 'Áo dài trắng, khăn tang quấn đầu, chân đất.' },
  ],
};

const LOCATION: LookbookMockEntry = {
  id: 'L7',
  kind: 'location',
  name: 'Bến cảng cũ',
  description: 'Cầu tàu gỗ mục nhô ra biển, vài cột đèn sắt gỉ.',
  variants: [
    { id: 'V0', name: 'Mặc định', base: true, description: '' },
    {
      id: 'V1',
      name: 'Đêm sương',
      base: false,
      description: 'Ban đêm, sương dày, ánh đèn vàng loang.',
    },
  ],
};

const LOCATION_INCOMING: LookbookIncoming = {
  entry: null,
  added: [],
  description:
    'Cầu tàu gỗ mục dài nhô ra biển xám, hai hàng cột đèn sắt gỉ, xa xa là ngọn hải đăng tắt.',
  variants: [],
};

export const CHARACTER_LOOKBOOK_ACTION: AssistantLookbookAction = {
  id: 'act-lookbook-l1',
  kind: 'lookbook',
  projectId: PROJECT_ID,
  entryId: CHARACTER.id,
  entryKind: CHARACTER.kind,
  entryName: CHARACTER.name,
  summary:
    'Bổ sung vết sẹo và dáng cao theo chương 4, làm rõ áo mưa đêm và thêm mô tả cho bộ đồ tang.',
  diff: lookbookDiff(CHARACTER, CHARACTER_INCOMING),
  incoming: CHARACTER_INCOMING,
  status: 'pending',
  note: null,
  createdAt: ago(3),
};

export const LOCATION_LOOKBOOK_ACTION: AssistantLookbookAction = {
  id: 'act-lookbook-l7',
  kind: 'lookbook',
  projectId: PROJECT_ID,
  entryId: LOCATION.id,
  entryKind: LOCATION.kind,
  entryName: LOCATION.name,
  summary: 'Thêm ngọn hải đăng tắt để khớp với cảnh mở đầu tập 3.',
  diff: lookbookDiff(LOCATION, LOCATION_INCOMING),
  incoming: LOCATION_INCOMING,
  status: 'pending',
  note: null,
  createdAt: ago(1),
};

export const UNCHANGED_LOOKBOOK_ACTION: AssistantLookbookAction = {
  ...CHARACTER_LOOKBOOK_ACTION,
  id: 'act-lookbook-unchanged',
  summary: '',
  diff: lookbookDiff(CHARACTER, { entry: null, description: null, variants: [], added: [] }),
  incoming: { entry: null, description: null, variants: [], added: [] },
};

export const LOOKBOOK_ACTION_STREAM: AssistantLookbookAction[] = [
  withStatus({ ...LOCATION_LOOKBOOK_ACTION, id: 'act-lookbook-l7-old' }, 'accepted'),
  withStatus({ ...CHARACTER_LOOKBOOK_ACTION, id: 'act-lookbook-l1-old' }, 'rejected', {
    note: 'Không thêm sẹo, nhân vật này chưa từng bị thương.',
  }),
  CHARACTER_LOOKBOOK_ACTION,
];
