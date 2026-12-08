import type { IntlShape } from 'react-intl';

import type { Moshaf, RecitationStyle } from '@/types';
import { getRiwayaKeyFromValue } from '@/utils/get-riwaya-from-mushaf';

type FormatMessage = IntlShape['formatMessage'];

const GENUINE_STYLES: Readonly<Record<string, RecitationStyle>> = {
  murattal: 'murattal',
  mujawwad: 'mujawwad',
  muallim: 'muallim',
};

const TARIQ_LABELS: Readonly<
  Record<string, { id: string; defaultMessage: string }>
> = {
  azraq: { id: 'tariq.azraq', defaultMessage: 'al-Azraq' },
  asbahani: { id: 'tariq.asbahani', defaultMessage: 'al-Asbahani' },
  abu_nashit: { id: 'tariq.abu_nashit', defaultMessage: 'Abu Nashit' },
};

const STYLE_LABELS: Readonly<
  Record<RecitationStyle, { id: string; defaultMessage: string }>
> = {
  murattal: { id: 'style.murattal', defaultMessage: 'Murattal' },
  mujawwad: { id: 'style.mujawwad', defaultMessage: 'Mujawwad' },
  muallim: { id: 'style.muallim', defaultMessage: 'Muallim' },
};

/**
 * Normalize upstream style labels into the three genuine Qur'anic recitation
 * styles (`murattal`, `mujawwad`, `muallim`), dropping editorial tags such as
 * `featured`, `archival`, or `Kids repeat`.
 */
export function normalizeRecitationStyle(
  raw?: string | null
): RecitationStyle | undefined {
  if (!raw) return undefined;
  return GENUINE_STYLES[raw.trim().toLowerCase()];
}

/**
 * Format riwayah plus recitation transmission path (`tariq`) when the upstream
 * catalogue explicitly provides `tariqCode` (e.g. `ورش عن طريق الأزرق`).
 */
export function formatRiwayaWithTariq(
  moshaf: Pick<Moshaf, 'riwaya' | 'tariqCode' | 'tariqName'>,
  formatMessage: FormatMessage
): string {
  const riwayaLabel = formatMessage({
    id: `riwaya.${getRiwayaKeyFromValue(moshaf.riwaya)}`,
  });
  if (!moshaf.tariqCode) return riwayaLabel;

  const knownTariq = TARIQ_LABELS[moshaf.tariqCode];
  const tariqLabel = knownTariq
    ? formatMessage(knownTariq)
    : moshaf.tariqName?.trim();

  if (!tariqLabel) return riwayaLabel;

  return formatMessage(
    {
      id: 'riwaya.withTariq',
      defaultMessage: '{riwaya} ({tariq})',
    },
    { riwaya: riwayaLabel, tariq: tariqLabel }
  );
}

/**
 * Format genuine recitation style (`murattal`, `mujawwad`, `muallim`), returning
 * `null` when absent so non-style editorial tags are never displayed.
 */
export function formatRecitationStyle(
  style: RecitationStyle | undefined,
  formatMessage: FormatMessage
): string | null {
  if (!style) return null;
  return formatMessage(STYLE_LABELS[style]);
}
