import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { IntlProvider } from 'react-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ahkamTagsAtom } from '@/jotai/atom';
import { loadSurahLines } from '@/services/mushaf-lines';
import { getOfflineTiming } from '@/services/offline/database';
import type { AyahData, SurahData } from '@/services/quran-text/types';
import { LinkSource, Riwaya } from '@/types';

import { FollowAlongPanel } from './follow-along-panel';

const text = 'قُلْ هُوَ ٱللَّهُ أَحَدٌ';
const cover = (needle: string, rule: string): [string, number, number] => {
  const start = text.indexOf(needle);
  return [rule, start, start + needle.length];
};

const ayah: AyahData = {
  t: text,
  w: 4,
  b: 0,
  r: [cover('أَحَدٌ', 'ghunnah')],
};

const surah: SurahData = { surah: 112, ayahs: [ayah] };

const fixtures = vi.hoisted(() => ({ surah: null as SurahData | null }));

vi.mock('@/services/quran-text', () => ({
  loadSurah: vi.fn(() => Promise.resolve(fixtures.surah)),
}));

vi.mock('@/services/mushaf-lines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/mushaf-lines')>()),
  loadSurahLines: vi.fn(),
}));

vi.mock('@/services/offline/database', () => ({
  getOfflineTiming: vi.fn(),
}));

beforeEach(() => {
  fixtures.surah = surah;
  vi.mocked(loadSurahLines).mockRejectedValue(new Error('no layout'));
  vi.mocked(getOfflineTiming).mockResolvedValue(null);
});

const renderPanel = (ahkamTags = true) => {
  const store = createStore();
  store.set(ahkamTagsAtom, ahkamTags);
  return render(
    <IntlProvider locale="ar" messages={{}}>
      <Provider store={store}>
        <FollowAlongPanel
          audio={null}
          source={'quran-foundation' as never}
          moshafId="1"
          surah={112}
          riwaya={Riwaya.Hafs}
        />
      </Provider>
    </IntlProvider>
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const stubTimings = (words: number) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        timings: [{ ayah: 1, startMs: 0, endMs: 4000 }],
        words: Array.from({ length: words }, (_, index) => ({
          ayah: 1,
          word: index + 1,
          startMs: index * 800,
          endMs: (index + 1) * 800,
        })),
      }),
    }))
  );

describe('FollowAlongPanel', () => {
  it('renders Warsh text with the Warsh face and the Warsh ahkam key', async () => {
    const warshText = 'اَ۬لصَّلَوٰةَ';
    const lamIndex = warshText.indexOf('ل');
    fixtures.surah = {
      surah: 2,
      ayahs: [
        {
          t: warshText,
          w: 1,
          b: 0,
          r: [['warsh_lam_taghliz', lamIndex, lamIndex + 1]],
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        if (String(input).includes('ayah-map')) {
          return {
            ok: true,
            json: async () => ({ schema: 1, mapping: { '2:1': 1 } }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            timings: [{ ayah: 1, startMs: 0, endMs: 4000 }],
            words: [{ ayah: 1, word: 1, startMs: 0, endMs: 1000 }],
          }),
        };
      })
    );
    const store = createStore();
    store.set(ahkamTagsAtom, true);
    render(
      <IntlProvider locale="ar" messages={{}}>
        <Provider store={store}>
          <FollowAlongPanel
            audio={null}
            source={'mp3quran-v4' as never}
            moshafId="14"
            surah={2}
            riwaya={Riwaya.Warsh}
          />
        </Provider>
      </IntlProvider>
    );

    const line = await screen.findByLabelText('Ayah 1');
    expect(line).toHaveAttribute('data-scripture-font', 'warsh');
    expect(line.textContent).toContain('اَ۬لصَّلَوٰةَ');
    const coloured = [...line.querySelectorAll('span[style]')];
    expect(coloured).toHaveLength(1);
    expect(coloured[0].getAttribute('style')).toContain('--tajweed-lam-raa');

    const key = screen.getByRole('list', { name: 'أحكام التجويد' });
    expect(key.textContent).toContain('نقل وإبدال');
    expect(key.textContent).toContain('تقليل وإمالة');
    expect(key.textContent).toContain('تغليظ وترقيق');
  });

  it('hides the ahkam key for riwayat without an ahkam profile', async () => {
    stubTimings(4);
    const store = createStore();
    store.set(ahkamTagsAtom, true);
    render(
      <IntlProvider locale="ar" messages={{}}>
        <Provider store={store}>
          <FollowAlongPanel
            audio={null}
            source={'mp3quran-v4' as never}
            moshafId="999"
            surah={112}
            riwaya={Riwaya.Qaloon}
          />
        </Provider>
      </IntlProvider>
    );

    await screen.findByLabelText('Ayah 1');
    expect(screen.queryByRole('list', { name: 'أحكام التجويد' })).toBeNull();
  });

  it('shows an explicit fallback for an unmapped provider ayah', async () => {
    fixtures.surah = {
      surah: 2,
      ayahs: [{ t: 'اِ۬لْحَمْدُ لِلهِ', w: 2, b: 0, r: [] }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        if (String(input).includes('ayah-map')) {
          return {
            ok: true,
            json: async () => ({ schema: 1, mapping: { '2:1': 1 } }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            timings: [{ ayah: 2, startMs: 0, endMs: 4000 }],
            words: [1, 2].map((word) => ({
              ayah: 2,
              word,
              startMs: (word - 1) * 1000,
              endMs: word * 1000,
            })),
          }),
        };
      })
    );
    const store = createStore();
    render(
      <IntlProvider locale="ar" messages={{}}>
        <Provider store={store}>
          <FollowAlongPanel
            audio={null}
            source={'mp3quran-v4' as never}
            moshafId="14"
            surah={2}
            riwaya={Riwaya.Warsh}
          />
        </Provider>
      </IntlProvider>
    );
    expect(await screen.findByLabelText('Ayah 1')).toBeTruthy();
  });

  it('renders the printed line across two ayat', async () => {
    fixtures.surah = {
      surah: 2,
      ayahs: [
        {
          t: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ الٓمٓ',
          w: 5,
          b: 4,
          r: [],
        },
        {
          t: 'ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ',
          w: 7,
          b: 0,
          r: [],
        },
      ],
    };
    vi.mocked(loadSurahLines).mockResolvedValue({
      surah: 2,
      lines: [
        {
          page: 2,
          line: 3,
          words: [
            [1, 1],
            [1, 0],
            [2, 1],
            [2, 2],
            [2, 3],
            [2, 0],
          ],
        },
      ],
    });
    stubTimings(8);
    renderPanel();

    const line = await screen.findByLabelText('Line 3');
    expect(line).toHaveAttribute('data-scripture-font', 'digitalkhatt');
    expect(line.textContent).toContain('الٓمٓ');
    expect(line.textContent).not.toContain('بسم');
    expect(line.textContent).toContain('﴾1﴿');
    expect(line.textContent).toContain('﴾2﴿');
  });

  it('falls back to the ayah line when the layout is missing', async () => {
    stubTimings(4);
    renderPanel();

    const line = await screen.findByLabelText('Ayah 1');
    expect(line.textContent).toContain('قُلْ');
  });

  it('renders the ayah line and its colour key', async () => {
    stubTimings(4);
    renderPanel();

    const line = await screen.findByLabelText('Ayah 1');
    expect(line.textContent).toContain('قُلْ');
    expect(line.textContent).toContain('أَحَدٌ');
    expect(screen.getByRole('list', { name: 'أحكام التجويد' })).toBeTruthy();
  });

  it('shows the rule key when the preference is on', async () => {
    stubTimings(4);
    renderPanel(true);

    const key = await screen.findByRole('list', { name: 'أحكام التجويد' });
    // The dataset has a ghunnah on the last word of this ayah.
    expect(key.textContent).toContain('غنة');
  });

  it('leaves the rule key out when the preference is off', async () => {
    stubTimings(4);
    renderPanel(false);

    await screen.findByLabelText('Ayah 1');
    expect(screen.queryByRole('list', { name: 'أحكام التجويد' })).toBeNull();
  });

  it('draws nothing but the line', async () => {
    stubTimings(4);
    const { container } = renderPanel();

    await screen.findByLabelText('Ayah 1');
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('still shows the line when the provider has no word timings', async () => {
    stubTimings(1);
    renderPanel();

    const line = await screen.findByLabelText('Ayah 1');
    expect(line.textContent).toContain('أَحَدٌ');
  });

  it('loads cached offline timings from IndexedDB without fetching /api/timings', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.mocked(getOfflineTiming).mockResolvedValueOnce({
      key: 'mp3quran.v4:14:112',
      source: LinkSource.MP3QURAN_V4,
      moshafId: '14',
      surah: 112,
      timings: [{ ayah: 1, startMs: 0, endMs: 4000 }],
      words: [
        { ayah: 1, word: 1, startMs: 0, endMs: 1000 },
        { ayah: 1, word: 2, startMs: 1000, endMs: 2000 },
        { ayah: 1, word: 3, startMs: 2000, endMs: 3000 },
        { ayah: 1, word: 4, startMs: 3000, endMs: 4000 },
      ],
      cachedAt: 1000,
    });

    renderPanel();

    const line = await screen.findByLabelText('Ayah 1');
    expect(line.textContent).toContain('قُلْ');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('loads printed Warsh lines and applies Warsh precedence on overlapping rules', async () => {
    const word1 = 'اِ۬لْحَمْدُ';
    const word2 = 'اَ۬لرَّحْمَٰنِ';
    fixtures.surah = {
      surah: 1,
      ayahs: [
        {
          t: word1,
          w: 1,
          b: 0,
          r: [
            ['naql', 0, 1],
            ['madd_badal', 0, 1],
          ],
        },
        {
          t: word2,
          w: 1,
          b: 0,
          r: [],
        },
      ],
    };
    vi.mocked(loadSurahLines).mockResolvedValueOnce({
      surah: 1,
      lines: [
        {
          page: 1,
          line: 3,
          words: [
            [1, 1],
            [1, 0],
            [2, 1],
          ],
        },
      ],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        if (String(input).includes('ayah-map')) {
          return {
            ok: true,
            json: async () => ({ schema: 1, mapping: { '1:1': 1, '1:2': 2 } }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            timings: [
              { ayah: 1, startMs: 0, endMs: 1000 },
              { ayah: 2, startMs: 1000, endMs: 2000 },
            ],
            words: [
              { ayah: 1, word: 1, startMs: 0, endMs: 900 },
              { ayah: 2, word: 1, startMs: 1000, endMs: 1900 },
            ],
          }),
        };
      })
    );

    const store = createStore();
    store.set(ahkamTagsAtom, true);
    render(
      <IntlProvider locale="ar" messages={{}}>
        <Provider store={store}>
          <FollowAlongPanel
            audio={null}
            source={'mp3quran.v4' as never}
            moshafId="14"
            surah={1}
            riwaya={Riwaya.Warsh}
          />
        </Provider>
      </IntlProvider>
    );

    const line = await screen.findByLabelText('Line 3');
    expect(loadSurahLines).toHaveBeenCalledWith(1, {
      signal: expect.any(AbortSignal),
      basePath: '/data/mushaf/warsh/lines',
    });
    expect(line).toHaveAttribute('data-single-line', 'true');
    expect(line).toHaveAttribute('data-scripture-font', 'warsh');
    expect(line.textContent).toContain('﴾1﴿');
    expect(line.textContent).toContain(word2);
    const coloured = [...line.querySelectorAll('span[style]')];
    expect(coloured).toHaveLength(1);
    expect(coloured[0].getAttribute('style')).toContain('--tajweed-hamz');
  });
});
