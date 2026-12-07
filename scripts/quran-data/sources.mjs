/**
 * Pinned inputs for the follow-along data build.
 *
 * Nothing here may float: no branches, no "latest". A build that cannot match
 * these digests must stop. See docs/follow-along/data-sources.md.
 */

export const SOURCES = [
  {
    id: 'text',
    // The exact copy cpfair annotated against (Tanzil Uthmani v1.0.2).
    url: 'https://github.com/cpfair/quran-tajweed/files/7281388/quran-uthmani.txt',
    sha256: 'abe6447a5d29bb126383ba9120628060cf96dc9ef5b402a506fc251f6ed0b9a2',
    path: 'data/sources/quran-uthmani.txt',
    ayahs: 6236,
  },
  {
    id: 'tajweed',
    url: 'https://cdn.jsdelivr.net/gh/cpfair/quran-tajweed@6689c33bf3d903d1ef75bef62a83750e0a5a7737/output/tajweed.hafs.uthmani-pause-sajdah.json',
    sha256: '151d616ad37a4cc21a80f20d5e1104c5b408375107ddd4d71247dea4c05ebf67',
    path: 'data/sources/tajweed.json',
    ayahs: 6236,
  },
];

export const EXPECTED = {
  ayahs: 6236,
  words: 77878,
  basmalaWords: 448,
  providerWords: 77430,
  // sha256 of every ayah text joined with "\n", in mushaf order
  corpusSha256:
    '379fc74a2312d28a3331b07cadd96843f3871bbcb43c1310275dc8d2ac75ac9e',
  surahsWithBasmala: 112,
};

export const DATA_VERSION = '1.0.2+cpfair.6689c33';
export const OUTPUT_DIR = 'public/data/quran';

/**
 * Printed-line layout from the Quran Foundation content API (the same endpoint
 * open-quran-view uses). Generated once by `yarn data:fetch:layout`; the digest
 * is pinned here so an accidental edit or a changed API stops the build.
 */
export const LAYOUT = {
  id: 'mushaf-layout',
  api: 'https://api.quran.com/api/v4',
  path: 'data/sources/mushaf-layout.json',
  sha256: 'ebe81525b187e0cc53ac3e6d91785bd694e7b4b678da43685c2d379bbf5e4599',
};

export const EXPECTED_LAYOUT = {
  pages: 604,
  lines: 8820,
  ayahs: 6236,
  words: 77429,
  markers: 6236,
};

export const LAYOUT_OUTPUT_DIR = 'public/data/mushaf/lines';

/**
 * QUD phonemizer normalized King Fahd Warsh word corpus: 6,214 verses and
 * 77,425 words, with no basmala inside ayah 1. Fetched by
 * `yarn data:fetch:warsh`; the digest is pinned so an edit stops the build.
 */
export const WARSH_TEXT = {
  id: 'warsh-text',
  url: 'https://api.github.com/repos/QUD-Technologies/quranic-phonemizer/git/blobs/bf2da89a116deed3caf32b8a62f085b1252e945d',
  sha256: 'c65267308a52de126376c0fa9a3e1e04532e090c7eb578cc3d78c074f4b4302d',
  path: 'data/sources/warsh-text.json',
};

export const WARSH_TAJWEED = {
  id: 'warsh-tajweed',
  path: 'data/sources/warsh-tajweed.json',
  sha256: '52af8dd130d4ea90e6c2a4f34a1cc9cea6d826b93de008f291ddbdbc1a71846f',
  phonemizer: '3.0.5',
  tariq: 'al-azraq',
  canonDigest: 'cfd0519a9e2f1d4a190a84ea7f83709b',
  license: 'MIT',
};

export const EXPECTED_WARSH = {
  verses: 6214,
  words: 77425,
  mapKeys: 6214,
  basmalaWords: 0,
  annotatedVerses: 6136,
  annotations: 50083,
  blocked: 0,
  allowedRules: [
    'ghunnah_mushaddadah',
    'ibdal_hamza',
    'idgham_bi_ghunnah',
    'idgham_bila_ghunnah',
    'idgham_mutajanisayn_kamil',
    'idgham_mutajanisayn_naqis',
    'idgham_mutaqaribayn',
    'idgham_shafawi',
    'ikhfaa',
    'ikhfaa_shafawi',
    'imala',
    'iqlab',
    'ishmam',
    'madd_arid_lissukun',
    'madd_badal',
    'madd_lazim',
    'madd_leen',
    'madd_leen_mahmuz',
    'madd_mim_al_jam',
    'madd_munfasil',
    'madd_muttasil',
    'madd_silah',
    'madd_yaa_zawaid',
    'naql',
    'qalqala_akbar',
    'qalqala_kubra',
    'qalqala_sughra',
    'taqlil',
    'tashil',
    'warsh_lam_taghliz',
    'warsh_raa_tarqeeq',
  ],
};

export const WARSH_FONT = {
  path: 'public/fonts/kfgqpc-warsh.ttf',
  sha256: '57e48b5ac7bd7c17fb1f727853376dc9fd01e49d7cfad4dc851981991159cca1',
};

export const WARSH_EULA = {
  path: 'public/fonts/KFGQPC-WARSH-EULA.txt',
  sha256: 'fab9ab52b630bc37eeda7ff3754fe2f427c1d768a092e66c14026a74e616f0db',
};

export const WARSH_OUTPUT_DIR = 'public/data/quran/warsh';
