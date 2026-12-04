import { describe, expect, it } from 'vitest';
import {
  BODY, CUP, HANDSET, KB_WELL, KEY, KEYS, POSES, PRINTER, PHONE, VFD, PANEL_PARTS, cupClearance, cupInnerR, keyForChar, transferPose,
} from './layout.ts';
import { TTY_CHARSET } from '@ghostline/modem';

describe('reference layout (tty-3d T3-1.1)', () => {
  it('matches the reference size: 254 x 241 x 76 mm', () => {
    expect(BODY.width).toBe(254);
    expect(BODY.depth).toBe(241);
    expect(BODY.height).toBe(76);
    expect(CUP.rimY).toBe(BODY.height);
  });

  it('has 50 keys in 5 rows with SK and GA beside the space bar', () => {
    expect(KEYS).toHaveLength(50);
    expect(new Set(KEYS.map((k) => k.row)).size).toBe(5);
    const bottom = KEYS.filter((k) => k.row === 4).map((k) => k.id);
    expect(bottom).toEqual(['SK', 'SPACE', 'GA']);
    expect(new Set(KEYS.map((k) => k.id)).size).toBe(50);
  });

  it('keys do not overlap and stay inside the key well', () => {
    const half = (k: (typeof KEYS)[number]) => ((k.units - 1) * KEY.pitch + KEY.base) / 2;
    for (const a of KEYS) {
      expect(a.x - half(a)).toBeGreaterThanOrEqual(-KB_WELL.halfW);
      expect(a.x + half(a)).toBeLessThanOrEqual(KB_WELL.halfW);
      expect(a.z - KEY.base / 2).toBeGreaterThanOrEqual(KB_WELL.back);
      expect(a.z + KEY.base / 2).toBeLessThanOrEqual(KB_WELL.front);
      for (const b of KEYS) {
        if (a === b || a.row !== b.row) continue;
        expect(Math.abs(a.x - b.x) - half(a) - half(b), `${a.id}/${b.id}`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('every TTY character has a key', () => {
    for (const ch of TTY_CHARSET) {
      if (ch === '\u0007' || ch === '\u0000' || ch === '\r') continue;
      expect(keyForChar(ch), JSON.stringify(ch)).not.toBeNull();
    }
    expect(keyForChar('?')).toEqual({ id: '.', shift: true });
    expect(keyForChar('a')).toEqual({ id: 'A', shift: false });
  });

  it('the 20-character display fits in its window', () => {
    const active = VFD.chars * VFD.cellDots * VFD.dotPitch;
    expect(active).toBeLessThan(PANEL_PARTS.vfdWindow.w - 8);
    expect(7 * VFD.dotPitch).toBeCloseTo(6, 5);
  });

  it('cups, printer and handset fit together', () => {
    // Cups do not touch the printer or leave the body.
    expect(CUP.x - CUP.baseR).toBeGreaterThan(PRINTER.halfW);
    expect(CUP.x + CUP.baseR).toBeLessThan(BODY.halfW);
    // The handset's caps line up with the cups and fit their openings.
    expect(HANDSET.capSpacing / 2).toBe(CUP.x);
    expect(HANDSET.capR).toBeLessThan(cupInnerR(CUP.ledgeY));
    expect(HANDSET.capR).toBeGreaterThan(CUP.wellR);
    // 58 mm paper fits the printer.
    expect(PRINTER.paperW).toBeLessThan(PRINTER.halfW * 2 - 6);
    // The phone's cradle pads match the cap spacing.
    expect(POSES.phone.y).toBe(PHONE.cradleY + PHONE.padH);
  });

  it('cup clearance is negative inside a cup and the true distance outside it', () => {
    expect(cupClearance(30, 70)).toBeLessThan(0);
    expect(cupClearance(0, 60)).toBeLessThan(0);
    expect(cupClearance(0, 86)).toBeCloseTo(10, 5);
    expect(cupClearance(51, 55)).toBeCloseTo(10.3, 0);
    expect(cupClearance(43.1, 81.4)).toBeGreaterThan(6);
  });

  it('the transfer lifts straight up and lowers straight down', () => {
    const a = transferPose(0);
    const b = transferPose(1);
    expect(a).toEqual(POSES.phone);
    expect(b.x).toBeCloseTo(POSES.cups.x);
    expect(b.y).toBeCloseTo(POSES.cups.y);
    expect(transferPose(0.1).x).toBe(POSES.phone.x);
    expect(transferPose(0.9).x).toBe(POSES.cups.x);
    expect(transferPose(0.9).yaw).toBe(POSES.cups.yaw);
  });
});
