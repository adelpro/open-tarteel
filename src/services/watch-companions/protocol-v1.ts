/** Shared phone/watch message contract. Keep aligned with protocol-v1.schema.json. */

export type WatchTrack = {
  reciterId: string;
  moshafId: string;
  surahId: string;
  surahName: string;
  reciterName: string;
  hasTimings: boolean;
};

export type WatchPlaybackState = {
  version: 1;
  type: 'state';
  sessionId: string;
  sequence: number;
  sentAt: string;
  playback: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  source: 'phone' | 'watch';
  track: WatchTrack | null;
  positionSeconds: number | null;
  durationSeconds: number | null;
};

export type WatchLibraryItem = {
  trackId: string;
  track: WatchTrack;
  phoneDownloaded: boolean;
  watchStatus: 'not-downloaded' | 'transferring' | 'ready' | 'failed';
  bytes: number;
  transferProgress?: number | null;
};

export type WatchLibrarySnapshot = {
  version: 1;
  type: 'library';
  sessionId: string;
  sequence: number;
  sentAt: string;
  page: number;
  totalPages: number;
  tracks: WatchLibraryItem[];
};

export type WatchPalette = 'warm' | 'classic' | 'night';

/** Theme the phone uses, so the watch can render the same palette. */
export type WatchThemeMessage = {
  version: 1;
  type: 'theme';
  palette: WatchPalette;
  dark: boolean;
  sentAt: string;
};

export type WatchCommand = {
  version: 1;
  type: 'command';
  sessionId: string;
  commandId: string;
  issuedAt: string;
  action: 'play' | 'pause' | 'next' | 'previous' | 'seek' | 'transfer-track';
  positionSeconds?: number;
  trackId?: string;
};

export type WatchAcknowledgement = {
  version: 1;
  type: 'ack';
  sessionId: string;
  commandId: string;
  result: 'accepted' | 'rejected';
  reason?:
    | 'no-session'
    | 'stale-session'
    | 'unsupported'
    | 'invalid-position'
    | 'unavailable'
    | 'not-downloaded'
    | 'storage-full';
  state: WatchPlaybackState;
};

export type WatchMessage =
  | WatchPlaybackState
  | WatchLibrarySnapshot
  | WatchThemeMessage
  | WatchCommand
  | WatchAcknowledgement;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SURAH_ID_PATTERN = /^(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-4])$/;
const DATE_TIME_PATTERN =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
const MAX_SEEK_POSITION_SECONDS = 24 * 60 * 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isDateTime(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    DATE_TIME_PATTERN.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTrack(value: unknown): value is WatchTrack {
  if (!isRecord(value)) return false;
  return (
    hasOnlyKeys(value, [
      'reciterId',
      'moshafId',
      'surahId',
      'surahName',
      'reciterName',
      'hasTimings',
    ]) &&
    isNonEmptyString(value.reciterId) &&
    isNonEmptyString(value.moshafId) &&
    typeof value.surahId === 'string' &&
    SURAH_ID_PATTERN.test(value.surahId) &&
    typeof value.surahName === 'string' &&
    value.surahName.length > 0 &&
    value.surahName.length <= 120 &&
    typeof value.reciterName === 'string' &&
    value.reciterName.length > 0 &&
    value.reciterName.length <= 160 &&
    typeof value.hasTimings === 'boolean'
  );
}

function isPlaybackState(value: unknown): value is WatchPlaybackState {
  if (!isRecord(value)) return false;
  return (
    hasOnlyKeys(value, [
      'version',
      'type',
      'sessionId',
      'sequence',
      'sentAt',
      'playback',
      'source',
      'track',
      'positionSeconds',
      'durationSeconds',
    ]) &&
    value.version === 1 &&
    value.type === 'state' &&
    isUuid(value.sessionId) &&
    typeof value.sequence === 'number' &&
    Number.isInteger(value.sequence) &&
    (value.sequence as number) >= 0 &&
    isDateTime(value.sentAt) &&
    ['idle', 'loading', 'playing', 'paused', 'error'].includes(
      value.playback as string
    ) &&
    ['phone', 'watch'].includes(value.source as string) &&
    (value.track === null || isTrack(value.track)) &&
    (value.positionSeconds === null ||
      isNonNegativeNumber(value.positionSeconds)) &&
    (value.durationSeconds === null ||
      isNonNegativeNumber(value.durationSeconds))
  );
}

function isLibraryItem(value: unknown): value is WatchLibraryItem {
  if (!isRecord(value)) return false;
  return (
    hasOnlyKeys(value, [
      'trackId',
      'track',
      'phoneDownloaded',
      'watchStatus',
      'bytes',
      'transferProgress',
    ]) &&
    isNonEmptyString(value.trackId) &&
    isTrack(value.track) &&
    typeof value.phoneDownloaded === 'boolean' &&
    ['not-downloaded', 'transferring', 'ready', 'failed'].includes(
      value.watchStatus as string
    ) &&
    typeof value.bytes === 'number' &&
    Number.isInteger(value.bytes) &&
    (value.bytes as number) >= 0 &&
    (value.transferProgress === undefined ||
      value.transferProgress === null ||
      (typeof value.transferProgress === 'number' &&
        Number.isFinite(value.transferProgress) &&
        value.transferProgress >= 0 &&
        value.transferProgress <= 1))
  );
}

function isLibrary(value: unknown): value is WatchLibrarySnapshot {
  if (!isRecord(value)) return false;
  return (
    hasOnlyKeys(value, [
      'version',
      'type',
      'sessionId',
      'sequence',
      'sentAt',
      'page',
      'totalPages',
      'tracks',
    ]) &&
    value.version === 1 &&
    value.type === 'library' &&
    isUuid(value.sessionId) &&
    typeof value.sequence === 'number' &&
    Number.isInteger(value.sequence) &&
    (value.sequence as number) >= 0 &&
    isDateTime(value.sentAt) &&
    typeof value.page === 'number' &&
    Number.isInteger(value.page) &&
    (value.page as number) >= 0 &&
    typeof value.totalPages === 'number' &&
    Number.isInteger(value.totalPages) &&
    (value.totalPages as number) >= 0 &&
    Array.isArray(value.tracks) &&
    value.tracks.length <= 50 &&
    value.tracks.every((item) => isLibraryItem(item))
  );
}

function isTheme(value: unknown): value is WatchThemeMessage {
  if (!isRecord(value)) return false;
  return (
    hasOnlyKeys(value, ['version', 'type', 'palette', 'dark', 'sentAt']) &&
    value.version === 1 &&
    value.type === 'theme' &&
    ['warm', 'classic', 'night'].includes(value.palette as string) &&
    typeof value.dark === 'boolean' &&
    isDateTime(value.sentAt)
  );
}

function isCommand(value: unknown): value is WatchCommand {
  if (!isRecord(value)) return false;
  const action = value.action;
  const hasPosition = Object.hasOwn(value, 'positionSeconds');
  const hasTrack = Object.hasOwn(value, 'trackId');
  return (
    hasOnlyKeys(value, [
      'version',
      'type',
      'sessionId',
      'commandId',
      'issuedAt',
      'action',
      'positionSeconds',
      'trackId',
    ]) &&
    value.version === 1 &&
    value.type === 'command' &&
    isUuid(value.sessionId) &&
    isUuid(value.commandId) &&
    isDateTime(value.issuedAt) &&
    ['play', 'pause', 'next', 'previous', 'seek', 'transfer-track'].includes(
      action as string
    ) &&
    (action === 'seek'
      ? hasPosition &&
        isNonNegativeNumber(value.positionSeconds) &&
        value.positionSeconds <= MAX_SEEK_POSITION_SECONDS
      : !hasPosition) &&
    (action === 'transfer-track'
      ? hasTrack && isNonEmptyString(value.trackId)
      : !hasTrack)
  );
}

function isAcknowledgement(value: unknown): value is WatchAcknowledgement {
  if (!isRecord(value)) return false;
  const reasons = [
    'no-session',
    'stale-session',
    'unsupported',
    'invalid-position',
    'unavailable',
    'not-downloaded',
    'storage-full',
  ];
  return (
    hasOnlyKeys(value, [
      'version',
      'type',
      'sessionId',
      'commandId',
      'result',
      'reason',
      'state',
    ]) &&
    value.version === 1 &&
    value.type === 'ack' &&
    isUuid(value.sessionId) &&
    isUuid(value.commandId) &&
    ['accepted', 'rejected'].includes(value.result as string) &&
    (value.result === 'rejected'
      ? reasons.includes(value.reason as string)
      : value.reason === undefined ||
        reasons.includes(value.reason as string)) &&
    isPlaybackState(value.state)
  );
}

/** True when an unknown value conforms to one of the v1 transport messages. */
export function isWatchMessage(value: unknown): value is WatchMessage {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'state':
      return isPlaybackState(value);
    case 'library':
      return isLibrary(value);
    case 'theme':
      return isTheme(value);
    case 'command':
      return isCommand(value);
    case 'ack':
      return isAcknowledgement(value);
    default:
      return false;
  }
}

/** Parse JSON received from a native transport; malformed or future messages return null. */
export function parseWatchMessage(payload: string): WatchMessage | null {
  try {
    const value: unknown = JSON.parse(payload);
    return isWatchMessage(value) ? value : null;
  } catch {
    return null;
  }
}
