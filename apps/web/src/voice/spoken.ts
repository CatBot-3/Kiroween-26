/** Turning recognised speech into a TTY reply (voice-mode VM-2, VM-3). */

export interface SpokenReply {
  text: string;
  /** Turn-ending token the user spoke at the end, if any. */
  end: 'GA' | 'SK' | null;
}

const PUNCTUATION: [RegExp, string][] = [
  [/\s*\bquestion mark\b/gi, '?'],
  [/\s*\b(?:period|full stop)\b/gi, '.'],
  [/\s*\bcomma\b/gi, ','],
];

// Commas and dashes before the command go; a sentence's own ? . ! stays ("you? Go ahead." -> "you? GA").
const ENDINGS: [RegExp, 'GA' | 'SK'][] = [
  [/[\s,;:-]*\bgo\s*ahead[\s,.;:!?-]*$/i, 'GA'],
  [/[\s,;:-]*\b(?:stop\s*keying|end\s+the\s+call)[\s,.;:!?-]*$/i, 'SK'],
];

/** Spoken punctuation becomes symbols; a trailing "go ahead" or "stop keying" becomes the turn end (VM-2.2, VM-2.3). */
export function parseSpoken(transcript: string): SpokenReply {
  let text = transcript;
  for (const [re, sym] of PUNCTUATION) text = text.replace(re, sym);
  let end: SpokenReply['end'] = null;
  for (const [re, token] of ENDINGS) {
    if (re.test(text)) {
      text = text.replace(re, '');
      end = token;
      break;
    }
  }
  return { text: text.replace(/\s+/g, ' ').trim(), end };
}

export type VoicePause = 'sending' | 'caller' | 'reading';

export const PAUSE_LABEL: Record<VoicePause, string> = {
  sending: 'Paused: sending',
  caller: 'Paused: caller is typing',
  reading: 'Paused: reading aloud',
};

/** Why speech recognition must be paused right now, if at all (VM-3.1). */
export function pauseReason(s: { sending: boolean; receivingTones: boolean; reading: boolean }): VoicePause | null {
  if (s.sending) return 'sending';
  if (s.receivingTones) return 'caller';
  if (s.reading) return 'reading';
  return null;
}
