import type { RecitationStyle } from '@/types';

const GENUINE_STYLES: Readonly<Record<string, RecitationStyle>> = {
  murattal: 'murattal',
  mujawwad: 'mujawwad',
  muallim: 'muallim',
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
