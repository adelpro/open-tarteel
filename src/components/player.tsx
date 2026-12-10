'use client';

import { useAtom, useAtomValue } from 'jotai';
import dynamic from 'next/dynamic';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';

import { useMediaSession } from '@/hooks/use-media-session';
import { useNetworkStatus } from '@/hooks/use-network-status';
import { useOfflineDownload } from '@/hooks/use-offline-download';
import {
  currentTimeAtom,
  followAlongLineAtom,
  fullscreenAtom,
  playbackModeAtom,
  playbackSpeedAtom,
  playerModeAtom,
  selectedReciterAtom,
  spectrumEnabledAtom,
  unauditedHafsFollowAlongAtom,
  visualizerModelAtom,
  volumeAtom,
  warshFollowAlongAtom,
} from '@/jotai/atom';
import {
  followAlongBlockReason,
  isUnauditedHafsRecitation,
} from '@/services/reciters/capabilities';
import { isFollowAlongEnabled } from '@/services/reciters/flags';
import { Playlist } from '@/types';
import { cn } from '@/utils';
import { canUseAudioAnalyser } from '@/utils/audio-cors';
import { clampStartTime } from '@/utils/start-time';

import { FollowAlongPanel } from './follow-along-panel';
import PlayerControls from './player-controls';
import Range from './range';
import TrackInfo from './track-info';

const AudioBarsVisualizer = dynamic(
  () => import('@/components/audio-bars-visualizer'),
  {
    ssr: false,
    // Reserve the canvas slot while the chunk loads. Without it the player
    // content grows by 80px when the visualizer mounts and pushes the controls
    // down.
    loading: () => (
      <div className="mb-2 h-[72px] w-full max-w-md" aria-hidden="true" />
    ),
  }
);

const PlaylistDialog = dynamic(
  () =>
    import('@/components/playlist-dialog').then((module_) => module_.default),
  {
    ssr: false,
    loading: () => <div className="h-12 w-full rounded-lg bg-surface-sunken" />,
  }
);

type Props = {
  playlist: Playlist;
  initialTrackIndex?: number;
  initialStartTime?: number;
};

export default function Player({
  playlist,
  initialTrackIndex = 0,
  initialStartTime,
}: Props) {
  const { formatMessage } = useIntl();
  const isFullscreen = useAtomValue(fullscreenAtom);
  const [playbackMode] = useAtom(playbackModeAtom);
  const visualizerModel = useAtomValue(visualizerModelAtom);
  const spectrumEnabled = useAtomValue(spectrumEnabledAtom);
  const followAlongLine = useAtomValue(followAlongLineAtom);
  const warshFollowAlong = useAtomValue(warshFollowAlongAtom);
  const unauditedHafsFollowAlong = useAtomValue(unauditedHafsFollowAlongAtom);
  const activeMode = useAtomValue(playerModeAtom);
  const selectedReciter = useAtomValue(selectedReciterAtom);
  const previousTrackRef = useRef<number | undefined>(undefined);
  const pendingStartTimeRef = useRef<number | undefined>(initialStartTime);
  // Browsers fire `pause` before `ended`, so `isPlaying` is already false when
  // the next source mounts. This carries the intent to keep playing across
  // that natural transition.
  const autoplayNextRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useAtom(currentTimeAtom);
  const [duration, setDuration] = useState(0);
  const [currentTrack, setCurrentTrack] = useState<number | undefined>(
    initialTrackIndex
  );
  const [shuffledIndices, setShuffledIndices] = useState<number[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  const { isTrackCached, hasOfflineTiming } = useOfflineDownload();
  const isOnline = useNetworkStatus();
  const hasOfflineTimings =
    selectedReciter && currentTrack !== undefined
      ? (hasOfflineTiming?.(
          selectedReciter.source,
          selectedReciter.moshaf.id,
          currentTrack + 1
        ) ?? false)
      : false;
  const followAlongBlock =
    selectedReciter && currentTrack !== undefined
      ? followAlongBlockReason(
          selectedReciter.source,
          selectedReciter.moshaf,
          isOnline,
          warshFollowAlong,
          hasOfflineTimings,
          unauditedHafsFollowAlong
        )
      : null;

  // In offline mode, determine which track indices are cached/playable
  const availableIndices = React.useMemo(() => {
    const indices: number[] = [];
    for (const [index, item] of playlist.entries()) {
      if (isOnline || isTrackCached(item.link)) {
        indices.push(index);
      }
    }
    return indices;
  }, [playlist, isOnline, isTrackCached]);

  // Ensure currentTrack points to a downloaded track when offline
  useEffect(() => {
    if (!isOnline && availableIndices.length > 0) {
      if (
        typeof currentTrack !== 'number' ||
        !availableIndices.includes(currentTrack)
      ) {
        setCurrentTrack(availableIndices[0]);
      }
    }
  }, [isOnline, availableIndices, currentTrack]);

  const audioRef = useRef<HTMLAudioElement>(null);
  // Mirror the element in state so Tahfeez can attach listeners when it mounts
  // (the <audio> element only renders once a playlist exists).
  const [audioElement, setAudioElement] = useState<HTMLAudioElement | null>(
    null
  );
  const setAudioElementRef = useCallback((element: HTMLAudioElement | null) => {
    audioRef.current = element;
    setAudioElement(element);
  }, []);
  const volumeRef = useRef<HTMLInputElement>(null);
  // Shared ref: PlayerControls sets this true while a tahfeez session is running.
  // handleTrackEnded reads it to avoid auto-advancing mid-session.
  const tahfeezActiveRef = useRef(false);
  const volumeValue = useAtomValue(volumeAtom);
  const playbackSpeed = useAtomValue(playbackSpeedAtom);
  // Sync volume. The element mounts after the first render, so re-apply the
  // stored level when it appears instead of waiting for the next volume change.
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volumeValue;
    }
  }, [volumeValue, audioElement]);

  // Sync playback speed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  // A remounted player (reciter switch, reload) always starts from the top.
  useEffect(() => {
    setCurrentTime(0);
  }, [setCurrentTime]);

  // Generate shuffled indices
  const shufflePlaylist = useCallback(() => {
    const pool = [...availableIndices];
    for (let index = pool.length - 1; index > 0; index--) {
      const index_ = Math.floor(Math.random() * (index + 1));
      [pool[index], pool[index_]] = [pool[index_], pool[index]];
    }
    setShuffledIndices(pool);
  }, [availableIndices]);

  // Re-shuffle when entering shuffle mode
  useEffect(() => {
    if (playbackMode === 'shuffle') {
      shufflePlaylist();
    }
  }, [playbackMode, shufflePlaylist]);

  // Load new track when currentTrack changes
  useEffect(() => {
    const previousTrack = previousTrackRef.current;
    previousTrackRef.current = currentTrack;

    if (typeof currentTrack !== 'number') return;
    if (previousTrack === currentTrack) return;

    setCurrentTime(0);
    // Never show the previous track's duration while the new source loads.
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
      const shouldPlay = isPlaying || autoplayNextRef.current;
      autoplayNextRef.current = false;
      if (shouldPlay) {
        void audioRef.current.play();
      }
    }
  }, [currentTrack, isPlaying, setCurrentTime]);

  // Mirror DOM audio events → React state so that external play/pause
  // (e.g. tahfeez session, browser media buttons) keeps the icon in sync.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => {
      setIsPlaying(true);
    };
    const onPause = () => {
      setIsPlaying(false);
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
  }, []);

  const togglePlayPause = () => {
    if (!audioRef.current) return;
    if (!isOnline && availableIndices.length === 0) return;
    isPlaying ? audioRef.current.pause() : audioRef.current.play();
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (
      audio &&
      pendingStartTimeRef.current !== undefined &&
      Number.isFinite(audio.duration)
    ) {
      const target = clampStartTime(
        pendingStartTimeRef.current,
        audio.duration
      );
      audio.currentTime = target;
      pendingStartTimeRef.current = undefined;
    }
    handleTimeUpdate();
  };

  const handleTimeUpdate = () => {
    if (!audioRef.current) return;
    if (!Number.isNaN(audioRef.current.duration)) {
      setDuration(audioRef.current.duration);
    }
    if (!Number.isNaN(audioRef.current.currentTime)) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const getNextTrackIndex = useCallback(
    (index: number) => {
      if (availableIndices.length === 0) return index;

      if (playbackMode === 'shuffle') {
        const pool =
          shuffledIndices.length > 0 ? shuffledIndices : availableIndices;
        const currentPos = pool.indexOf(index);
        const nextPos = (currentPos + 1) % pool.length;
        return pool[nextPos];
      }

      const currentPos = availableIndices.indexOf(index);
      if (currentPos === -1) return availableIndices[0];
      const nextPos = (currentPos + 1) % availableIndices.length;
      return availableIndices[nextPos];
    },
    [availableIndices, playbackMode, shuffledIndices]
  );

  const getPreviousTrackIndex = useCallback(
    (index: number) => {
      if (availableIndices.length === 0) return index;

      if (playbackMode === 'shuffle') {
        const pool =
          shuffledIndices.length > 0 ? shuffledIndices : availableIndices;
        const currentPos = pool.indexOf(index);
        const previousPos = (currentPos - 1 + pool.length) % pool.length;
        return pool[previousPos];
      }

      const currentPos = availableIndices.indexOf(index);
      if (currentPos === -1) return availableIndices[0];
      const previousPos =
        (currentPos - 1 + availableIndices.length) % availableIndices.length;
      return availableIndices[previousPos];
    },
    [availableIndices, playbackMode, shuffledIndices]
  );

  const handleNextTrack = useCallback(() => {
    if (typeof currentTrack !== 'number') return;
    autoplayNextRef.current = false;
    setCurrentTrack(getNextTrackIndex(currentTrack));
  }, [currentTrack, getNextTrackIndex]);

  const handlePreviousTrack = useCallback(() => {
    if (typeof currentTrack !== 'number') return;
    setCurrentTrack(getPreviousTrackIndex(currentTrack));
  }, [currentTrack, getPreviousTrackIndex]);

  const handleTrackEnded = () => {
    // Don't auto-advance while a tahfeez session is still repeating
    if (tahfeezActiveRef.current) return;

    const audio = audioRef.current;

    if (playbackMode === 'repeat-one') {
      setCurrentTime(0);
      if (audio) {
        audio.currentTime = 0;
        // `ended` means playback reached the end, so restart unconditionally.
        // `isPlaying` is already false here (the browser pauses first).
        void audio.play();
      }
      return;
    }

    if (typeof currentTrack !== 'number') return;
    const nextTrack = getNextTrackIndex(currentTrack);
    // Same reason: remember that this track change came from a finished
    // surah, otherwise the next one would load paused.
    autoplayNextRef.current = nextTrack !== currentTrack;
    setCurrentTrack(nextTrack);
  };

  const togglePlaylistOpen = () => {
    setIsOpen(!isOpen);
  };

  const currentLink =
    typeof currentTrack === 'number' ? playlist[currentTrack]?.link : undefined;
  // Itqan's audio host has no CORS headers. Adding `crossOrigin` there blocks
  // playback, so only enable it (and the analyser) for CORS-capable hosts.
  const canAnalyse = canUseAudioAnalyser(currentLink);

  useMediaSession({
    audioRef,
    playlist,
    currentTrackId: currentTrack ?? 0,
    isPlaying,
    onPlay: () => {
      if (!isOnline && availableIndices.length === 0) return;
      audioRef.current?.play();
      setIsPlaying(true);
    },
    onPause: () => {
      audioRef.current?.pause();
      setIsPlaying(false);
    },
    onNext: handleNextTrack,
    onPrev: handlePreviousTrack,
  });
  return (
    <div
      data-player-card
      className={cn(
        'flex w-full max-w-lg flex-col items-center justify-start',
        isFullscreen
          ? 'w-full max-w-lg bg-background text-foreground'
          : 'rounded-[16px] border border-border bg-surface p-4'
      )}
    >
      {typeof currentTrack === 'number' && (
        <div className="flex w-full flex-col">
          {!isOnline && availableIndices.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-4 text-center text-[13px] font-bold text-ink-muted">
              <FormattedMessage
                id="offline.noDownloadedSurahs"
                defaultMessage="No downloaded surahs for this reciter. Connect to the internet to stream or download."
              />
            </div>
          ) : (
            <audio
              ref={setAudioElementRef}
              id="audio"
              className="sr-only"
              onTimeUpdate={handleTimeUpdate}
              onDurationChange={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onEnded={handleTrackEnded}
              src={playlist[currentTrack]?.link}
              preload="metadata"
              crossOrigin={canAnalyse ? 'anonymous' : undefined}
            />
          )}

          {/*
            The line belongs above the spectrum it accompanies. Settings own it
            now: no mode row, no close button, just a preference.
          */}
          {isFollowAlongEnabled() &&
          followAlongLine &&
          activeMode === 'listening' &&
          selectedReciter &&
          currentTrack !== undefined &&
          followAlongBlock === null ? (
            <FollowAlongPanel
              audio={audioElement}
              reciterId={selectedReciter.id}
              reciterName={selectedReciter.name}
              source={selectedReciter.source}
              moshafId={selectedReciter.moshaf.id}
              surah={currentTrack + 1}
              riwaya={selectedReciter.moshaf.riwaya}
              isExperimental={
                unauditedHafsFollowAlong &&
                isUnauditedHafsRecitation(
                  selectedReciter.source,
                  selectedReciter.moshaf
                )
              }
            />
          ) : isFollowAlongEnabled() &&
            followAlongLine &&
            activeMode === 'listening' &&
            followAlongBlock ? (
            <p className="text-center text-[12px] text-ink-muted">
              {formatMessage(
                {
                  id: 'followAlong.unavailable',
                  defaultMessage: 'Follow-along: {reason}',
                },
                {
                  reason: formatMessage({
                    id: `followAlong.disabled.${followAlongBlock
                      .replace('not-hafs', 'notHafs')
                      .replace('warsh-unaudited', 'warshUnaudited')
                      .replace('no-timings', 'noTimings')}`,
                    defaultMessage: 'Not available',
                  }),
                }
              )}
            </p>
          ) : null}

          {/* 2. visualiser */}
          {spectrumEnabled ? (
            <div className="w-full">
              <AudioBarsVisualizer
                audioId="audio"
                isPlaying={isPlaying}
                enabled={canAnalyse}
                model={visualizerModel}
              />
            </div>
          ) : null}

          {/* 3. seek */}
          <Range
            currentTime={currentTime}
            setCurrentTime={setCurrentTime}
            duration={duration}
            audioRef={audioRef}
          />

          {/* 4. transport */}
          <PlayerControls
            isPlaying={isPlaying}
            volumeRef={volumeRef}
            audioRef={audioRef}
            audioElement={audioElement}
            togglePlayPause={togglePlayPause}
            handlePreviousTrack={handlePreviousTrack}
            handleNextTrack={handleNextTrack}
            togglePlaylistOpen={togglePlaylistOpen}
            currentTrackId={currentTrack}
            tahfeezActiveRef={tahfeezActiveRef}
          />

          {/* 5. one metadata line */}
          <TrackInfo
            currentTrackId={currentTrack}
            duration={duration}
            currentTime={currentTime}
          />

          <PlaylistDialog
            isOpen={isOpen}
            setIsOpen={setIsOpen}
            setCurrentTrack={setCurrentTrack}
          />
        </div>
      )}
    </div>
  );
}
