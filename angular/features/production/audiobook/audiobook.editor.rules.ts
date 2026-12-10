import { voiceGenderKey, voiceLanguageText } from '@features/library/library.voices.rules';
import { VoiceEngineKind } from '@services/models/library.models';
import { LanguageKey } from '@shared/language/language.models';

import { SegmentAction, SegmentDisplayState, SegmentStateIcon } from './audiobook.models';
import { SegmentRow, SpeakerDeleteBlock, SpeakerRow, VoiceChoice } from './audiobook.models';
import { VoiceChoiceGroup, VoiceChoiceTexts, VoiceOption } from './audiobook.models';
import { VoiceOptionGroup } from './audiobook.models';
import { isInProgress } from './audiobook.rules';

const GROUP_KEYS: Record<VoiceEngineKind, LanguageKey> = {
  local: 'audiobook.inspector.localTts',
  cloud: 'audiobook.inspector.cloudSpeech',
};

const DELETE_KEYS: Record<SpeakerDeleteBlock, LanguageKey> = {
  narrator: 'audiobook.voices.delete.narrator',
  inUse: 'common.inUse',
};

const STATUS_KEYS = {
  ready: 'common.ready',
  noVoice: 'audiobook.voices.status.noVoice',
  unused: 'audiobook.voices.status.unused',
  cloud: 'audiobook.voices.status.notConnected',
  local: 'audiobook.voices.status.modelRequired',
} as const;

export const STATE_ICONS: Record<SegmentDisplayState, SegmentStateIcon> = {
  none: { icon: 'minus', tone: 'text-muted' },
  queued: { icon: 'clock', tone: 'text-secondary' },
  generating: { icon: 'refresh', tone: 'text-secondary ab-spin' },
  done: { icon: 'check-circle', tone: 'text-success' },
  stale: { icon: 'alert', tone: 'text-warning' },
};

export function segmentActions(row: SegmentRow): SegmentAction[] {
  const running = isInProgress(row.state);
  return [
    {
      kind: 'regen',
      icon: 'refresh',
      labelKey: 'common.regenerate',
      disabled: running,
    },
    {
      kind: 'edit',
      icon: 'pen',
      labelKey: 'audiobook.editor.seg.edit',
      disabled: false,
    },
  ];
}

function choiceOf(texts: VoiceChoiceTexts, option: VoiceOption): VoiceChoice {
  const { voice } = option;
  const base = [
    voice.name,
    voiceLanguageText(voice.language, texts.translate),
    texts.translate(voiceGenderKey(voice.gender)),
  ].join(' · ');
  return { id: voice.id, label: option.issue ? `${base} — ${texts.issue(option.issue)}` : base };
}

function choiceGroupOf(texts: VoiceChoiceTexts, group: VoiceOptionGroup): VoiceChoiceGroup {
  return {
    kind: group.kind,
    labelKey: GROUP_KEYS[group.kind],
    choices: group.options.map(choiceOf.bind(null, texts)),
  };
}

export function voiceChoiceGroups(
  groups: VoiceOptionGroup[],
  texts: VoiceChoiceTexts,
): VoiceChoiceGroup[] {
  return groups.map(choiceGroupOf.bind(null, texts));
}

export function speakerStatusKey(row: SpeakerRow): LanguageKey {
  if (row.status === 'engine') {
    return STATUS_KEYS[row.issue?.kind === 'cloud' ? 'cloud' : 'local'];
  }
  return STATUS_KEYS[row.status];
}

export function speakerDeleteKey(row: SpeakerRow): LanguageKey {
  return row.deleteBlock ? DELETE_KEYS[row.deleteBlock] : 'common.delete';
}

export function stateKey(state: SegmentDisplayState): LanguageKey {
  return `audiobook.state.${state}`;
}
