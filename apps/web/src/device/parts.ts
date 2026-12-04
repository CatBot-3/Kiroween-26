// Text for the parts guide, the 3D labels and the tour captions (tty-3d T3-2, T3-4.1, T3-7).
// Facts come from the reference user guide named in docs/briefs/09-tty-3d.md.
import type { PartId } from './model.ts';

export interface PartInfo {
  id: PartId;
  name: string;
  text: string;
}

export const PARTS: PartInfo[] = [
  {
    id: 'cups',
    name: 'Acoustic cups',
    text: "The phone's handset sits here, cord on the left. A speaker in the left cup talks into the mouthpiece; a microphone in the right cup listens to the earpiece. The TTY and the phone only share sound, so any phone works.",
  },
  {
    id: 'display',
    name: 'Display',
    text: 'One line of 20 characters on a blue-green vacuum-fluorescent display. Both sides of the call scroll past from right to left.',
  },
  {
    id: 'printer',
    name: 'Printer',
    text: 'Thermal paper, 58 mm wide, 24 characters a line. It prints the other person in capitals and you in lowercase, so the paper shows who said what.',
  },
  {
    id: 'lights',
    name: 'Ring flasher and lights',
    text: 'The large ring flasher lights when the phone rings. The signal light shows tones on the line. The power light shows the TTY is on.',
  },
  {
    id: 'rocker',
    name: 'ON/OFF switch',
    text: 'A rocker switch. The TTY runs from an AC adapter or from six rechargeable AA batteries for 45 to 60 minutes.',
  },
  {
    id: 'keyboard',
    name: 'Keyboard',
    text: '50 keys in 5 rows. Each letter is sent the moment its key is pressed; there is no send button. Sent letters cannot be taken back, so TTY users type XX to mark a mistake.',
  },
  {
    id: 'gaSk',
    name: 'GA and SK keys',
    text: 'Beside the space bar. GA means "go ahead", your turn to type. SK means "stop keying", the end of the call.',
  },
  {
    id: 'handset',
    name: 'Telephone handset',
    text: 'An ordinary handset. To answer a TTY call, you lift it off the phone and press it into the cups.',
  },
  {
    id: 'back',
    name: 'Back panel',
    text: 'An AC adapter jack and two telephone jacks. With a phone line plugged in directly, the cups are not needed.',
  },
  {
    id: 'underside',
    name: 'Underside',
    text: 'Rubber feet and the battery compartment for the six AA batteries.',
  },
  {
    id: 'phone',
    name: 'Telephone',
    text: 'A plain desk phone on an ordinary line. Nothing about the line is special: the tones travel like a voice.',
  },
];

export const PART_NAME: Record<PartId, string> = Object.fromEntries(PARTS.map((p) => [p.id, p.name])) as Record<PartId, string>;

export type TourStep = 'intro' | 'ring' | 'cups' | 'display' | 'keyboard' | 'printer' | 'cupsWave' | 'orbit' | 'end' | 'outro';

export const TOUR_CAPTIONS: Record<TourStep, string> = {
  intro: 'This is a TTY, a text telephone. Deaf and hard-of-hearing people have typed phone calls on machines like it since the 1960s.',
  ring: 'The phone rings. The ring flasher lights up, so the call is seen, not heard.',
  cups: "The handset goes into the rubber cups. The TTY talks to the phone through sound, so any phone line works.",
  display: 'The caller types. Each letter travels as tones at 1400 and 1800 Hz, about six letters a second, and appears on the display.',
  keyboard: 'The reply goes out the moment each key is pressed. GA means go ahead: your turn.',
  printer: 'The printer keeps a paper record: the caller in capitals, you in lowercase.',
  cupsWave: "Left cup: the TTY's speaker talks into the mouthpiece. Right cup: its microphone listens to the earpiece.",
  orbit: 'GhostLine does the same job in a web browser, with no TTY hardware.',
  end: 'SK means stop keying: the call is over.',
  outro: 'GhostLine: answer a TTY call from your browser.',
};
