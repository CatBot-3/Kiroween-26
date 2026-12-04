// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import DevicePage from './DevicePage.tsx';
import { PARTS } from './parts.ts';

afterEach(cleanup);

describe('DevicePage without WebGL (tty-3d T3-4.1, T3-2)', () => {
  it('explains the device in text and keeps the call controls', () => {
    render(<DevicePage />);
    expect(screen.getByRole('heading', { name: 'What a TTY looks like' })).toBeTruthy();
    expect(screen.getByText(/needs WebGL/)).toBeTruthy();
    for (const p of PARTS) expect(screen.getByText(p.text)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Simulate incoming call' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Device sounds' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Status lights' }).textContent).toMatch(/Power off/);
  });

  it('power and sounds are toggle buttons with their state exposed', () => {
    render(<DevicePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(screen.getByRole('button', { name: 'Turn off' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Status lights' }).textContent).toMatch(/Power on/);
    fireEvent.click(screen.getByRole('button', { name: 'Device sounds' }));
    expect(screen.getByRole('button', { name: 'Device sounds' }).getAttribute('aria-pressed')).toBe('false');
  });
});
