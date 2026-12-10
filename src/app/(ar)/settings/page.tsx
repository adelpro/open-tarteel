'use client';

import { useAtom } from 'jotai';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { MdArrowBack } from 'react-icons/md';
import { FormattedMessage, useIntl } from 'react-intl';

import CacheManagement from '@/components/cache-management';
import LanguageSwitcher from '@/components/language-switcher';
import ProviderBadges from '@/components/provider-badge';
import ThemePicker from '@/components/theme-picker';
import Row from '@/components/ui/row';
import Segmented from '@/components/ui/segmented';
import Switch from '@/components/ui/switch';
import type {
  ScriptureFont,
  WordAnticipationMs,
} from '@/constants/scripture-font';
import useDirection from '@/hooks/use-direction';
import { useLocalePath } from '@/hooks/use-locale-path';
import {
  ahkamTagsAtom,
  enabledSourcesAtom,
  scriptureFontAtom,
  spectrumEnabledAtom,
  timingReportAtom,
  unauditedHafsFollowAlongAtom,
  visualizerModelAtom,
  warshFollowAlongAtom,
  warshScriptureFontAtom,
  wordAnticipationAtom,
} from '@/jotai/atom';
import { type OfflineMode, offlineModeAtom } from '@/jotai/offline-mode';
import { isMp3QuranV4Enabled } from '@/services/reciters/flags';
import { LinkSource } from '@/types';

export const dynamic = 'force-dynamic';

const AVAILABLE_SOURCES: { source: LinkSource; id: string }[] = [
  // The two word-timing providers are the defaults, so they come first.
  {
    source: LinkSource.QURAN_FOUNDATION,
    id: 'settings.source.quranfoundation',
  },
  ...(isMp3QuranV4Enabled()
    ? [
        {
          source: LinkSource.MP3QURAN_V4,
          id: 'settings.source.mp3quranv4',
        },
      ]
    : []),
  { source: LinkSource.MP3QURAN, id: 'settings.source.mp3quran' },
  { source: LinkSource.ITQAN, id: 'settings.source.itqan' },
  { source: LinkSource.QURANAI, id: 'settings.source.quranai' },
];

function Group({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="px-1">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <h2 className="text-[12px] font-bold text-ink-muted">{title}</h2>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
        {description ? (
          <p className="mt-0.5 text-[12px] text-ink-muted">{description}</p>
        ) : null}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-[16px] border border-border bg-surface">
        {children}
      </div>
    </section>
  );
}

export default function SettingsPage() {
  const { isRTL } = useDirection();
  const { formatMessage } = useIntl();
  const router = useRouter();
  const localePath = useLocalePath();
  const [enabledSources, setEnabledSources] = useAtom(enabledSourcesAtom);
  const [offlineMode, setOfflineMode] = useAtom(offlineModeAtom);
  const [visualizerModel, setVisualizerModel] = useAtom(visualizerModelAtom);
  const [spectrumEnabled, setSpectrumEnabled] = useAtom(spectrumEnabledAtom);
  const [ahkamTags, setAhkamTags] = useAtom(ahkamTagsAtom);
  const [, setWarshFollowAlong] = useAtom(warshFollowAlongAtom);
  const [, setUnauditedHafsFollowAlong] = useAtom(unauditedHafsFollowAlongAtom);
  const [, setTimingReport] = useAtom(timingReportAtom);
  const [scriptureFont, setScriptureFont] = useAtom(scriptureFontAtom);
  const [warshScriptureFont, setWarshScriptureFont] = useAtom(
    warshScriptureFontAtom
  );
  const [wordAnticipation, setWordAnticipation] = useAtom(wordAnticipationAtom);

  // The settings route is prerendered, so the atoms can be read before the
  // persisted value is available. Keep the control state local and load it on
  // mount; the atoms are still updated for the player.
  const [fontChoice, setFontChoice] = useState<ScriptureFont>(scriptureFont);
  const [warshFontChoice, setWarshFontChoice] =
    useState<ScriptureFont>(warshScriptureFont);
  const [warshEnabledChoice, setWarshEnabledChoice] = useState(false);
  const [unauditedHafsChoice, setUnauditedHafsChoice] = useState(false);
  const [timingReportChoice, setTimingReportChoice] = useState(false);
  const [leadChoice, setLeadChoice] =
    useState<WordAnticipationMs>(wordAnticipation);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);

    const rawFont = localStorage.getItem('scripture-font');
    if (rawFont) {
      try {
        const stored: unknown = JSON.parse(rawFont);
        if (stored === 'amiri' || stored === 'digitalkhatt') {
          setFontChoice(stored);
          setScriptureFont(stored);
        }
      } catch {
        // Ignore corrupt storage; the atom's own guard does the same.
      }
    }

    const rawWarshFont = localStorage.getItem('warsh-scripture-font');
    if (rawWarshFont) {
      try {
        const stored: unknown = JSON.parse(rawWarshFont);
        if (stored === 'amiri' || stored === 'warsh') {
          setWarshFontChoice(stored);
          setWarshScriptureFont(stored);
        }
      } catch {
        // Ignore corrupt storage; the atom's own guard does the same.
      }
    }

    const rawWarshEnabled = localStorage.getItem('warsh-follow-along');
    if (rawWarshEnabled !== null) {
      try {
        const stored: unknown = JSON.parse(rawWarshEnabled);
        if (typeof stored === 'boolean') {
          setWarshEnabledChoice(stored);
          setWarshFollowAlong(stored);
        }
      } catch {
        // Ignore corrupt storage; the atom's own guard does the same.
      }
    }

    const rawUnauditedHafs = localStorage.getItem(
      'unaudited-hafs-follow-along'
    );
    if (rawUnauditedHafs !== null) {
      try {
        const stored: unknown = JSON.parse(rawUnauditedHafs);
        if (typeof stored === 'boolean') {
          setUnauditedHafsChoice(stored);
          setUnauditedHafsFollowAlong(stored);
        }
      } catch {
        // Ignore corrupt storage; the atom's own guard does the same.
      }
    }

    const rawTimingReport = localStorage.getItem('timing-report');
    if (rawTimingReport !== null) {
      try {
        const stored: unknown = JSON.parse(rawTimingReport);
        if (typeof stored === 'boolean') {
          setTimingReportChoice(stored);
          setTimingReport(stored);
        }
      } catch {
        // Ignore corrupt storage; the atom's own guard does the same.
      }
    }

    const rawLead = localStorage.getItem('word-anticipation');
    if (rawLead !== null) {
      const stored = Number(rawLead);
      if (stored === 0 || stored === 500 || stored === 1000) {
        setLeadChoice(stored);
        setWordAnticipation(stored);
      }
    }
  }, [
    setScriptureFont,
    setTimingReport,
    setUnauditedHafsFollowAlong,
    setWarshFollowAlong,
    setWarshScriptureFont,
    setWordAnticipation,
  ]);

  const chooseFont = (value: ScriptureFont) => {
    setFontChoice(value);
    setScriptureFont(value);
  };

  const chooseWarshFont = (value: ScriptureFont) => {
    setWarshFontChoice(value);
    setWarshScriptureFont(value);
  };

  const chooseWarshEnabled = (value: boolean) => {
    setWarshEnabledChoice(value);
    setWarshFollowAlong(value);
  };

  const chooseUnauditedHafs = (value: boolean) => {
    setUnauditedHafsChoice(value);
    setUnauditedHafsFollowAlong(value);
  };

  const chooseTimingReport = (value: boolean) => {
    setTimingReportChoice(value);
    setTimingReport(value);
  };

  const chooseLead = (value: WordAnticipationMs) => {
    setLeadChoice(value);
    setWordAnticipation(value);
  };

  const toggleSource = (source: LinkSource) => {
    setEnabledSources((previous) => {
      if (previous.includes(source)) {
        if (previous.length <= 1) return previous;
        return previous.filter((value) => value !== source);
      }
      return [...previous, source];
    });
  };

  const selectAll = () => {
    setEnabledSources(AVAILABLE_SOURCES.map(({ source }) => source));
  };

  const handleBack = () => {
    // Home in the language you are reading. `router.back()` landed on this same
    // page in the previous language whenever the language had just been
    // switched, which read as a reset rather than a back.
    router.replace(localePath('/'));
  };

  return (
    <div
      className="flex w-full flex-col items-center pb-24 pt-6 sm:pb-10"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div className="mx-auto w-full max-w-xl px-4">
        <header className="mb-6 flex items-start gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label={formatMessage({
              id: 'settings.back',
              defaultMessage: 'Back',
            })}
            className="-ms-2 flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-muted transition-colors duration-120 hover:bg-surface-sunken hover:text-ink"
          >
            <MdArrowBack className="size-5 rtl:rotate-180" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold leading-tight text-ink">
              <FormattedMessage id="settings.title" defaultMessage="Settings" />
            </h1>
            <p className="mt-1 text-[13px] text-ink-muted">
              <FormattedMessage
                id="settings.subtitle"
                defaultMessage="Language, appearance, and downloads for this device."
              />
            </p>
          </div>
        </header>

        <div className="space-y-8">
          <Group
            title={formatMessage({
              id: 'settings.appearance',
              defaultMessage: 'Appearance',
            })}
          >
            <div className="p-4">
              <p className="text-[15px] font-bold text-ink">
                <FormattedMessage id="settings.theme" defaultMessage="Theme" />
              </p>
              <p className="mt-0.5 text-[13px] text-ink-muted">
                <FormattedMessage
                  id="settings.themeDescription"
                  defaultMessage="Choose a palette and a light or dark mode."
                />
              </p>
              <ThemePicker className="mt-3" />
            </div>
            <Row
              label={formatMessage({
                id: 'settings.language',
                defaultMessage: 'Language',
              })}
              description={formatMessage({
                id: 'settings.languageDescription',
                defaultMessage: 'Choose the interface language.',
              })}
            >
              <LanguageSwitcher />
            </Row>
          </Group>

          <Group
            title={formatMessage({
              id: 'settings.reciterSources',
              defaultMessage: 'Reciter sources',
            })}
            description={formatMessage({
              id: 'settings.reciterSourcesDescription',
              defaultMessage:
                'Choose which sources to show in the reciter list. At least one stays enabled.',
            })}
            action={
              <button
                type="button"
                onClick={selectAll}
                className="h-11 whitespace-nowrap px-2 text-[13px] font-bold text-primary"
              >
                <FormattedMessage
                  id="settings.selectAll"
                  defaultMessage="Select all"
                />
              </button>
            }
          >
            {AVAILABLE_SOURCES.map(({ source, id }) => (
              <Row
                key={source}
                label={formatMessage({ id, defaultMessage: source })}
                description={<ProviderBadges source={source} max={2} />}
              >
                <Switch
                  checked={enabledSources.includes(source)}
                  onCheckedChange={() => toggleSource(source)}
                  label={formatMessage({ id, defaultMessage: source })}
                />
              </Row>
            ))}
          </Group>

          <Group
            title={formatMessage({
              id: 'settings.playback',
              defaultMessage: 'Playback',
            })}
          >
            <Row
              label={formatMessage({
                id: 'settings.offlineMode',
                defaultMessage: 'Offline mode',
              })}
              description={formatMessage({
                id: `settings.offlineModeDescription${
                  offlineMode === 'on'
                    ? 'On'
                    : offlineMode === 'off'
                      ? 'Off'
                      : 'Auto'
                }`,
              })}
            >
              <Segmented<OfflineMode>
                value={offlineMode}
                onChange={setOfflineMode}
                label={formatMessage({
                  id: 'settings.offlineMode',
                  defaultMessage: 'Offline mode',
                })}
                options={[
                  {
                    value: 'auto',
                    label: formatMessage({
                      id: 'settings.offlineModeAuto',
                      defaultMessage: 'Auto',
                    }),
                  },
                  {
                    value: 'on',
                    label: formatMessage({
                      id: 'settings.offlineModeOn',
                      defaultMessage: 'On',
                    }),
                  },
                  {
                    value: 'off',
                    label: formatMessage({
                      id: 'settings.offlineModeOff',
                      defaultMessage: 'Off',
                    }),
                  },
                ]}
              />
            </Row>
          </Group>

          <Group
            title={formatMessage({
              id: 'settings.spectrum',
              defaultMessage: 'Spectrum',
            })}
            description={formatMessage({
              id: 'settings.spectrumDescription',
              defaultMessage:
                'Choose the shape the spectrum takes while a recitation plays.',
            })}
          >
            <Row
              label={formatMessage({
                id: 'settings.spectrumShow',
                defaultMessage: 'Show spectrum',
              })}
              description={formatMessage({
                id: 'settings.spectrumShowDescription',
                defaultMessage:
                  'Draw the bars, peaks or ribbon while audio plays. Separate from the Quran line.',
              })}
            >
              <Switch
                checked={spectrumEnabled}
                onCheckedChange={setSpectrumEnabled}
                label={formatMessage({
                  id: 'settings.spectrumShow',
                  defaultMessage: 'Show spectrum',
                })}
              />
            </Row>
            <div className="p-4">
              <Segmented
                value={visualizerModel}
                onChange={setVisualizerModel}
                label={formatMessage({
                  id: 'player.visualizerStyle',
                  defaultMessage: 'Spectrum style',
                })}
                options={[
                  {
                    value: 'bars',
                    label: formatMessage({
                      id: 'player.bars',
                      defaultMessage: 'Bars',
                    }),
                  },
                  {
                    value: 'peaks',
                    label: formatMessage({
                      id: 'player.peaks',
                      defaultMessage: 'Peaks',
                    }),
                  },
                  {
                    value: 'ribbon',
                    label: formatMessage({
                      id: 'player.waves',
                      defaultMessage: 'Waves',
                    }),
                  },
                ]}
              />
            </div>
          </Group>

          <Group
            title={formatMessage({
              id: 'settings.followAlong',
              defaultMessage: 'Follow-along',
            })}
            description={formatMessage({
              id: 'settings.followAlongDescription',
              defaultMessage:
                'The word-by-word line shown while a recitation with word timings plays. Toggle it from the player’s more menu.',
            })}
          >
            <Row
              label={formatMessage({
                id: 'settings.followAlongAhkam',
                defaultMessage: 'Ahkam tags',
              })}
              description={formatMessage({
                id: 'settings.followAlongAhkamDescription',
                defaultMessage:
                  'Show the colored rule key beneath the recitation line.',
              })}
            >
              <Switch
                checked={ahkamTags}
                onCheckedChange={setAhkamTags}
                label={formatMessage({
                  id: 'settings.followAlongAhkam',
                  defaultMessage: 'Ahkam tags',
                })}
              />
            </Row>

            <Row
              label={formatMessage({
                id: 'settings.warshFollowAlong',
                defaultMessage: 'Warsh follow-along (experimental)',
              })}
              description={formatMessage({
                id: 'settings.warshFollowAlongDescription',
                defaultMessage:
                  'Off by default. Enables word-by-word tracking for audited Warsh via al-Azraq recitations only, excluding al-Asbahani.',
              })}
            >
              <Switch
                checked={mounted ? warshEnabledChoice : false}
                onCheckedChange={chooseWarshEnabled}
                label={formatMessage({
                  id: 'settings.warshFollowAlong',
                  defaultMessage: 'Warsh follow-along (experimental)',
                })}
              />
            </Row>

            <Row
              label={formatMessage({
                id: 'settings.unauditedHafsFollowAlong',
                defaultMessage:
                  'Allow unaudited Hafs recitations (experimental)',
              })}
              description={formatMessage({
                id: 'settings.unauditedHafsFollowAlongDescription',
                defaultMessage:
                  'Off by default. Enables word-by-word follow-along for unaudited Hafs recitations with an experimental warning.',
              })}
            >
              <Switch
                checked={mounted ? unauditedHafsChoice : false}
                onCheckedChange={chooseUnauditedHafs}
                label={formatMessage({
                  id: 'settings.unauditedHafsFollowAlong',
                  defaultMessage:
                    'Allow unaudited Hafs recitations (experimental)',
                })}
              />
            </Row>

            <Row
              label={formatMessage({
                id: 'settings.timingReport',
                defaultMessage: 'Timing report',
              })}
              description={formatMessage({
                id: 'settings.timingReportDescription',
                defaultMessage:
                  'Off by default. Adds Copy details and Report timing actions to the follow-along panel.',
              })}
            >
              <Switch
                checked={mounted ? timingReportChoice : false}
                onCheckedChange={chooseTimingReport}
                label={formatMessage({
                  id: 'settings.timingReport',
                  defaultMessage: 'Timing report',
                })}
              />
            </Row>

            <div className="p-4">
              <p className="text-[15px] font-bold text-ink">
                {formatMessage({
                  id: 'settings.scriptureFont',
                  defaultMessage: 'Hafs mushaf font',
                })}
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-muted">
                {formatMessage({
                  id: 'settings.scriptureFontDescription',
                  defaultMessage:
                    'The face used for Hafs follow-along. DigitalKhatt is the printed Madinah look; Amiri is the reference Naskh.',
                })}
              </p>
              {mounted ? (
                <Segmented<ScriptureFont>
                  className="mt-3"
                  value={fontChoice}
                  onChange={chooseFont}
                  label={formatMessage({
                    id: 'settings.scriptureFont',
                    defaultMessage: 'Hafs mushaf font',
                  })}
                  options={[
                    {
                      value: 'digitalkhatt',
                      label: formatMessage({
                        id: 'settings.scriptureFontDigitalKhatt',
                        defaultMessage: 'DigitalKhatt',
                      }),
                    },
                    {
                      value: 'amiri',
                      label: formatMessage({
                        id: 'settings.scriptureFontAmiri',
                        defaultMessage: 'Amiri',
                      }),
                    },
                  ]}
                />
              ) : (
                <div
                  className="mt-3 h-11 rounded-control bg-surface-sunken"
                  aria-hidden="true"
                />
              )}
            </div>

            <div className="p-4">
              <p className="text-[15px] font-bold text-ink">
                {formatMessage({
                  id: 'settings.warshScriptureFont',
                  defaultMessage: 'Warsh mushaf font',
                })}
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-muted">
                {formatMessage({
                  id: 'settings.warshScriptureFontDescription',
                  defaultMessage:
                    'The face used for Warsh follow-along. KFGQPC Warsh is the printed Warsh look; Amiri is the reference Naskh.',
                })}
              </p>
              {mounted ? (
                <Segmented<ScriptureFont>
                  className="mt-3"
                  value={warshFontChoice}
                  onChange={chooseWarshFont}
                  label={formatMessage({
                    id: 'settings.warshScriptureFont',
                    defaultMessage: 'Warsh mushaf font',
                  })}
                  options={[
                    {
                      value: 'warsh',
                      label: formatMessage({
                        id: 'settings.warshScriptureFontKfgqpc',
                        defaultMessage: 'KFGQPC Warsh',
                      }),
                    },
                    {
                      value: 'amiri',
                      label: formatMessage({
                        id: 'settings.scriptureFontAmiri',
                        defaultMessage: 'Amiri',
                      }),
                    },
                  ]}
                />
              ) : (
                <div
                  className="mt-3 h-11 rounded-control bg-surface-sunken"
                  aria-hidden="true"
                />
              )}
            </div>

            <div className="p-4">
              <p className="text-[15px] font-bold text-ink">
                {formatMessage({
                  id: 'settings.wordAnticipation',
                  defaultMessage: 'Word lead',
                })}
              </p>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-muted">
                {formatMessage({
                  id: 'settings.wordAnticipationDescription',
                  defaultMessage:
                    'Zero is the default and follows the audio exactly; choose 0.5 s or 1 s to lead the voice.',
                })}
              </p>
              {mounted ? (
                <Segmented<WordAnticipationMs>
                  className="mt-3"
                  value={leadChoice}
                  onChange={chooseLead}
                  label={formatMessage({
                    id: 'settings.wordAnticipation',
                    defaultMessage: 'Word lead',
                  })}
                  options={[
                    {
                      value: 0,
                      label: formatMessage({
                        id: 'settings.wordAnticipationOff',
                        defaultMessage: 'Off',
                      }),
                    },
                    {
                      value: 500,
                      label: formatMessage({
                        id: 'settings.wordAnticipationHalf',
                        defaultMessage: '0.5 s',
                      }),
                    },
                    {
                      value: 1000,
                      label: formatMessage({
                        id: 'settings.wordAnticipationOne',
                        defaultMessage: '1 s',
                      }),
                    },
                  ]}
                />
              ) : (
                <div
                  className="mt-3 h-11 rounded-control bg-surface-sunken"
                  aria-hidden="true"
                />
              )}
            </div>
          </Group>

          <Group
            title={formatMessage({
              id: 'settings.cacheManagement',
              defaultMessage: 'Offline downloads',
            })}
            description={formatMessage({
              id: 'settings.cacheManagementDescription',
              defaultMessage:
                'Manage downloaded recitations stored on this device.',
            })}
          >
            <div className="p-4">
              <CacheManagement />
            </div>
          </Group>
        </div>
      </div>
    </div>
  );
}
