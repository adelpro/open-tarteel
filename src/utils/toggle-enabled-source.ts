import type { LinkSource } from '@/types';

/**
 * Turns one provider on or off. The last enabled provider stays enabled:
 * with none left the catalog has nothing to show, and the switch that emptied
 * it is the only thing the user could look at.
 */
export const toggleEnabledSource = (
  current: LinkSource[],
  source: LinkSource
): LinkSource[] => {
  if (!current.includes(source)) return [...current, source];
  if (current.length <= 1) return current;
  return current.filter((value) => value !== source);
};
