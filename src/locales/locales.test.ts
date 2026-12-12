import { describe, expect, it } from 'vitest';

import ar from './ar.json';
import de from './de.json';
import en from './en.json';

// English is the reference locale: every other locale must translate exactly
// the same keys. A key missing from a locale renders as its raw id (e.g.
// "tahfeez.fromAyah") wherever the call site has no `defaultMessage`.
const reference: Record<string, string> = en;
const locales: [string, Record<string, string>][] = [
  ['ar', ar],
  ['de', de],
];

// Top-level ICU arguments, e.g. "from" and "to" in "Ayah {from} to {to}".
// Nested braces are skipped: plural branches such as `one {Surah}` hold
// translated text, and each language has its own set of plural branches.
const placeholders = (message: string) => {
  const names: string[] = [];
  let depth = 0;
  for (let index = 0; index < message.length; index++) {
    const char = message[index];
    if (char === '{') {
      if (depth === 0) {
        const name = /^\s*(\w+)/.exec(message.slice(index + 1));
        if (name) names.push(name[1]);
      }
      depth++;
    } else if (char === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  return names.sort();
};

describe('locale files', () => {
  describe.each(locales)('%s', (_locale, messages) => {
    it('has no keys missing compared to en', () => {
      const missing = Object.keys(reference).filter(
        (key) => !(key in messages)
      );
      expect(missing).toEqual([]);
    });

    it('has no keys that en does not have', () => {
      const extra = Object.keys(messages).filter((key) => !(key in reference));
      expect(extra).toEqual([]);
    });

    it('keeps the same placeholders as en', () => {
      const mismatched = Object.keys(reference)
        .filter((key) => key in messages)
        .filter(
          (key) =>
            placeholders(reference[key]).join() !==
            placeholders(messages[key]).join()
        );
      expect(mismatched).toEqual([]);
    });
  });
});
