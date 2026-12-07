'use client';

import { useLayoutEffect, useRef } from 'react';

import type { ScriptureFont } from '@/constants/scripture-font';
import type { WordState } from '@/services/follow-along';
import {
  isAhkamGroup,
  ruleGroup,
  TAJWEED_COLORS,
} from '@/services/quran-text/rules';
import { Riwaya } from '@/types';
import { cn } from '@/utils';

import styles from './follow-along.module.css';

export interface QuranLineChar {
  ch: string;
  /** Winning rule id for glyph colour; unmapped values render plain. */
  rule?: string | null;
  /** All covering raw rule ids, for multi-rule active group emphasis. */
  rules?: readonly string[];
}

export interface QuranLineWord {
  id: string | number;
  chars: QuranLineChar[];
  state?: WordState;
  /** When set, the word renders as the ayah marker for this number. */
  markerNumber?: number;
}

export interface QuranLineProps {
  words: QuranLineWord[];
  maxFontSize?: number;
  minFontSize?: number;
  /** Never wrap; the caller is rendering one printed line. */
  singleLine?: boolean;
  /** Scripture face; Amiri by default for other callers. */
  scriptureFont?: ScriptureFont;
  /** Riwaya rule profile used to map raw rule IDs to ahkam colours. */
  riwaya?: Riwaya;
  className?: string;
  ariaLabel?: string;
}

/**
 * The unwrapped width of the words and their gaps.
 *
 * `scrollWidth` is not usable here: on a centered or space-between flex row in
 * RTL, Chromium reports less than the content width, so the fit would choose a
 * size that still wraps. Each word's layout width is stable regardless of how
 * the row is justified. Padding is deliberately excluded: it does not scale
 * with the font size, so the fit compares this against the padded width minus
 * the padding.
 */
export function measureContentWidth(element: HTMLElement): number {
  const style = getComputedStyle(element);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const children = Array.from(element.children) as HTMLElement[];

  if (children.length === 0) return 0;

  const words = children.reduce((total, child) => total + child.offsetWidth, 0);
  return words + gap * (children.length - 1);
}

/** Left and right padding, which stays fixed when the font size changes. */
export function measureContentPadding(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (
    (Number.parseFloat(style.paddingLeft) || 0) +
    (Number.parseFloat(style.paddingRight) || 0)
  );
}

/**
 * One measure, one scale. Measuring at the maximum size and shrinking once by
 * the ratio is two reflows, not the 15 to 30 of a stepping loop, and the line
 * animates every time it changes.
 */
export function fitFontSize(
  contentWidth: number,
  availableWidth: number,
  maxFontSize: number,
  minFontSize: number
): number {
  if (contentWidth <= 0 || availableWidth <= 0) return maxFontSize;
  if (contentWidth <= availableWidth) return maxFontSize;
  const scaled = (maxFontSize * availableWidth) / contentWidth;
  return Math.max(minFontSize, Math.floor(scaled * 2) / 2);
}

/**
 * One printed line: fills the width, shrinks to fit, never wraps. The caller
 * decides each word's state and supplies per-character rules; the component
 * knows nothing about audio, timings or providers.
 */
export function QuranLine({
  words,
  maxFontSize = 21,
  minFontSize = 14,
  singleLine = false,
  scriptureFont = 'amiri',
  riwaya = Riwaya.Hafs,
  className,
  ariaLabel,
}: QuranLineProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const apply = () => {
      element.style.fontSize = `${maxFontSize}px`;
      const padding = measureContentPadding(element);
      const available = element.clientWidth - padding - 2;
      const content = measureContentWidth(element);
      const size = fitFontSize(
        content,
        Math.max(0, available),
        maxFontSize,
        minFontSize
      );
      element.style.fontSize = `${size}px`;
    };

    apply();

    // The marker face and Amiri can arrive after the first paint. Re-measure
    // once they do, so the chosen size matches the glyphs actually rendered.
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) apply();
      });
    }

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
      };
    }

    const observer = new ResizeObserver(apply);
    observer.observe(element);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [words, maxFontSize, minFontSize, scriptureFont]);

  return (
    <div
      ref={ref}
      dir="rtl"
      lang="ar"
      data-single-line={singleLine ? 'true' : undefined}
      data-scripture-font={scriptureFont}
      className={cn(styles.line, className)}
      aria-label={ariaLabel}
    >
      {words.map((word) => (
        <span
          key={word.id}
          className={styles.word}
          data-state={word.state ?? 'upcoming'}
          data-marker={word.markerNumber != null ? 'true' : undefined}
          aria-current={word.state === 'current' ? 'true' : undefined}
        >
          {word.markerNumber != null ? (
            <span className={styles.marker} aria-hidden="true">
              ﴾{word.markerNumber}﴿
            </span>
          ) : (
            word.chars.map((char, index) => {
              const group = ruleGroup(char.rule, riwaya);
              // Only an ahkam earns a colour. A hamzat wasl or a silent letter
              // is a fact about the writing, and colouring it would claim the
              // line marks something the reciter does.
              const marked =
                group && isAhkamGroup(group, riwaya) ? group : null;
              return (
                <span
                  key={index}
                  style={marked ? { color: TAJWEED_COLORS[marked] } : undefined}
                >
                  {char.ch}
                </span>
              );
            })
          )}
        </span>
      ))}
    </div>
  );
}
