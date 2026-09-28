import {
  LookbookBook,
  LookbookEntry,
  LookbookGroup,
  LookbookKind,
} from '@features/preproduction/lookbook/lookbook.models';
import { LookbookVariant, LookbookVersion } from '@features/preproduction/lookbook/lookbook.models';
import { DEFAULT_STYLE_ID } from '@services/models/prompt.models';

const ASSET_DIR = 'assets/lookbook';

export interface LookbookSeedEntry extends Omit<LookbookEntry, 'kbId'> {
  kbName: string | null;
}

export interface LookbookSeed {
  groups: LookbookGroup[];
  entries: LookbookSeedEntry[];
}

const SHEET_AT = '2026-12-07T09:00:00Z';
const CHARACTER_BASE =
  'Base look: same face, hair and body proportions, plain white fitted short-sleeve top and plain white knee-length shorts, barefoot, no accessories.';
const LOCATION_BASE =
  'Clean black ink lineart sketch, no color, no shading: layout, structures and perspective of the place.';

function version(file: string, no: number): LookbookVersion {
  return { no, path: `${ASSET_DIR}/${file}.jpg`, at: SHEET_AT, source: 'generated' };
}

function variant(id: string, name: string, prompt: string, files: string[] = []): LookbookVariant {
  return {
    id,
    name,
    base: false,
    prompt,
    active: null,
    versions: files.map((file, index) => version(file, index + 1)),
  };
}

function baseLook(prompt: string, file: string): LookbookVariant {
  return { ...variant('base', 'Ảnh gốc', prompt, [file]), base: true };
}

function entry(
  kind: LookbookKind,
  id: string,
  kbName: string | null,
  name: string,
  groupId: string | null,
  description: string,
  variants: LookbookVariant[],
): LookbookSeedEntry {
  return { id, kind, kbName, name, groupId, description, variants };
}

const GROUPS: LookbookGroup[] = [
  { id: 'g-main', kind: 'character', name: 'Nhân vật chính' },
  { id: 'g-support', kind: 'character', name: 'Nhân vật phụ' },
  { id: 'g-than-nguyet', kind: 'location', name: 'Thần Nguyệt Tông' },
  { id: 'g-thanh-van', kind: 'location', name: 'Thanh Vân Đế Quốc' },
];

const CHARACTERS: LookbookSeedEntry[] = [
  entry(
    'character',
    'lang-vu',
    'Lăng Vũ',
    'Lăng Vũ',
    'g-main',
    'Mặc một thân hắc y, diện mạo anh tuấn, khí chất phi phàm. Tóc đen dài búi cao, trâm bạc.',
    [
      baseLook(CHARACTER_BASE, 'lang-vu-base'),
      variant(
        'hac-y',
        'Hắc y',
        'Tall handsome immortal cultivator, long black hair in a high crown with silver hairpin, layered black hanfu with silver cloud embroidery, wide sleeves.',
        ['lang-vu-hac-y', 'lang-vu-hac-y-v2', 'lang-vu-hac-y-v3'],
      ),
      variant(
        'bach-y',
        'Bạch y',
        'Same character in flowing pure white hanfu with pale gold trim and a jade belt pendant.',
        ['lang-vu-bach-y'],
      ),
      variant('ma-de', 'Ma Đế', ''),
    ],
  ),
  entry(
    'character',
    'tu-nhuoc-lam',
    'Tử Nhược Lâm',
    'Tử Nhược Lâm',
    'g-main',
    'Mái tóc dài màu tím đến eo buông xõa tự nhiên. Dung mạo tinh xảo chín chắn, da trắng như tuyết.',
    [
      baseLook(CHARACTER_BASE, 'tu-nhuoc-lam-base'),
      variant(
        'tong-chu',
        'Tông chủ',
        'Elegant mature sect leader, waist-length loose violet hair, layered black and deep purple silk hanfu with moon motifs.',
        ['tu-nhuoc-lam'],
      ),
    ],
  ),
  entry(
    'character',
    'to-tinh-tuyet',
    'Tô Tình Tuyết',
    'Tô Tình Tuyết',
    'g-main',
    'Thiếu nữ tóc đen ngắn thẳng, mặc váy lụa mỏng màu trắng, khí chất lạnh lùng nhưng má ửng hồng.',
    [
      baseLook(CHARACTER_BASE, 'to-tinh-tuyet-base'),
      variant(
        'vay-trang',
        'Váy lụa trắng',
        '19-year-old princess cultivator, short straight black bob hair, modest white light-silk hanfu dress with pale blue ribbons.',
        ['to-tinh-tuyet'],
      ),
      variant('cong-chua', 'Lễ phục công chúa', ''),
    ],
  ),
  entry(
    'character',
    'bach-vi',
    'Bạch Vi',
    'Bạch Vi',
    'g-main',
    'Thiếu nữ tóc nâu dài, mặc váy dài đen lộng lẫy, vẻ mặt kiêu ngạo không phục.',
    [
      baseLook(CHARACTER_BASE, 'bach-vi-base'),
      variant(
        'vay-den',
        'Váy đen lộng lẫy',
        'Haughty 19-year-old, long brown hair, lavish long black dress with gold embroidery, hands on hips.',
        ['bach-vi'],
      ),
    ],
  ),
  entry(
    'character',
    'lam-y-ngung',
    'Thanh Vân Nữ Đế',
    'Lam Y Ngưng',
    'g-support',
    'Thục nữ tóc xanh lam nhạt, dáng người cao ráo, mặc long bào đen.',
    [
      baseLook(CHARACTER_BASE, 'lam-y-ngung-base'),
      variant(
        'long-bao',
        'Long bào đen',
        'Regal empress, long pale sky-blue hair with golden phoenix crown, black imperial dragon robe with gold embroidery.',
        ['lam-y-ngung'],
      ),
    ],
  ),
  entry(
    'character',
    'long-huong-vu',
    'Long Hương Vũ',
    'Long Hương Vũ',
    'g-support',
    'Ngự tỷ tóc đỏ vận váy đỏ, dáng người cao ráo, khí chất hoang dã.',
    [
      baseLook(CHARACTER_BASE, 'long-huong-vu-base'),
      variant(
        'vay-do',
        'Váy đỏ',
        'Tall charismatic woman, long crimson hair, red cultivator dress with flame patterns, black leggings, red boots.',
        ['long-huong-vu'],
      ),
    ],
  ),
  entry(
    'character',
    'tri-phuong-dao',
    'Trì Phương Dao',
    'Trì Phương Dao',
    null,
    'Tóc hồng buộc đuôi ngựa cao, váy dài đen, đeo mặt nạ, anh khí hiên ngang.',
    [
      baseLook(CHARACTER_BASE, 'tri-phuong-dao-base'),
      variant(
        'dong-phuc',
        'Đồng phục hộ vệ',
        'Guard captain, long pink high ponytail, half-face silver phoenix mask, long black guard dress with light armor.',
        ['tri-phuong-dao'],
      ),
    ],
  ),
];

const LOCATIONS: LookbookSeedEntry[] = [
  entry(
    'location',
    'than-nguyet-phong',
    'Thần Nguyệt Phong',
    'Thần Nguyệt Phong',
    'g-than-nguyet',
    'Đỉnh núi cao chìm trong mây, lầu các trắng đen mái cong, biểu tượng trăng khuyết, thác nước và tùng.',
    [
      baseLook(LOCATION_BASE, 'than-nguyet-phong-base'),
      variant(
        'ban-ngay',
        'Ban ngày',
        'Towering misty mountain peak with white-and-black sect pavilions, crescent moon emblems, waterfalls, morning light.',
        ['than-nguyet-phong-day'],
      ),
      variant(
        'ban-dem',
        'Ban đêm',
        'Same peak at night, pavilions glowing with lanterns, huge full silver moon, starry sky.',
        ['than-nguyet-phong-night'],
      ),
    ],
  ),
  entry(
    'location',
    'quang-truong',
    'quảng trường Thần Nguyệt Tông',
    'Quảng trường Thần Nguyệt Tông',
    'g-than-nguyet',
    'Sân ngọc trắng rộng lớn với đài trưởng lão, cờ phướn trăng khuyết, lư hương.',
    [
      baseLook(LOCATION_BASE, 'quang-truong-base'),
      variant(
        'dai-le',
        'Đại lễ thu đồ',
        'Vast white jade square with a raised elders platform, crescent moon banners, incense burners.',
        ['quang-truong'],
      ),
    ],
  ),
  entry(
    'location',
    'hau-son',
    'hậu sơn Thần Nguyệt Tông',
    'Hậu sơn Thần Nguyệt Tông',
    'g-than-nguyet',
    'Rừng trúc yên tĩnh, đình gỗ tu luyện bên suối trong.',
    [
      baseLook(LOCATION_BASE, 'hau-son-base'),
      variant(
        'rung-truc',
        'Rừng trúc',
        'Quiet bamboo forest with a small wooden meditation pavilion beside a clear spring pool.',
        ['hau-son'],
      ),
    ],
  ),
  entry(
    'location',
    'hoang-cung',
    'Hoàng cung',
    'Hoàng cung Thanh Vân',
    'g-thanh-van',
    'Quảng trường rộng lớn trước đại điện mái vàng, cột đỏ, bậc đá chạm rồng.',
    [
      baseLook(LOCATION_BASE, 'hoang-cung-base'),
      variant(
        'hoang-hon',
        'Hoàng hôn',
        'Enormous square before a golden-roofed main hall, red pillars, marble dragon steps, dramatic sunset.',
        ['hoang-cung'],
      ),
      variant('tam-cung', 'Tẩm cung nữ đế', ''),
    ],
  ),
  entry(
    'location',
    'dao-huyen-phong',
    'Đạo Huyền Phong',
    'Đạo Huyền Phong',
    null,
    'Núi hiểm trở, đền sơn đỏ, đài đá treo xích, phong đỏ.',
    [
      baseLook(LOCATION_BASE, 'dao-huyen-phong-base'),
      variant(
        'chieu-ta',
        'Buổi chiều',
        'Rugged mountain with red-lacquered temples, floating stone platforms connected by chains, crimson maples.',
        ['dao-huyen-phong'],
      ),
    ],
  ),
];

const ARTIFACTS: LookbookSeedEntry[] = [
  entry(
    'artifact',
    'dao-huyen-lenh',
    'Đạo Huyền Lệnh',
    'Đạo Huyền Lệnh',
    null,
    'Lệnh bài đồng đen khảm ngọc, chạm mây lửa, tua đỏ.',
    [
      variant(
        'mac-dinh',
        'Mặc định',
        'Ornate dark bronze command token with jade inlay, cloud and flame carvings, red tassel.',
        ['dao-huyen-lenh'],
      ),
    ],
  ),
  entry(
    'artifact',
    'lenh-bai',
    'lệnh bài đệ tử chân truyền',
    'Lệnh bài chân truyền',
    null,
    'Lệnh bài ngọc trắng, biểu tượng trăng khuyết bạc, tua tím nhạt.',
    [
      variant(
        'mac-dinh',
        'Mặc định',
        'Rectangular white jade token with silver crescent moon emblem and pale violet tassel.',
        ['lenh-bai-chan-truyen'],
      ),
    ],
  ),
  entry(
    'artifact',
    'nhan-tru-vat',
    'nhẫn trữ vật',
    'Nhẫn trữ vật',
    null,
    'Nhẫn bạc mảnh, đá quý xanh thẫm phát sáng, khắc phù văn.',
    [
      variant(
        'mac-dinh',
        'Mặc định',
        'Slim silver spatial storage ring with a glowing deep-blue gemstone and engraved runes.',
        ['nhan-tru-vat'],
      ),
    ],
  ),
  entry(
    'artifact',
    'ngoc-boi',
    'Liên Hệ Ngọc Bội',
    'Liên Hệ Ngọc Bội',
    null,
    'Cặp ngọc bội trắng hình nửa vòng tròn, phù văn xanh phát sáng.',
    [
      variant(
        'mac-dinh',
        'Mặc định',
        'Pair of white jade half-circle pendants with cyan glowing runes on light blue silk cords.',
        ['lien-he-ngoc-boi'],
      ),
    ],
  ),
  entry(
    'artifact',
    'kinh-kiem-tra',
    'kính kiểm tra',
    'Kính kiểm tra',
    null,
    'Gương đồng tròn cầm tay, viền chạm mây sao, mặt gương ánh ngũ sắc.',
    [
      variant(
        'mac-dinh',
        'Mặc định',
        'Round bronze hand mirror with carved cloud-and-star frame, surface swirling with five-colored light.',
        ['kinh-kiem-tra'],
      ),
    ],
  ),
  entry(
    'artifact',
    'phi-chu',
    'phi chu cực phẩm',
    'Phi chu cực phẩm',
    null,
    'Thuyền bay gỗ viền vàng, nhiều tầng lầu, đầu rồng, phù văn xanh trên thân.',
    [
      variant(
        'dang-bay',
        'Đang bay',
        'Elegant wooden-and-gold flying boat with tiered pavilion cabins, dragon figurehead, glowing blue runes.',
        ['phi-chu'],
      ),
      variant('khoang-trong', 'Khoang trong', ''),
    ],
  ),
];

export const LOOKBOOK_SEED: LookbookSeed = {
  groups: GROUPS,
  entries: [...CHARACTERS, ...LOCATIONS, ...ARTIFACTS],
};

export interface LookbookDemoSubject {
  kbId: string;
  kind: string;
  name: string;
}

function resolveEntry(subjects: LookbookDemoSubject[], seed: LookbookSeedEntry): LookbookEntry {
  const { kbName, ...entry } = seed;
  const subject = subjects.find((item) => item.kind === seed.kind && item.name === kbName);
  return { ...entry, kbId: subject?.kbId ?? null };
}

export function demoBook(subjects: LookbookDemoSubject[]): LookbookBook | null {
  const entries = LOOKBOOK_SEED.entries.map(resolveEntry.bind(null, subjects));
  if (!entries.some((entry) => entry.kbId !== null)) {
    return null;
  }
  return {
    engine: 'codex',
    style: DEFAULT_STYLE_ID,
    groups: LOOKBOOK_SEED.groups,
    entries,
    seq: entries.length,
  };
}

export const DEMO_IMAGE_PATHS = [
  `${ASSET_DIR}/lang-vu-hac-y.jpg`,
  `${ASSET_DIR}/lang-vu-bach-y.jpg`,
  `${ASSET_DIR}/lang-vu-hac-y-v2.jpg`,
  `${ASSET_DIR}/lang-vu-hac-y-v3.jpg`,
];
