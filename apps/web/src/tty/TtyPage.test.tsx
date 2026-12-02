// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import TtyPage from './TtyPage.tsx';

afterEach(cleanup);

describe('TtyPage', () => {
  it('has the device controls with accessible names', () => {
    render(<TtyPage />);
    expect(screen.getByRole('button', { name: 'Simulate incoming call' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'TTY keyboard' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'GA, go ahead' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Status lights' }).textContent).toMatch(/Power off/);
  });

  it('keys are disabled until the TTY is on; the letters/figures toggle switches pages', () => {
    render(<TtyPage />);
    expect((screen.getByRole('button', { name: 'Q' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '123' }));
    expect(screen.getByRole('button', { name: '1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Q' })).toBeNull();
  });
});
