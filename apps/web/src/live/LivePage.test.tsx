// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SendPreview, TransmitBox } from '../audio/components.tsx';
import LivePage from './LivePage.tsx';

afterEach(cleanup);

describe('LivePage', () => {
  it('LA-4.3: explains what is missing when the browser has no AudioWorklet (jsdom)', () => {
    render(<LivePage />);
    expect(screen.getByText(/no AudioWorklet/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start listening' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('TransmitBox', () => {
  it('LA-7.2: preview shows normalized text and flags dropped characters', () => {
    render(<SendPreview text="Meet @ café 5pm 😀" />);
    expect(screen.getByText('MEET CAFE 5PM', { normalizer: (s) => s.replace(/\s+/g, ' ').trim() })).toBeTruthy();
    expect(screen.getByText(/Will not be sent.*@ 😀/)).toBeTruthy();
  });

  it('LA-7.1/7.3: Enter sends, Shift+Enter does not, GA appends and sends', () => {
    const onSend = vi.fn();
    render(<TransmitBox onSend={onSend} sending={null} />);
    const box = screen.getByLabelText(/Message/);
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenLastCalledWith('hello');
    fireEvent.change(box, { target: { value: 'yes' } });
    fireEvent.click(screen.getByRole('button', { name: /Send with GA/ }));
    expect(onSend).toHaveBeenLastCalledWith('yes GA');
    fireEvent.click(screen.getByRole('button', { name: /Send with SK/ }));
    expect(onSend).toHaveBeenLastCalledWith('SK');
  });
});
