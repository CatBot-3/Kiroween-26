// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import cerData from '../../../../lab/cer.json';
import LabPage from './LabPage.tsx';
import { runSim } from './SimPanel.tsx';

afterEach(cleanup);

describe('LabPage', () => {
  it('LP-2: chart has an accessible name and a generated summary; data table has one row per SNR', () => {
    render(<LabPage />);
    const img = screen.getByRole('img', { name: /CER vs SNR chart.*Character error rate against signal-to-noise ratio/ });
    expect(img).toBeTruthy();
    const rows = screen.getByRole('table', { name: /Character error rate \(%\) by SNR/ }).querySelectorAll('tbody tr');
    expect(rows.length).toBe(cerData.conditions[0].points.length);
  });

  it('LP-6: the three explainers are present', () => {
    render(<LabPage />);
    for (const h of ['How a tone is detected', 'How a frame is found', 'Why speech is rejected']) {
      expect(screen.getByRole('heading', { name: h })).toBeTruthy();
    }
  });

  it('LP-4: the simulator decodes clean-ish audio and reports CER', () => {
    const r = runSim({ text: 'HELLO 123 GA', snrDb: 15, phone: true, offset: false, dropouts: false, speech: false, reverb: false });
    expect(r.decoded).toBe('HELLO 123 GA');
    expect(r.cer).toBe(0);
    const bad = runSim({ text: 'HELLO 123 GA', snrDb: -6, phone: true, offset: true, dropouts: true, speech: true, reverb: true });
    expect(bad.cer).toBeGreaterThanOrEqual(0);
  });
});
