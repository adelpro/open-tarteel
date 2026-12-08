import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { IntlProvider } from 'react-intl';
import { describe, expect, it, vi } from 'vitest';

import arMessages from '@/locales/ar.json';
import { LinkSource, type Reciter, Riwaya } from '@/types';
import { normalizeRecitationStyle } from '@/utils/recitation-meta';

import ReciterSelector from './reciter-selector';

vi.mock('@/hooks/use-favorites', () => ({
  useFavorites: () => ({
    favoriteReciters: [],
    toggleFavorite: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-offline-download', () => ({
  useOfflineDownload: () => ({
    isAllCached: () => false,
  }),
}));

vi.mock('@/utils/share', () => ({
  useShareReciter: () => ({
    shareReciter: vi.fn(),
  }),
}));

vi.mock('./reciter-selector-dialog', () => ({
  default: () => null,
}));

const renderSelector = (reciter: Reciter) =>
  render(
    <Provider store={createStore()}>
      <IntlProvider locale="ar" messages={arMessages}>
        <ReciterSelector initialReciter={reciter} />
      </IntlProvider>
    </Provider>
  );

describe('ReciterSelector', () => {
  it('renders verbatim Warsh al-Azraq tariq path and genuine style', () => {
    renderSelector({
      id: 'mp3quran.v4-muhammad-iraoui',
      name: 'محمد الأيراوي',
      source: LinkSource.MP3QURAN_V4,
      moshaf: {
        id: '99',
        name: 'وَرْش عَن نَافِع',
        riwaya: Riwaya.Warsh,
        tariqCode: 'azraq',
        tariqName: 'الأَزْرَق',
        style: 'murattal',
        server: 'https://cdn.mp3quran.net/audio/muhammad-iraoui/r1/',
        surah_total: '111',
        playlist: [],
      },
    });

    expect(screen.getByText('ورش عن طريق الأزرق')).toBeInTheDocument();
    expect(screen.getByText('وَرْش عَن نَافِع · مرتل')).toBeInTheDocument();
  });

  it('omits style labels when style is editorial or non-genuine', () => {
    renderSelector({
      id: 'mp3quran.v4-muhammad-minshawi',
      name: 'محمد صديق المنشاوي',
      source: LinkSource.MP3QURAN_V4,
      moshaf: {
        id: '311',
        name: 'حفص عن عاصم',
        riwaya: Riwaya.Hafs,
        style: normalizeRecitationStyle('archival'),
        server: 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r4/',
        surah_total: '114',
        playlist: [],
      },
    });

    expect(screen.getByText('حفص')).toBeInTheDocument();
    expect(screen.getByText('حفص عن عاصم')).toBeInTheDocument();
    expect(screen.queryByText(/archival|featured|مرتل|مجود|معلم/)).toBeNull();
  });
});
