/**
 * Parse the optional `t` query parameter (seconds) for deep-linked playback.
 * Non-numeric, non-finite, empty, or negative values are ignored.
 */
export const parseStartTime = (
  raw: string | null | undefined
): number | undefined => {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return parsed;
};

/**
 * Clamp a requested start time (in seconds) to `[0, duration]`.
 */
export const clampStartTime = (seconds: number, duration: number): number => {
  const nonNegative = Math.max(0, seconds);
  if (!Number.isFinite(duration) || duration <= 0) return nonNegative;
  return Math.min(nonNegative, duration);
};
