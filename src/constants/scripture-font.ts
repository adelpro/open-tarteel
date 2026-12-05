import { Riwaya } from '@/types';

export type ScriptureFont = 'amiri' | 'digitalkhatt' | 'warsh';

/** How far the highlight runs ahead of the reciter. `0` follows the audio. */
export type WordAnticipationMs = 0 | 500 | 1000;

/**
 * Per-face fit values. The width fit is font-agnostic; these only set the
 * ceiling/floor and the CSS line-height. DigitalKhatt is slightly larger at the
 * same nominal size, so it gets one extra pixel at the top.
 */
export const SCRIPTURE_FONT_METRICS: Readonly<
  Record<ScriptureFont, { maxFontSize: number; minFontSize: number }>
> = {
  amiri: { maxFontSize: 20, minFontSize: 10 },
  digitalkhatt: { maxFontSize: 21, minFontSize: 10 },
  warsh: { maxFontSize: 21, minFontSize: 10 },
};

/** Pick the persisted face for the riwaya being listened to. */
export const fontForRiwaya = (
  riwaya: Riwaya,
  hafsFont: ScriptureFont,
  warshFont: ScriptureFont
): ScriptureFont => {
  if (riwaya === Riwaya.Hafs) return hafsFont;
  if (riwaya === Riwaya.Warsh) return warshFont;
  return 'amiri';
};
