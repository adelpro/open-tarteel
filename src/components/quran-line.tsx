'use client';

import { useLayoutEffect, useRef } from 'react';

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
  className?: string;
  ariaLabel?: string;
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
  className,
  ariaLabel,
}: QuranLineProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const apply = () => {
      element.style.fontSize = `${maxFontSize}px`;
      // A wrapping flex container reports scrollWidth === clientWidth, so the
      // natural width must be measured with wrapping off, then restored.
      element.style.whiteSpace = 'nowrap';
      element.style.flexWrap = 'nowrap';
      const size = fitFontSize(
        element.scrollWidth,
        element.clientWidth,
        maxFontSize,
        minFontSize
      );
      element.style.whiteSpace = '';
      element.style.flexWrap = '';
      element.style.fontSize = `${size}px`;
    };

    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(apply);
    observer.observe(element);
    return () => observer.disconnect();
  }, [words, maxFontSize, minFontSize]);

  return (
    <div
      ref={ref}
      dir="rtl"
      lang="ar"
      data-justify={justify ? 'true' : undefined}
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
