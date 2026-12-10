'use client';

import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useState } from 'react';
import { useIntl } from 'react-intl';

import { AhkamRuleKey } from '@/components/ahkam-rule-key';
import { QuranLine, type QuranLineWord } from '@/components/quran-line';
import Tag from '@/components/ui/tag';
import {
  fontForRiwaya,
  SCRIPTURE_FONT_METRICS,
} from '@/constants/scripture-font';
import {
  ahkamTagsAtom,
  scriptureFontAtom,
  timingReportAtom,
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
  WARSH_LINES_PATH,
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
  reciterId?: string;
  reciterName?: string;
  source: LinkSource;
  moshafId: string;
  /** 1-based surah number. */
  surah: number;
  riwaya: Riwaya;
  isExperimental?: boolean;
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
  reciterId,
  reciterName,
  source,
  moshafId,
  surah,
  riwaya,
  isExperimental = false,
  className,
}: FollowAlongPanelProps) {
  const { formatMessage, locale } = useIntl();
  const showAhkam = useAtomValue(ahkamTagsAtom);
  const timingReportEnabled = useAtomValue(timingReportAtom);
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
  const [copied, setCopied] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportDirection, setReportDirection] = useState<
    'early' | 'late' | 'other'
  >('early');
  const [reportComment, setReportComment] = useState('');
  const [reportStatus, setReportStatus] = useState<
    'idle' | 'sending' | 'sent' | 'error'
  >('idle');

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
      loadSurahLines(surah, {
        signal: controller.signal,
        ...(isWarsh ? { basePath: WARSH_LINES_PATH } : {}),
      }).catch(() => null),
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
      riwaya,
    });

    return words ? { words, line: found.line } : null;
  }, [active, data, lineIndex, riwaya]);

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

  const buildReportSnapshot = () => {
    const positionMs = audio ? Math.round(audio.currentTime * 1000) : 0;
    const seconds = Math.floor(positionMs / 1000);
    const deepLink = reciterId
      ? `/reciter/${encodeURIComponent(reciterId)}?moshafId=${encodeURIComponent(
          moshafId
        )}&surah=${surah}&t=${seconds}`
      : `/reciter/${encodeURIComponent(moshafId)}?surah=${surah}&t=${seconds}`;

    return {
      source,
      moshafId,
      surah,
      ayah: active.ayah,
      wordIndex: active.stored,
      positionMs,
      leadMs: wordAnticipation,
      direction: reportDirection,
      comment: reportComment,
      deepLink,
      seconds,
    };
  };

  const handleCopyDetails = async () => {
    const snapshot = buildReportSnapshot();
    const lines = [
      reciterName ? `Reciter: ${reciterName}` : null,
      `Source: ${snapshot.source}`,
      `Moshaf: ${snapshot.moshafId}`,
      `Surah: ${snapshot.surah}, Ayah: ${snapshot.ayah}, Word: ${
        snapshot.wordIndex ?? 'none'
      }`,
      `Position: ${snapshot.positionMs} ms, Lead: ${snapshot.leadMs} ms`,
      `Direction: ${snapshot.direction}`,
      `Link: [Open at ${snapshot.seconds}s](${snapshot.deepLink})`,
    ].filter((line): line is string => line !== null);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable (e.g. non-secure context).
    }
  };

  const handleSubmitReport = async (event: React.FormEvent) => {
    event.preventDefault();
    const snapshot = buildReportSnapshot();
    setReportStatus('sending');
    try {
      const response = await fetch('/api/report-timing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: snapshot.source,
          moshafId: snapshot.moshafId,
          surah: snapshot.surah,
          ayah: snapshot.ayah,
          wordIndex: snapshot.wordIndex,
          positionMs: snapshot.positionMs,
          leadMs: snapshot.leadMs,
          direction: snapshot.direction,
          comment: snapshot.comment,
          deepLink: snapshot.deepLink,
        }),
      });
      if (!response.ok) {
        setReportStatus('error');
        return;
      }
      setReportStatus('sent');
      setReportComment('');
    } catch {
      setReportStatus('error');
    }
  };

  return (
    <section
      dir="rtl"
      className={cn('flex w-full flex-col gap-2 px-3 pb-2', className)}
    >
      {isExperimental ? (
        <div className="flex justify-end">
          <Tag variant="status" tone="warning" size="xs">
            {formatMessage({
              id: 'followAlong.experimentalBadge',
              defaultMessage: 'Experimental',
            })}
          </Tag>
        </div>
      ) : null}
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
          {timingReportEnabled ? (
            <div
              dir={locale === 'ar' ? 'rtl' : 'ltr'}
              className="mt-2 flex flex-col gap-2 border-t border-border pt-2 text-[12px]"
            >
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyDetails()}
                  className="focus-ring font-medium rounded-control border border-border bg-surface px-2.5 py-1 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
                >
                  {copied
                    ? formatMessage({
                        id: 'followAlong.copied',
                        defaultMessage: 'Copied',
                      })
                    : formatMessage({
                        id: 'followAlong.copyDetails',
                        defaultMessage: 'Copy details',
                      })}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReportOpen((previous) => !previous);
                    setReportStatus('idle');
                  }}
                  aria-expanded={reportOpen}
                  className="focus-ring font-medium rounded-control border border-border bg-surface px-2.5 py-1 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
                >
                  {formatMessage({
                    id: 'followAlong.reportTiming',
                    defaultMessage: 'Report timing',
                  })}
                </button>
              </div>
              {reportOpen ? (
                <form
                  onSubmit={(event) => void handleSubmitReport(event)}
                  className="flex flex-col gap-2 rounded-[10px] border border-border bg-surface-sunken p-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-ink-muted">
                      {formatMessage({
                        id: 'followAlong.reportDirection',
                        defaultMessage: 'Timing issue',
                      })}
                    </label>
                    <select
                      value={reportDirection}
                      onChange={(event) =>
                        setReportDirection(
                          event.target.value as 'early' | 'late' | 'other'
                        )
                      }
                      className="rounded-control border border-border bg-surface px-2 py-1 text-ink"
                    >
                      <option value="early">
                        {formatMessage({
                          id: 'followAlong.reportDirection.early',
                          defaultMessage: 'Too early',
                        })}
                      </option>
                      <option value="late">
                        {formatMessage({
                          id: 'followAlong.reportDirection.late',
                          defaultMessage: 'Too late',
                        })}
                      </option>
                      <option value="other">
                        {formatMessage({
                          id: 'followAlong.reportDirection.other',
                          defaultMessage: 'Other',
                        })}
                      </option>
                    </select>
                  </div>
                  <input
                    type="text"
                    maxLength={2000}
                    value={reportComment}
                    onChange={(event) => setReportComment(event.target.value)}
                    placeholder={formatMessage({
                      id: 'followAlong.reportCommentPlaceholder',
                      defaultMessage: 'Optional note about the mismatch',
                    })}
                    className="rounded-control border border-border bg-surface px-2.5 py-1.5 text-ink placeholder:text-ink-muted"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">
                      {reportStatus === 'sent'
                        ? formatMessage({
                            id: 'followAlong.reportSent',
                            defaultMessage: 'Report sent. Thank you!',
                          })
                        : reportStatus === 'error'
                          ? formatMessage({
                              id: 'followAlong.reportError',
                              defaultMessage:
                                'Could not send report. Try Copy details instead.',
                            })
                          : null}
                    </span>
                    <button
                      type="submit"
                      disabled={reportStatus === 'sending'}
                      className="focus-ring rounded-control bg-primary px-3 py-1 font-bold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50"
                    >
                      {reportStatus === 'sending'
                        ? formatMessage({
                            id: 'followAlong.reportSending',
                            defaultMessage: 'Sending…',
                          })
                        : formatMessage({
                            id: 'followAlong.reportSubmit',
                            defaultMessage: 'Send report',
                          })}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
