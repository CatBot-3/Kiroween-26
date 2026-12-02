export interface Support {
  secure: boolean;
  getUserMedia: boolean;
  audioWorklet: boolean;
  safari: boolean;
}

export function detectSupport(): Support {
  const w = globalThis as unknown as Window & typeof globalThis;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return {
    secure: w.isSecureContext ?? false,
    getUserMedia: typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
    audioWorklet: typeof w.AudioWorkletNode !== 'undefined',
    // Safari's UA has "Safari" but not Chrome/Chromium/Edge/Firefox tokens.
    safari: /Safari\//.test(ua) && !/(Chrome|Chromium|CriOS|Edg|Firefox|FxiOS|Android)\//.test(ua),
  };
}

/** Problems that stop live audio, each with what to do next (LA-4.3). Empty when usable. */
export function supportProblems(s: Support, needMic = true): string[] {
  const out: string[] = [];
  if (!s.audioWorklet) out.push('This browser has no AudioWorklet, which GhostLine needs to decode live audio. Use a current Chrome or Firefox.');
  if (needMic && !s.secure) out.push('The microphone only works on a secure (https://) page. Open GhostLine through its https:// address.');
  else if (needMic && !s.getUserMedia) out.push('This browser does not allow microphone access (no getUserMedia). Use a current Chrome or Firefox.');
  return out;
}
