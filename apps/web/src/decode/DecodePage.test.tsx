// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeText } from '@ghostline/modem';
import { decodeInChunks } from './decodeChunks.ts';
import { DecodePage } from './DecodePage.tsx';

afterEach(cleanup);

const syncDecode = async (s: Float32Array, fs: number, p: (f: number) => void) => decodeInChunks(s, fs, p);

function pick(container: HTMLElement, name = 'call.wav') {
  const input = container.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'audio/wav' });
  // jsdom File lacks arrayBuffer in some versions
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(3) });
  fireEvent.change(input, { target: { files: [file] } });
}

describe('DecodePage', () => {
  it('RD-3: shows the empty state for a file with no TTY tones', async () => {
    const { container } = render(
      <DecodePage loadAudio={async () => ({ sampleRate: 8000, samples: new Float32Array(8000 * 2) })} decode={syncDecode} />,
    );
    pick(container);
    expect(await screen.findByRole('heading', { name: 'No TTY tones found in this file.' })).toBeTruthy();
    expect(screen.getByText(/Check that it is a recording of a TTY call/)).toBeTruthy();
  });

  it('RD-3.2: unreadable file explains formats', async () => {
    const { AudioFormatError } = await import('./audioFile.ts');
    const { container } = render(
      <DecodePage
        loadAudio={async () => {
          throw new AudioFormatError('This file could not be read as audio.');
        }}
        decode={syncDecode}
      />,
    );
    pick(container, 'notes.pdf');
    expect((await screen.findAllByText(/Supported formats: WAV, MP3/)).length).toBeGreaterThan(0);
  });

  it('RD-5/RD-7: transcript is a list with times; raw view shows shifts; RD-4: no network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const xhr = vi.fn();
    vi.stubGlobal('XMLHttpRequest', xhr);
    const samples = encodeText('HI 42 GA', { sampleRate: 8000 });
    const { container } = render(<DecodePage loadAudio={async () => ({ sampleRate: 8000, samples })} decode={syncDecode} />);
    pick(container);
    const list = await screen.findByRole('list', { name: 'Transcript lines' });
    expect(list.querySelectorAll('li')).toHaveLength(1);
    expect(list.textContent).toContain('0:00');
    expect(list.textContent).toContain('HI 42 GA');
    expect(screen.getAllByRole('status').some((s) => /Decoded call\.wav: 8 characters/.test(s.textContent ?? ''))).toBe(true);
    fireEvent.click(screen.getByLabelText(/Raw/));
    await waitFor(() => expect(list.textContent).toContain('FIGS'));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('RD-5: controls have accessible names', () => {
    render(<DecodePage loadAudio={async () => ({ sampleRate: 8000, samples: new Float32Array(1) })} decode={syncDecode} />);
    expect(screen.getByLabelText(/Choose a file/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hello (clean)' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Sample recordings' })).toBeTruthy();
  });
});
