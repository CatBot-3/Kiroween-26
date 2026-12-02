import { describe, expect, it } from 'vitest';
import { TurnTracker, endToken } from './turns.ts';

const feed = (tr: TurnTracker, text: string, t0 = 0, dt = 0.15) => {
  let t = t0;
  for (const c of text) {
    tr.addIncoming(c, t);
    t += dt;
  }
  return t;
};

describe('endToken', () => {
  it('finds GA, SK and GA OR SK as whole words only', () => {
    expect(endToken('HELLO GA')).toBe('GA');
    expect(endToken('GA')).toBe('GA');
    expect(endToken('BYE SK ')).toBe('SK');
    expect(endToken('OK GA OR SK')).toBe('GA OR SK');
    expect(endToken('THE GAS')).toBeNull();
    expect(endToken('MEGA')).toBeNull();
  });
});

describe('TurnTracker', () => {
  it('closes a turn on GA after it settles', () => {
    const tr = new TurnTracker();
    const t = feed(tr, 'HELLO GA');
    expect(tr.turns[0].open).toBe(true);
    tr.tick(t + 1.1);
    expect(tr.turns[0]).toMatchObject({ who: 'them', text: 'HELLO GA', open: false, end: 'GA' });
  });

  it('does not close on GAS', () => {
    const tr = new TurnTracker();
    const t = feed(tr, 'THE GAS IS ON');
    tr.tick(t + 2);
    expect(tr.turns).toHaveLength(1);
    expect(tr.turns[0].open).toBe(true);
  });

  it('a new word after "GA " starts the next turn', () => {
    const tr = new TurnTracker();
    feed(tr, 'HI GA OK');
    expect(tr.turns.map((x) => x.text)).toEqual(['HI GA', 'OK']);
  });

  it('closes on GA followed by a newline at once', () => {
    const tr = new TurnTracker();
    feed(tr, 'HI GA\n');
    expect(tr.turns[0].open).toBe(false);
  });

  it('outgoing text makes a "us" turn and closes the open incoming turn', () => {
    const tr = new TurnTracker();
    feed(tr, 'CAN YOU HELP');
    tr.addOutgoing('YES GA', 5);
    expect(tr.turns.map((x) => [x.who, x.open, x.end])).toEqual([
      ['them', false, 'interrupted'],
      ['us', false, 'GA'],
    ]);
  });

  it('keystroke mode builds one "us" turn; incoming text closes it', () => {
    const tr = new TurnTracker();
    let t = 0;
    for (const c of 'HI GA') tr.appendOutgoing(c, (t += 0.2));
    expect(tr.turns).toHaveLength(1);
    expect(tr.turns[0]).toMatchObject({ who: 'us', text: 'HI GA', open: true });
    tr.addIncoming('O', t + 2);
    expect(tr.turns.map((x) => [x.who, x.open])).toEqual([
      ['us', false],
      ['them', true],
    ]);
  });

  it('optional silence timeout closes a turn without GA', () => {
    const tr = new TurnTracker({ silenceSeconds: 4 });
    const t = feed(tr, 'ARE YOU THERE');
    tr.tick(t + 3);
    expect(tr.turns[0].open).toBe(true);
    tr.tick(t + 4.1);
    expect(tr.turns[0].end).toBe('silence');
  });
});
