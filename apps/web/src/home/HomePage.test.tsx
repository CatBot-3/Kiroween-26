// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HomePage, USE_CASES } from './HomePage.tsx';
import { homeSound } from './sound.tsx';

afterEach(() => {
  cleanup();
  act(() => homeSound.reset());
});

describe('HomePage (site-flow SF-1, SF-5, SF-9)', () => {
  it('has the title and the sections in reading order', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('GhostLine');
    const h2 = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(h2).toEqual(['What is a TTY?', 'Why it still matters', 'What this project is', 'Try this project']);
  });

  it('lists the three use cases with a Try it link each, in order', () => {
    render(<HomePage />);
    const links = screen.getAllByRole('link', { name: /^Try it/ });
    expect(links.map((a) => a.getAttribute('href'))).toEqual(USE_CASES.map((c) => c.href));
    expect(USE_CASES.map((c) => c.href)).toEqual(['/live', '/medium?mode=attendant', '/medium?mode=assistant']);
  });

  it('offers both paths in section 3 and shows no phone number', () => {
    const { container } = render(<HomePage />);
    expect(screen.getByRole('link', { name: 'Answer a TTY call by voice' }).getAttribute('href')).toBe('/live');
    expect(screen.getByRole('link', { name: 'Let an AI answer' }).getAttribute('href')).toBe('/medium?mode=attendant');
    expect(container.textContent).toContain('A phone number for TTY users is planned; it is not live yet.');
    expect(container.textContent).not.toMatch(/\d{3}[-. ]\d{3}[-. ]\d{4}/);
  });

  it('without WebGL the simulator falls back as T3-4.1 says (SF-6.6)', async () => {
    render(<HomePage />);
    expect((await screen.findByText(/needs WebGL/)).querySelector('a')?.getAttribute('href')).toBe('/tty');
    expect(screen.getByRole('button', { name: 'Simulate incoming call' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /type the replies/ })).toBeNull();
    expect(screen.getByRole('group', { name: 'Status lights' }).textContent).toMatch(/Power off/);
  });

  it('starts with sound off; the toggle shows its state', () => {
    render(<HomePage />);
    const t = screen.getByRole('button', { name: 'Sound on' });
    expect(t.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(t);
    expect(t.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('home sound choice (SF-2.5)', () => {
  it('a visitor action turns sound on only while the toggle is untouched', () => {
    expect(homeSound.on).toBe(false);
    homeSound.request();
    expect(homeSound.on).toBe(true);
    homeSound.toggle();
    expect(homeSound.on).toBe(false);
    homeSound.request();
    expect(homeSound.on).toBe(false);
    homeSound.toggle();
    expect(homeSound.on).toBe(true);
  });
});
