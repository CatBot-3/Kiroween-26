/** Microphone capture with speech processing off (LA-2, LA-6). */

export const CAPTURE_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
} as const;

const SETTING_NAMES = {
  echoCancellation: 'echo cancellation',
  noiseSuppression: 'noise suppression',
  autoGainControl: 'automatic gain control',
} as const;

/** Warnings for processing the browser left on or did not report (LA-2.2). */
export function checkSettings(settings: Partial<Record<keyof typeof SETTING_NAMES, boolean | undefined>>): string[] {
  const out: string[] = [];
  for (const key of Object.keys(SETTING_NAMES) as Array<keyof typeof SETTING_NAMES>) {
    const v = settings[key];
    if (v === true) {
      out.push(
        `The browser turned on ${SETTING_NAMES[key]}. It can suppress TTY tones. Try Chrome or Firefox, or another input device.`,
      );
    } else if (v === undefined) {
      out.push(`The browser did not report whether ${SETTING_NAMES[key]} is off. If text does not appear, try Chrome or Firefox.`);
    }
  }
  return out;
}

export class CaptureError extends Error {}

/** What happened and what to do next, by DOMException name (LA-6.2). */
export function captureErrorMessage(err: unknown): string {
  const name = (err as { name?: string })?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
      return 'Microphone permission was denied. Allow microphone access for this site in the browser settings, then press Start listening again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No microphone was found. Connect a microphone or pick another input device, then press Start listening.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The microphone is in use by another app or could not start. Close other apps that use it, then try again.';
    case 'SecurityError':
      return 'The browser blocked the microphone on this page. Open GhostLine through its https:// address.';
    default:
      return `The microphone could not start (${err instanceof Error ? err.message : String(err)}). Try again or pick another device.`;
  }
}

export async function openMic(deviceId?: string): Promise<{ stream: MediaStream; warnings: string[]; label: string }> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { ...CAPTURE_CONSTRAINTS, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    video: false,
  });
  const track = stream.getAudioTracks()[0];
  const s = (track?.getSettings?.() ?? {}) as Record<string, unknown>;
  // Some browsers report strings (e.g. "remote-only") for echoCancellation; anything but false counts as on.
  const flag = (v: unknown) => (v === undefined ? undefined : v !== false);
  const warnings = checkSettings({
    echoCancellation: flag(s.echoCancellation),
    noiseSuppression: flag(s.noiseSuppression),
    autoGainControl: flag(s.autoGainControl),
  });
  return { stream, warnings, label: track?.label ?? '' };
}

export async function listInputs(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
}
