import { createStore } from 'jotai';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const storedReciter = {
  id: 'mp3quran.net-1',
  name: 'Ibrahim Al-Akdar',
  source: 'mp3quran.net',
  moshaf: {
    id: '1',
    name: 'Hafs',
    riwaya: 'حفص',
    server: 'https://cdn.mp3quran.net/audio/ibrahim-akhdar/r1/',
    surah_total: '1',
    surahIds: '1',
    playlist: [{ surahId: '1', link: 'https://cdn.example/001.mp3' }],
  },
};

describe('selectedReciterAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('reads the stored reciter on the first read', async () => {
    localStorage.setItem('selected-reciter', JSON.stringify(storedReciter));
    const { selectedReciterAtom } = await import('./atom');

    expect(createStore().get(selectedReciterAtom)).toEqual(storedReciter);
  });

  it('falls back to null for corrupt storage', async () => {
    localStorage.setItem('selected-reciter', '{oops');
    const { selectedReciterAtom } = await import('./atom');

    expect(createStore().get(selectedReciterAtom)).toBeNull();
  });

  it('drops a stored value that is missing required fields', async () => {
    localStorage.setItem(
      'selected-reciter',
      JSON.stringify({ id: 'mp3quran.net-1', name: 'Broken' })
    );
    const { selectedReciterAtom } = await import('./atom');

    expect(createStore().get(selectedReciterAtom)).toBeNull();
  });
});

describe('currentTimeAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('starts at zero even when a stored position exists', async () => {
    localStorage.setItem('current-time', '42');
    const { currentTimeAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(currentTimeAtom, () => {});

    expect(store.get(currentTimeAtom)).toBe(0);
    unsubscribe();
  });

  it('does not write the position back to storage', async () => {
    localStorage.setItem('current-time', '42');
    const { currentTimeAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(currentTimeAtom, () => {});

    store.set(currentTimeAtom, 12);

    expect(localStorage.getItem('current-time')).toBe('42');
    unsubscribe();
  });
});

describe('reciterListPinnedAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('hydrates the pinned preference from storage', async () => {
    localStorage.setItem('reciters-list-pinned', 'true');
    const { reciterListPinnedAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(reciterListPinnedAtom, () => {});

    expect(store.get(reciterListPinnedAtom)).toBe(true);
    unsubscribe();
  });

  it('writes the preference when toggled', async () => {
    const { reciterListPinnedAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(reciterListPinnedAtom, () => {});

    store.set(reciterListPinnedAtom, true);

    expect(localStorage.getItem('reciters-list-pinned')).toBe('true');
    unsubscribe();
  });
});

describe('scriptureFontAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('defaults to DigitalKhatt', async () => {
    const { scriptureFontAtom } = await import('./atom');

    expect(createStore().get(scriptureFontAtom)).toBe('digitalkhatt');
  });

  it('hydrates the stored face on the first read', async () => {
    localStorage.setItem('scripture-font', JSON.stringify('amiri'));
    const { scriptureFontAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(scriptureFontAtom, () => {});

    expect(store.get(scriptureFontAtom)).toBe('amiri');
    unsubscribe();
  });

  it('writes the chosen face to storage', async () => {
    const { scriptureFontAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(scriptureFontAtom, () => {});

    store.set(scriptureFontAtom, 'amiri');

    expect(localStorage.getItem('scripture-font')).toBe('"amiri"');
    unsubscribe();
  });

  it('ignores a stored value that is not a known face', async () => {
    localStorage.setItem('scripture-font', JSON.stringify('comic'));
    const { scriptureFontAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(scriptureFontAtom, () => {});

    expect(store.get(scriptureFontAtom)).toBe('digitalkhatt');
    unsubscribe();
  });
});

describe('wordAnticipationAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('defaults to half a second', async () => {
    const { wordAnticipationAtom } = await import('./atom');

    expect(createStore().get(wordAnticipationAtom)).toBe(500);
  });

  it('persists a chosen lead', async () => {
    const { wordAnticipationAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(wordAnticipationAtom, () => {});

    store.set(wordAnticipationAtom, 500);

    expect(localStorage.getItem('word-anticipation')).toBe('500');
    unsubscribe();
  });

  it('falls back to half a second for an unknown lead', async () => {
    localStorage.setItem('word-anticipation', '250');
    const { wordAnticipationAtom } = await import('./atom');
    const store = createStore();
    const unsubscribe = store.sub(wordAnticipationAtom, () => {});

    expect(store.get(wordAnticipationAtom)).toBe(500);
    unsubscribe();
  });
});

describe('enabledSourcesAtom', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('defaults to the two word-timing providers', async () => {
    const { enabledSourcesAtom } = await import('./atom');

    expect(createStore().get(enabledSourcesAtom)).toEqual([
      'quran.foundation',
      'mp3quran.v4',
    ]);
  });
});
