/** Minimal Server-Sent Events reader for provider responses (no dependency). */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncIterable<{ event: string; data: string }> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (data.length) yield { event, data: data.join('\n') };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** Provider HTTP error with a short, key-free message. */
export class ProviderError extends Error {
  readonly status: number;
  constructor(provider: string, status: number, detail: string) {
    super(`${provider} returned HTTP ${status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    this.status = status;
  }
}

export async function errorDetail(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } | string; message?: string };
    return typeof j.error === 'string' ? j.error : (j.error?.message ?? j.message ?? '');
  } catch {
    return '';
  }
}
