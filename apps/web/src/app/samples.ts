// Sample recordings bundled from the repo's fixtures/ folder (committed with their expected text).
import helloUrl from '../../../../fixtures/hello-ga_ghostline_8k.wav?url';
import voicemailUrl from '../../../../fixtures/voicemail_ghostline-phone20db_8k.wav?url';
import figuresUrl from '../../../../fixtures/figures_ghostline_8k.wav?url';
import noTtyUrl from '../../../../fixtures/no-tty_speechlike_8k.wav?url';
import call1Url from '../../../../fixtures/call-turn1_ghostline_8k.wav?url';
import call2Url from '../../../../fixtures/call-turn2_ghostline_8k.wav?url';
import call3Url from '../../../../fixtures/call-turn3_ghostline_8k.wav?url';
import call1Text from '../../../../fixtures/call-turn1_ghostline_8k.txt?raw';
import call2Text from '../../../../fixtures/call-turn2_ghostline_8k.txt?raw';
import call3Text from '../../../../fixtures/call-turn3_ghostline_8k.txt?raw';

export interface Sample {
  id: string;
  label: string;
  url: string;
  description: string;
}

export const DECODE_SAMPLES: Sample[] = [
  { id: 'hello', label: 'Hello (clean)', url: helloUrl, description: 'A short clean TTY message.' },
  {
    id: 'voicemail',
    label: 'Voicemail over a phone line',
    url: voicemailUrl,
    description: 'A TTY voicemail passed through a simulated phone line with background noise.',
  },
  { id: 'figures', label: 'Numbers and punctuation', url: figuresUrl, description: 'Every figure character.' },
  { id: 'no-tty', label: 'Recording with no TTY tones', url: noTtyUrl, description: 'A voice-like recording, no TTY.' },
];

/** The caller's side of the scripted demo call (virtual-tty "Simulate incoming call"). */
export const SCRIPTED_CALL = [
  { url: call1Url, text: call1Text },
  { url: call2Url, text: call2Text },
  { url: call3Url, text: call3Text },
];
