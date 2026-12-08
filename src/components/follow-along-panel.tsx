'use client';

import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useState } from 'react';
import { useIntl } from 'react-intl';

import { AhkamRuleKey } from '@/components/ahkam-rule-key';
import { QuranLine, type QuranLineWord } from '@/components/quran-line';
import {
  fontForRiwaya,
  SCRIPTURE_FONT_METRICS,
} from '@/constants/scripture-font';
import {
  ahkamTagsAtom,
  scriptureFontAtom,
  warshScriptureFontAtom,
  wordAnticipationAtom,
} from '@/jotai/atom';
import {
  ayahAt,
  buildLineStates,
  providerWordToStored,
  wordAt,
} from '@/services/follow-along';
import {
  buildMushafLineWords,
  indexLines,
  lineAt,
  loadSurahLines,
  type SurahLines,
} from '@/services/mushaf-lines';
import { getOfflineTiming } from '@/services/offline/database';
import { loadSurah, type SurahData } from '@/services/quran-text';
import {
  ahkamProfileForRiwaya,
  ayahWordChars,
  ruleGroupsForWord,
} from '@/services/quran-text/rules';
import {
  resolveWarshAyah,
  type WarshAyahMap,
} from '@/services/quran-text/warsh';
import type { AyahTiming, WordTiming } from '@/services/timings';
import { groupByAyah, repairAyah } from '@/services/timings/word-timings';
import { type LinkSource, Riwaya } from '@/types';
import { cn } from '@/utils';

export interface FollowAlongPanelProps {
  /** The player's audio element, read only for its clock. */
  audio: HTMLAudioElement | null;
  source: LinkSource;
  moshafId: string;
  /** 1-based surah number. */
  surah: number;
  riwaya: Riwaya;
  className?: string;
}

type Status = 'loading' | 'ready' | 'empty' | 'error';

type TimingBody = {
  timings?: AyahTiming[];
  words?: WordTiming[];
};

/**
 * The mode's glue: fetch the surah text and the provider words, repair them
 * against the reference index, then follow the audio clock. Everything it
 * renders is a dumb component from Phase 4.
 */
export function FollowAlongPanel({
  audio,
  source,
  moshafId,
  surah,
  riwaya,
  className,
}: FollowAlongPanelProps) {
  const { formatMessage, locale } = useIntl();
  const showAhkam = useAtomValue(ahkamTagsAtom);
  const hafsFont = useAtomValue(scriptureFontAtom);
  const warshFont = useAtomValue(warshScriptureFontAtom);
  const scriptureFont = fontForRiwaya(riwaya, hafsFont, warshFont);
  const wordAnticipation = useAtomValue(wordAnticipationAtom);
  const metrics = SCRIPTURE_FONT_METRICS[scriptureFont];
  const [status, setStatus] = useState<Status>('loading');
  const [data, setData] = useState<{
    surah: SurahData;
    timings: AyahTiming[];
    words: WordTiming[];
    lines: SurahLines | null;
    warshMap: WarshAyahMap | null;
  } | null>(null);
  const [active, setActive] = useState<{
    ayah: number;
    providerAyah: number;
    stored: number | null;
    fallback: boolean;
  }>({ ayah: 1, providerAyah: 1, stored: null, fallback: false });

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setData(null);

    const isWarsh = riwaya === Riwaya.Warsh;
    Promise.all([
      loadSurah(surah, {
        signal: controller.signal,
        ...(isWarsh ? { basePath: '/data/quran/warsh' } : {}),
      }),
      getOfflineTiming(source, moshafId, surah).then((cached) => {
        if (cached && cached.words.length > 0) {
          return {
            timings: cached.timings,
            words: cached.words,
          } satisfies TimingBody;
        }
        return fetch(
          `/api/timings/${encodeURIComponent(source)}/${encodeURIComponent(
            moshafId
          )}/${surah}`,
          { signal: controller.signal }
        ).then((response) =>
          response.ok
            ? (response.json() as Promise<TimingBody>)
            : Promise.reject(new Error(`timings ${response.status}`))
        );
      }),
      // The printed layout is Hafs-only; Warsh uses the ayah fallback.
      isWarsh
        ? Promise.resolve(null)
        : loadSurahLines(surah, { signal: controller.signal }).catch(
            () => null
          ),
      isWarsh
        ? fetch('/data/quran/warsh/ayah-map.json', {
            signal: controller.signal,
          }).then((response) =>
            response.ok
              ? (response.json() as Promise<WarshAyahMap>)
              : Promise.reject(new Error(`ayah map ${response.status}`))
          )
        : Promise.resolve(null),
    ])
      .then(([surahData, timingBody, lines, warshMap]) => {
        if (controller.signal.aborted) return;
        const words = timingBody.words ?? [];
        setData({
          surah: surahData,
          timings: timingBody.timings ?? [],
          words,
          lines,
          warshMap,
        });
        setStatus(words.length > 0 ? 'ready' : 'empty');
        setActive({ ayah: 1, providerAyah: 1, stored: null, fallback: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });

    return () => controller.abort();
  }, [source, moshafId, surah, riwaya]);

  const repaired = useMemo(() => {
    const map = new Map<number, ReturnType<typeof repairAyah>>();
    if (!data) return map;

    for (const [providerAyah, rows] of groupByAyah(data.words)) {
      const verse =
        data.warshMap && riwaya === Riwaya.Warsh
          ? resolveWarshAyah(data.warshMap, surah, providerAyah)
          : providerAyah;
      if (verse == null) continue;
      const ayahData = data.surah.ayahs[verse - 1];
      if (!ayahData) continue;
      // Providers count words after the basmala, so the reference count is w-b.
      map.set(
        providerAyah,
        repairAyah(rows, Math.max(0, ayahData.w - ayahData.b))
      );
    }
    return map;
  }, [data, riwaya, surah]);

  useEffect(() => {
    if (!audio || !data || repaired.size === 0) return;

    let frame = 0;

    const tick = () => {
      frame = requestAnimationFrame(tick);

      const timeMs = audio.currentTime * 1000;
      const positionMs = timeMs + wordAnticipation;
      const providerAyah = ayahAt(data.timings, positionMs) ?? 1;
      const isWarsh = riwaya === Riwaya.Warsh;
      const ayah =
        isWarsh && data.warshMap
          ? resolveWarshAyah(data.warshMap, surah, providerAyah)
          : providerAyah;
      if (ayah == null) {
        setActive((current) =>
          current.fallback && current.stored === null
            ? current
            : {
                ayah: 1,
                providerAyah,
                stored: null,
                fallback: true,
              }
        );
        return;
      }
      const ayahData = data.surah.ayahs[ayah - 1];
      if (!ayahData) return;

      const repairedAyah = repaired.get(providerAyah);
      const fallback = repairedAyah?.fallback ?? true;
      const providerWord =
        repairedAyah && !fallback
          ? wordAt(repairedAyah.words, positionMs)
          : null;
      const stored =
        providerWord == null
          ? null
          : providerWordToStored(
              source,
              `${surah}:${providerAyah}`,
              ayahData.b,
              providerWord,
              !isWarsh
            );

      setActive((current) => {
        const held =
          stored == null && current.ayah === ayah ? current.stored : stored;
        if (
          current.ayah === ayah &&
          current.providerAyah === providerAyah &&
          current.stored === held &&
          current.fallback === fallback
        ) {
          return current;
        }
        return { ayah, providerAyah, stored: held, fallback };
      });
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [audio, data, repaired, riwaya, source, surah, wordAnticipation]);

  const lineIndex = useMemo(
    () => (data?.lines ? indexLines(data.lines) : null),
    [data?.lines]
  );

  const printedLine = useMemo(() => {
    if (!data || !lineIndex || active.fallback) return null;

    const found = lineAt(lineIndex, data.surah, active.ayah, active.stored);
    if (!found) return null;

    const words = buildMushafLineWords({
      line: found.line,
      index: lineIndex,
      surahData: data.surah,
      active,
    });

    return words ? { words, line: found.line } : null;
  }, [active, data, lineIndex]);

  const line = useMemo<QuranLineWord[]>(() => {
    if (printedLine) return printedLine.words;

    const ayah = data?.surah.ayahs[active.ayah - 1];
    if (!ayah) return [];

    const words = ayahWordChars(ayah, riwaya).filter(
      (word) => word.storedIndex > ayah.b
    );
    const states = active.fallback
      ? words.map(() => 'current' as const)
      : buildLineStates(words, active.stored);

    const rendered: QuranLineWord[] = words.map((word, index) => ({
      id: `${active.ayah}-${word.storedIndex}`,
      chars: word.chars,
      state: states[index],
    }));

    rendered.push({
      id: `marker-${active.ayah}`,
      chars: [],
      markerNumber: active.ayah,
    });

    return rendered;
  }, [active, data, printedLine, riwaya]);

  const ahkamProfile = ahkamProfileForRiwaya(riwaya);

  // A word can carry several tajweed rules. Highlight every matching tag.
  const activeGroups = useMemo(
    () =>
      ruleGroupsForWord(
        line.find((word) => word.state === 'current')?.chars ?? [],
        riwaya
      ),
    [line, riwaya]
  );

  const ariaLabel = printedLine
    ? formatMessage(
        { id: 'followAlong.line', defaultMessage: 'Line {line}' },
        { line: printedLine.line.line }
      )
    : formatMessage(
        { id: 'followAlong.ayah', defaultMessage: 'Ayah {ayah}' },
        { ayah: active.ayah }
      );

  return (
    <section
      dir="rtl"
      className={cn('flex w-full flex-col gap-2 px-3 pb-2', className)}
    >
      {status === 'loading' && (
        <p className="text-xs text-ink-muted">
          {formatMessage({
            id: 'followAlong.loading',
            defaultMessage: 'Loading word timings',
          })}
        </p>
      )}

      {(status === 'empty' || status === 'error') && (
        <p className="text-xs text-ink-muted">
          {formatMessage({
            id: 'followAlong.noTimings',
            defaultMessage: 'No word timings for this surah.',
          })}
        </p>
      )}

      {status === 'ready' && (
        <>
          <QuranLine
            words={line}
            maxFontSize={metrics.maxFontSize}
            minFontSize={printedLine ? metrics.minFontSize : 16}
            singleLine={printedLine != null}
            scriptureFont={scriptureFont}
            riwaya={riwaya}
            ariaLabel={ariaLabel}
          />
          {showAhkam && ahkamProfile ? (
            <div className="mt-2">
              <AhkamRuleKey
                activeGroups={activeGroups}
                groups={ahkamProfile.groups}
                locale={locale === 'ar' ? 'ar' : 'en'}
              />
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
