import { Audiobook, AudioRecord, putUnit } from '@services/models/audiobook.models';

import { clampSpeed, speakerVoiceOf, unitAudioOf } from './audiobook.rules';

export function setSpeakerVoice(
  book: Audiobook,
  speakerId: string,
  voice: number | null,
): Audiobook {
  const current = speakerVoiceOf(book, speakerId);
  return { ...book, voices: { ...book.voices, [speakerId]: { ...current, voice } } };
}

export function setSpeakerSpeed(book: Audiobook, speakerId: string, speed: number): Audiobook {
  const current = speakerVoiceOf(book, speakerId);
  return {
    ...book,
    voices: { ...book.voices, [speakerId]: { ...current, speed: clampSpeed(speed) } },
  };
}

export function removeSpeakerVoice(book: Audiobook, speakerId: string): Audiobook {
  if (!(speakerId in book.voices)) {
    return book;
  }
  const voices = { ...book.voices };
  delete voices[speakerId];
  return { ...book, voices };
}

export function putRecord(
  book: Audiobook,
  unitId: string,
  blockId: string,
  record: AudioRecord,
): Audiobook {
  const unit = unitAudioOf(book, unitId);
  return putUnit(book, unitId, { ...unit, audio: { ...unit.audio, [blockId]: record } });
}
