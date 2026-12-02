import { TTY_CHARSET } from './tables.ts';

/** Replacements applied before decomposition. Output must be TTY characters (or further mappable ones). */
const TRANSLITERATE: Record<string, string> = {
  '\t': ' ',
  '\u00a0': ' ', // no-break space
  '\u2018': "'",
  '\u2019': "'",
  '\u201a': "'",
  '\u2032': "'",
  '`': "'",
  '\u00b4': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u201e': '"',
  '\u2033': '"',
  '\u00ab': '"',
  '\u00bb': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u2026': '...',
  '\u00df': 'SS',
  '\u1e9e': 'SS',
  '\u00e6': 'AE',
  '\u00c6': 'AE',
  '\u0153': 'OE',
  '\u0152': 'OE',
  '\u00f8': 'O',
  '\u00d8': 'O',
  '\u0142': 'L',
  '\u0141': 'L',
  '\u0111': 'D',
  '\u0110': 'D',
  '\u00f0': 'D',
  '\u00d0': 'D',
  '\u00fe': 'TH',
  '\u00de': 'TH',
  '\u0131': 'I',
};

const COMBINING = /[\u0300-\u036f]/g;

export interface NormalizeResult {
  /** Uppercase text containing only TTY_CHARSET characters. */
  text: string;
  /** Original characters that had no TTY equivalent, in input order. */
  dropped: string[];
}

/**
 * Turn arbitrary text into what a TTY can carry: uppercase, transliterated, line
 * breaks as '\n'. Characters with no equivalent are dropped and reported so the
 * UI can show them. Idempotent.
 */
export function normalizeForTty(text: string): NormalizeResult {
  const unified = text.replace(/\r\n?/g, '\n');
  let out = '';
  const dropped: string[] = [];
  for (const original of unified) {
    const mapped = TRANSLITERATE[original] ?? original;
    const base = mapped.normalize('NFD').replace(COMBINING, '').toUpperCase();
    let kept = '';
    let ok = base.length > 0;
    for (const c of base) {
      if (TTY_CHARSET.has(c)) kept += c;
      else {
        ok = false;
        break;
      }
    }
    if (ok) out += kept;
    else dropped.push(original);
  }
  return { text: out, dropped };
}
