import type { Language } from '@/constants/language';
import type { Moshaf, Playlist, Reciter } from '@/types';
import { LinkSource, Riwaya } from '@/types';
import { normalizeRecitationStyle } from '@/utils/recitation-meta';

import { isMp3QuranV4Enabled } from './flags';
import type { Mp3QuranV4List, Mp3QuranV4Recitation } from './mp3quran-v4.types';
import type { ReciterSource } from './reciter-source';
import { retryFetch } from './shared-fetch';

const DEFAULT_BASE = 'https://api.mp3quran.net/v4';

const getBase = (): string => process.env.MP3QURAN_V4_BASE_URL || DEFAULT_BASE;

const getLocale = (lang: Language): string => lang;

const RIWAYA_CODES: Record<string, keyof typeof Riwaya> = {
  hafs_an_asim: 'Hafs',
  warsh_an_nafi: 'Warsh',
  qalun_an_nafi: 'Qaloon',
  khalaf_an_hamzah: 'Khalaf',
  khallad_an_hamzah: 'Khalaf',
  idris_an_khalaf_al_ashir: 'Khalaf',
  ishaq_an_khalaf_al_ashir: 'Khalaf',
  bazzi_an_ibn_kathir: 'AlBazzi',
  qunbul_an_ibn_kathir: 'AlBazzi',
  susi_an_abu_amr: 'AlSoosi',
  duri_an_kisai: 'AlDooriKisai',
  abu_al_harith_an_kisai: 'AlDooriKisai',
  duri_an_abu_amr: 'AlDooriAbuAmr',
  shubah_an_asim: 'Shuaba',
  ibn_dhakwan_an_ibn_amir: 'IbnZakwan',
  hisham_an_ibn_amir: 'Hisham',
  ibn_jammaz_an_abu_jafar: 'IbnJammaz',
  ibn_wardan_an_abu_jafar: 'IbnJammaz',
  rawh_an_yaqub: 'Yaqoub',
  ruways_an_yaqub: 'Yaqoub',
};

const QIRAAH_FALLBACK_CODES: Record<string, keyof typeof Riwaya> = {
  asim: 'Hafs',
  nafi: 'Warsh',
  ibn_kathir: 'AlBazzi',
  abu_amr: 'AlDooriAbuAmr',
  ibn_amir: 'IbnZakwan',
  hamzah: 'Khalaf',
  kisai: 'AlDooriKisai',
  abu_jafar: 'IbnJammaz',
  yaqub: 'Yaqoub',
};

const resolveRiwaya = (code?: string, qiraahs?: string[]): Riwaya => {
  const key =
    (code ? RIWAYA_CODES[code] : undefined) ??
    (qiraahs?.[0] ? QIRAAH_FALLBACK_CODES[qiraahs[0]] : undefined);
  return key ? Riwaya[key] : Riwaya.Hafs;
};

const fetchAll = async <T>(path: string, lang: Language): Promise<T[]> => {
  const base = getBase();
  let url: string | undefined =
    `${base}${path}?locale=${getLocale(lang)}&all=true`;
  const items: T[] = [];

  while (url) {
    const response = await retryFetch(url);
    const body: Mp3QuranV4List<T> = await response.json();
    if (!Array.isArray(body.data)) {
      throw new Error('Unexpected MP3Quran v4 response');
    }
    items.push(...body.data);
    url = body.links?.next
      ? new URL(body.links.next, base).toString()
      : undefined;
  }

  return items;
};

export const Mp3QuranV4Adapter = {
  source: LinkSource.MP3QURAN_V4,

  async getReciters(lang: Language): Promise<Reciter[]> {
    if (!isMp3QuranV4Enabled()) return [];

    const recitations = await fetchAll<Mp3QuranV4Recitation>(
      '/recitations',
      lang
    );

    return recitations.map((recitation) => {
      const riwayah = recitation.riwayahs[0];
      const style = normalizeRecitationStyle(recitation.style);
      const moshaf: Moshaf = {
        id: String(recitation.id),
        name: riwayah?.name ?? recitation.title ?? recitation.style,
        riwaya: resolveRiwaya(riwayah?.code, recitation.qiraahs),
        server: recitation.audio.base,
        surah_total: String(recitation.coverage.surahs.length),
        surahIds: recitation.coverage.surahs.join(','),
        recitationCode: recitation.code,
        hasTimings: recitation.has_ayah_timings,
        ...(recitation.tariq?.code
          ? {
              tariqCode: recitation.tariq.code,
              tariqName: recitation.tariq.name,
            }
          : {}),
        ...(style ? { style } : {}),
        ...(recitation.audio.files?.original
          ? { audioFilePattern: recitation.audio.files.original }
          : {}),
        playlist: [],
      };

      return {
        id: `${LinkSource.MP3QURAN_V4}-${recitation.reciter.code}`,
        name: recitation.reciter.name,
        source: LinkSource.MP3QURAN_V4,
        moshaf,
      } satisfies Reciter;
    });
  },

  async getPlaylist(moshaf: Moshaf): Promise<Playlist> {
    const ids = moshaf.surahIds?.split(',').filter(Boolean) ?? [];
    const pattern = moshaf.audioFilePattern ?? '{surah:03d}.mp3';
    return ids.map((id) => {
      const file = pattern.replace('{surah:03d}', id.padStart(3, '0'));
      return {
        surahId: id,
        link: `${moshaf.server}${file}`,
      };
    });
  },
} satisfies ReciterSource;
