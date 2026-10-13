export interface StoryFact {
  readonly object?: string;
  readonly paragraph: number;
  readonly pred: string;
  readonly quote: string;
  readonly subject: string;
}

export const ANALYSIS_STORY = {
  entities: {
    deleted: 'Pine Hall',
    duplicate: { dropped: 'Ash Harbor Port', kept: 'Ash Harbor' },
    merged: { dropped: 'Iron Gate', kept: 'Stone Bridge' },
    renamed: { from: 'Silver Lake', to: 'Mirror Lake' },
  },
  facts: [
    {
      paragraph: 3,
      pred: 'appearance',
      quote: 'Silver Lake shone like a sheet of polished tin',
      subject: 'Silver Lake',
    },
    {
      object: 'Silver Lake',
      paragraph: 3,
      pred: 'located_in',
      quote: 'the Iron Gate stood open on its eastern shore',
      subject: 'Iron Gate',
    },
    {
      paragraph: 4,
      pred: 'appearance',
      quote: 'Pine Hall rose behind it with its roof of green tiles',
      subject: 'Pine Hall',
    },
  ] satisfies StoryFact[],
  kind: 'location',
  names: ['Ash Harbor', 'Ash Harbor Port', 'Silver Lake', 'Iron Gate', 'Stone Bridge', 'Pine Hall'],
  paragraphs: [
    'Fog covered Ash Harbor before dawn, and the old watchmen counted the ships waiting outside the bay.',
    'Ash Harbor Port opened its stone docks only at the sound of the bell, and every captain knew the rule.',
    'Beyond the docks, Silver Lake shone like a sheet of polished tin, and the sailors called it Mirror Lake, while the Iron Gate stood open on its eastern shore.',
    'A narrow Stone Bridge joined the market to the Iron Gate, and Pine Hall rose behind it with its roof of green tiles.',
  ],
} as const;
