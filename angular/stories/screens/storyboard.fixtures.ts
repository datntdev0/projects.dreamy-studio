import { ComposeRequest, Storyboard } from '@features/storyboard/storyboard.models';
import { StoryboardChapter, StoryboardFrame } from '@features/storyboard/storyboard.models';
import { StoryboardScene } from '@features/storyboard/storyboard.models';
import { SHEET_LAYOUT, usedPanels } from '@features/storyboard/storyboard.rules';

import { ENGLISH_TITLES } from './scripting.fixtures';
import { panelArt, StoryboardArtInput, storyboardSheetArt } from './storyboard.art';

export const STORYBOARD_PROJECT = 3;

export const STORYBOARD_STYLE = 'Ink Wash';

export type ComposeInput = Pick<ComposeRequest, 'sceneId' | 'title' | 'description'>;

type SceneStatus = 'done' | 'ready' | 'stale' | 'empty';

interface SceneSeed {
  no: string;
  title: string;
  description: string;
  beats?: string[];
  mood?: string;
  status?: SceneStatus;
}

const DEFAULT_MOOD = 'quiet, salt-heavy tension';
const MIN_PANELS = 3;
const MAX_PANELS = SHEET_LAYOUT.rows * SHEET_LAYOUT.cols;
const STALE_FROM = 'Panel 2: medium shot, low angle, slow push-in';
const STALE_TO = 'Panel 2: close-up, eye level, handheld drift';

const SHOTS = [
  'wide shot',
  'medium shot',
  'over-the-shoulder shot',
  'close-up',
  'POV shot',
  'extreme close-up',
];

const CAMERAS = [
  'high angle, static',
  'low angle, slow push-in',
  'eye level, shallow focus',
  'eye level, handheld drift',
  'looking down, static',
  'macro, rack focus',
];

const CHAPTER_SCENES: SceneSeed[][] = [
  [
    {
      no: '1.1',
      title: 'Lighthouse gallery at night',
      description:
        'Wren Aldous climbs the last turn of the tower stair, brass lantern swinging. She trims the wick of the great lamp as the fog rolls in over Harrowmere.',
      mood: 'lonely, wind-bitten vigil',
      status: 'done',
      beats: [
        'the lighthouse stands alone above Harrowmere harbor as fog rolls in from the sea',
        'Wren Aldous climbs the last turn of the iron stair, lantern swinging at her hip',
        "over Wren's shoulder, the great lamp waits dark behind salt-crusted glass",
        "Wren's weathered face, lit from below as she trims the wick",
        'from the gallery rail, the town lights below go out one by one',
        'the wick catches and a single flame blooms inside the lens',
        'the beam sweeps out across the fog-bound harbor',
        'Wren sets the brass lantern down on the gallery floor',
        "Wren's silhouette against the turning light",
      ],
    },
    {
      no: '1.2',
      title: 'Arrival on the quay at night',
      description:
        'The night ferry noses against the quay. Maro Quill steps off with a ledger pressed to his chest; the harbor master does not offer a hand.',
      mood: 'cold, suspicious welcome',
      status: 'done',
      beats: [
        'the night ferry noses against the empty quay under one hanging lamp',
        'Maro Quill steps onto the wet stones, ledger pressed to his chest',
        "over the harbor master's shoulder, Maro holds out a sealed letter",
        "the harbor master's eyes narrow at the council seal",
        "from the ferry deck, Maro's lone figure on the quay",
        'the wax seal cracking under a thick thumb',
      ],
    },
    {
      no: '1.3',
      title: 'The clerk in the lamp room at night',
      description:
        'Maro, breathless from the stairs, introduces himself as the council\'s clerk. Wren keeps polishing the lens. "The council doesn\'t light the lamp," she says. "I do."',
      mood: 'guarded, close quarters',
      status: 'ready',
      beats: [
        'the lamp room crowded with brass, glass and coiled rope',
        'Maro Quill appears at the top of the stairs, breathless',
        "over Wren's shoulder, Maro unfolds his inventory papers",
        'Wren keeps polishing the lens without looking up',
        "through the lens, Maro's face warped and doubled",
        "Wren's cloth stops mid-stroke on the glass",
        'the two of them framed on either side of the great lamp',
      ],
    },
    {
      no: '1.4',
      title: 'Shuttered streets at night',
      description:
        "Maro walks the shuttered streets back toward the inn. Every window is dark except one, high in a salt merchant's house.",
      beats: [
        'shuttered streets climbing from the harbor, every window dark',
        'Maro Quill walks alone, collar up against the fog',
        "over Maro's shoulder, the street narrowing toward the inn",
        "one lit window high in a salt merchant's house",
      ],
    },
  ],
  [
    {
      no: '2.1',
      title: 'The scraped ledger',
      description:
        "In the harbor office by day, Maro opens the harbor ledger on the master's desk. Whole pages of ship names have been scraped away with a knife.",
      mood: 'dusty, uneasy discovery',
      status: 'done',
      beats: [
        'the cramped harbor office, nets and charts hanging from the beams',
        'Maro Quill opens the harbor ledger on the desk',
        "over Maro's shoulder, the harbor master watches from the doorway",
        "Maro's fingertip runs along a scraped-out line",
        'looking down at the ledger, whole pages of ship names gone',
      ],
    },
    {
      no: '2.2',
      title: 'Tea on the Sunken Pier',
      description:
        'On the Sunken Pier an old woman sells Maro a cup of tea and a warning: the lamp keeper does not light the lamp for ships.',
      mood: 'grey, whispered warning',
      status: 'stale',
      beats: [
        'the half-drowned pier, a tea stall leaning against the pilings',
        'the old woman pours tea for Maro from a dented kettle',
        "over Maro's shoulder, she points at the lighthouse",
        "the old woman's eyes, steady and unsmiling",
      ],
    },
    {
      no: '2.3',
      title: 'Lighthouse rocks at dusk',
      description:
        'Wren does not answer Maro. She only looks out toward the fog, where something pale drifts on the turning tide.',
      beats: [
        'the lighthouse rocks at dusk, waves breaking white',
        'Wren and Maro stand apart on the slick stones',
        "over Maro's shoulder, Wren stares into the fog",
        "Wren's jaw set, saying nothing",
        'something pale drifting on the turning tide',
        "Maro's hand tightening on the ledger",
      ],
    },
  ],
  [
    {
      no: '3.1',
      title: 'The bell at low water',
      description:
        "At dawn the tide gives back a ship's bell, green with age. Wren wades out to it before the town wakes.",
      beats: [
        'grey dawn over the harbor mouth at low water',
        'Wren wades knee-deep toward a shape in the sand',
        "a ship's bell, green with age, half buried",
        'Wren glancing back at the sleeping town',
      ],
    },
    {
      no: '3.2',
      title: "The salt merchant's shop",
      description:
        'Lady Sevrin receives Maro among sacks of grey salt. She asks how the inventory goes before he has said a word about it.',
      beats: [
        'sacks of grey salt stacked to the rafters',
        'Lady Sevrin in black gloves receives Maro',
        "over Lady Sevrin's shoulder, Maro hesitating at the door",
        'the sunburst brooch at her collar catching the light',
      ],
    },
    {
      no: '3.3',
      title: 'Scrubbing the bell at night',
      description:
        'In the lighthouse kitchen Wren scrubs the bell clean. Under the verdigris, Maro reads a name that is missing from his ledger.',
      beats: [
        'a small kitchen at the foot of the tower, a lamp on the table',
        'Wren scrubs the bell with sand and vinegar',
        'Maro leaning in over the table',
        'letters emerging under the verdigris',
        'the open ledger beside the bell, a gap where the name should be',
      ],
    },
  ],
  [
    {
      no: '4.1',
      title: 'Copying names by candlelight at night',
      description:
        "Alone in the harbor office, Maro copies the bell's name into the margin of the ledger. Three more scraped lines share its first letter.",
      mood: 'candlelit, obsessive focus',
      status: 'done',
      beats: [
        'the harbor office after dark, one candle burning',
        'Maro copies a name into the ledger margin',
        'three scraped lines sharing the same first letter',
        "Maro's shadow looming huge on the wall behind him",
      ],
    },
    {
      no: '4.2',
      title: 'The council steps',
      description:
        'Lady Sevrin meets Maro on the council house steps above the market square and asks, very gently, for the ledger back.',
      mood: 'polite, public pressure',
      status: 'done',
      beats: [
        'the council house above the market square, gulls on the roof',
        'Lady Sevrin descends the steps to meet Maro',
        "over Lady Sevrin's shoulder, Maro clutches the ledger",
        "Lady Sevrin's gloved hand held out, palm up",
        'from the steps, the whole square watching',
        "Maro's knuckles white on the ledger spine",
        'Maro turning away down the steps',
        'Lady Sevrin watching him go, hand still raised',
      ],
    },
    {
      no: '4.3',
      title: 'Reading the names at night',
      description:
        'In the lamp room Maro lays the ledger open beside the lamp. Wren reads the names aloud, one by one, as if calling them home.',
      mood: 'solemn, lamplit remembrance',
      status: 'done',
      beats: [
        'the ledger lies open beside the burning lamp',
        'Wren reads the names aloud',
        "over Wren's shoulder, the dark sea beyond the glass",
        'Maro listens, eyes on the water',
        "Wren's finger resting on the last name",
      ],
    },
  ],
  [
    {
      no: '5.1',
      title: 'Across the salt flats',
      description:
        "Wren leads Maro across the bleached salt flats to the old glassworks, where the lamp's lenses were once ground.",
      mood: 'bleached, glaring emptiness',
      status: 'done',
      beats: [
        'white salt flats under a low sky',
        'Wren leads Maro along a raised causeway',
        "over Wren's shoulder, the ruined glassworks ahead",
        'Maro shades his eyes against the glare',
        'shards of lens glass glittering in the salt',
        "a cracked lens with a merchant's mark etched in the rim",
        'Wren turning the lens in her hands',
        'their footprints trailing back across the flats',
        "the merchant's mark under Maro's magnifying glass",
      ],
    },
    {
      no: '5.2',
      title: 'Confession in the glassworks',
      description:
        "Inside the cold furnace room the harbor master is already waiting. He tells Wren and Maro the lens was broken on the council's order.",
      mood: 'cold, reluctant confession',
      status: 'done',
      beats: [
        'the cold furnace room, light falling through broken skylights',
        'the harbor master waits among the kilns',
        "over Maro's shoulder, the harbor master confesses",
        "Wren's face hardening",
        'the cracked lens set down on a cold anvil',
        'the three of them standing apart in the dust',
      ],
    },
  ],
  [
    {
      no: '6.1',
      title: 'The silent bell tower at night',
      description:
        'The storm bell hangs silent above the harbor. Wren climbs up and finds its rope cut clean.',
    },
    {
      no: '6.2',
      title: "The inn's back room at night",
      description:
        'Over a smoking peat fire, the old tea seller tells Maro about the night the bell was not rung.',
    },
  ],
  [
    {
      no: '7.1',
      title: "Merchants' Row at dusk",
      description:
        "Nine lit windows face the harbor along Merchants' Row. Maro counts them. One shutter stays closed.",
    },
    {
      no: '7.2',
      title: 'Wine at the Sevrin house',
      description: 'Lady Sevrin pours wine and asks Maro what a clerk is paid to forget.',
    },
    {
      no: '7.3',
      title: 'Across the rooftops at night',
      description: 'Wren crosses the wet rooftops toward the shuttered window, lantern hooded.',
    },
  ],
  [
    {
      no: '8.1',
      title: 'The counting house',
      description: 'The harbor master pays Lady Sevrin in salt scrip. She does not count it.',
    },
    {
      no: '8.2',
      title: 'A ship with no name',
      description:
        'On the busy quay Maro blocks the harbor master and asks about a ship that sailed with no name. The harbor master glances toward the council house.',
    },
  ],
  [
    {
      no: '9.1',
      title: 'A light under the water at night',
      description: 'From the gallery Wren and Maro see a light moving beneath the black water.',
    },
    {
      no: '9.2',
      title: 'The rowboat at night',
      description:
        'Wren rows out over the light. Maro holds the lantern low over the side. The water below begins to glow.',
    },
    {
      no: '9.3',
      title: 'A candle on the pier at night',
      description:
        'The old tea seller watches the boat from the Sunken Pier and lights a candle of her own.',
    },
  ],
  [
    {
      no: '10.1',
      title: 'The council in session',
      description:
        "Lady Sevrin reads Maro's inventory aloud to the full council. She asks the harbor master to confirm every figure. He cannot.",
    },
    {
      no: '10.2',
      title: 'Empty-handed on the steps',
      description:
        'Maro leaves the chamber without the ledger. The square below has already heard.',
    },
  ],
  [
    {
      no: '11.1',
      title: 'Tidal flats at dawn',
      description:
        'At the lowest tide of the year Wren and Maro walk out to count the wrecks the water left behind.',
    },
    {
      no: '11.2',
      title: 'Low tide arithmetic',
      description:
        'Back in the harbor office Maro tallies the wrecks against the missing names. The sums come out even.',
    },
  ],
  [
    {
      no: '12.1',
      title: 'The storm at night',
      description: 'A storm drives in from the sea. Wren climbs the tower one last time.',
    },
    {
      no: '12.2',
      title: 'The cold lamp at night',
      description:
        'Lady Sevrin is waiting beside the cold lamp. "Light it," she says, "and they will all come home." Wren stops in the doorway.',
    },
    {
      no: '12.3',
      title: 'Watching from the quay at night',
      description:
        'On the storm-battered quay Maro and the harbor master watch the dark tower, waiting.',
    },
    {
      no: '12.4',
      title: 'Morning over Harrowmere',
      description:
        'Wren and Maro walk down from the tower together, the ledger left open on the lamp room sill.',
    },
  ],
];

let seeded: Storyboard | null = null;

function sceneIdOf(no: string): string {
  return `s${no.replace('.', '-')}`;
}

function artSeedOf(no: string): number {
  return Number(no.replace('.', ''));
}

function seedFor(sceneId: string): SceneSeed | undefined {
  return CHAPTER_SCENES.flat().find((seed) => sceneIdOf(seed.no) === sceneId);
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim().replace(/[.!?]$/, ''))
    .filter(Boolean);
}

function describedBeats(input: ComposeInput): string[] {
  const sentences = sentencesOf(input.description);
  if (sentences.length >= MIN_PANELS) {
    return sentences;
  }
  const subject = input.title.trim().toLowerCase() || 'the scene';
  return [
    `establishing view of ${subject}`,
    ...sentences,
    `reaction beat in ${subject}`,
    `closing detail of ${subject}`,
  ];
}

function beatsOf(input: ComposeInput): string[] {
  const beats = seedFor(input.sceneId)?.beats ?? describedBeats(input);
  return beats.slice(0, Math.max(MIN_PANELS, Math.min(MAX_PANELS, beats.length)));
}

function panelPromptLine(beat: string, index: number): string {
  const shot = SHOTS[index % SHOTS.length];
  const camera = CAMERAS[index % CAMERAS.length];
  return `Panel ${index + 1}: ${shot}, ${camera} — ${beat}.`;
}

function placeOf(title: string): string {
  return [title.trim(), 'Harrowmere harbor town'].filter(Boolean).join(', ');
}

export function composePrompt(input: ComposeInput, style: string): string {
  const mood = seedFor(input.sceneId)?.mood ?? DEFAULT_MOOD;
  const beats = beatsOf(input);
  const { rows, cols } = SHEET_LAYOUT;
  const header = `${style} storyboard sheet, ${rows}×${cols} grid of 16:9 panels separated by thin white gutters on an off-white page, ${beats.length} panels used and unused panels stay blank — ${placeOf(input.title)}; mood: ${mood}; monochrome ink washes with a single warm lamp accent.`;
  return [header, ...beats.map(panelPromptLine)].join('\n');
}

export function framesOf(input: StoryboardArtInput, panels: number): StoryboardFrame[] {
  const { cols } = input.layout;
  return Array.from({ length: panels }, (_, index) => ({
    index,
    row: Math.floor(index / cols),
    col: index % cols,
    path: panelArt(input, index),
  }));
}

function blankScene(seed: SceneSeed): StoryboardScene {
  return {
    id: sceneIdOf(seed.no),
    title: seed.title,
    description: seed.description,
    prompt: '',
    promptState: 'empty',
    sheet: { state: 'none', path: null },
    frames: [],
  };
}

function renderedScene(scene: StoryboardScene, prompt: string, seed: number): StoryboardScene {
  const input = { prompt, layout: SHEET_LAYOUT, seed };
  return {
    ...scene,
    prompt,
    promptState: 'ready',
    sheet: { state: 'done', path: storyboardSheetArt(input) },
    frames: framesOf(input, usedPanels(prompt)),
  };
}

function sceneOf(seed: SceneSeed): StoryboardScene {
  const scene = blankScene(seed);
  const status = seed.status ?? 'empty';
  if (status === 'empty') {
    return scene;
  }
  const prompt = composePrompt({ sceneId: scene.id, ...scene }, STORYBOARD_STYLE);
  if (status === 'ready') {
    return { ...scene, prompt, promptState: 'ready' };
  }
  const rendered = renderedScene(scene, prompt, artSeedOf(seed.no));
  return status === 'stale'
    ? { ...rendered, prompt: prompt.replace(STALE_FROM, STALE_TO), promptState: 'stale' }
    : rendered;
}

function chapterOf(scenes: SceneSeed[], index: number): StoryboardChapter {
  return {
    id: `ch${index + 1}`,
    no: index + 1,
    title: ENGLISH_TITLES[index],
    scenes: scenes.map(sceneOf),
  };
}

export function seedStoryboard(): Storyboard {
  seeded ??= {
    projectId: STORYBOARD_PROJECT,
    style: STORYBOARD_STYLE,
    engine: 'flow',
    chapters: CHAPTER_SCENES.map(chapterOf),
  };
  return structuredClone(seeded);
}
