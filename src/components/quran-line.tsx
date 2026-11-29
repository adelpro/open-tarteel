'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import type { WordState } from '@/services/follow-along';
import {
  isAhkamGroup,
  ruleGroup,
  TAJWEED_COLORS,
} from '@/services/quran-text/rules';
import { cn } from '@/utils';

import styles from './follow-along.module.css';

export interface QuranLineChar {
  ch: string;
  /** Rule id from quran-tajweed; unmapped values render plain. */
  rule?: string | null;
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
  /** Spread the words to both margins when the line fits. */
  justify?: boolean;
  /** Never wrap; the caller is rendering one printed line. */
  singleLine?: boolean;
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
 * A short printed line should stay centered; stretching four words across the
 * panel reads like separate columns. Justify only when the natural line fills
 * most of the measure.
 */
export function shouldJustify(
  contentWidth: number,
  chosenSize: number,
  maxFontSize: number,
  availableWidth: number
): boolean {
  if (contentWidth <= 0 || chosenSize <= 0 || maxFontSize <= 0) return false;
  if (availableWidth <= 0) return false;
  const chosenWidth = (contentWidth * chosenSize) / maxFontSize;
  return chosenWidth / availableWidth >= 0.55;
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
  justify = false,
  singleLine = false,
  className,
  ariaLabel,
}: QuranLineProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [justified, setJustified] = useState(false);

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
      setJustified(
        justify && shouldJustify(content, size, maxFontSize, available)
      );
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
  }, [words, maxFontSize, minFontSize, justify]);

  return (
    <div
      ref={ref}
      dir="rtl"
      lang="ar"
      data-justify={justified ? 'true' : undefined}
      data-single-line={singleLine ? 'true' : undefined}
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
              const group = ruleGroup(char.rule);
              // Only an ahkam earns a colour. A hamzat wasl or a silent letter
              // is a fact about the writing, and colouring it would claim the
              // line marks something the reciter does.
              const marked = group && isAhkamGroup(group) ? group : null;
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
