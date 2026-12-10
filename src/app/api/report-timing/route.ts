import { NextRequest, NextResponse } from 'next/server';

import { clientConfig, sanitizeHTML } from '@/utils';
import {
  getTransporter,
  isMailConfigured,
  mailOptions,
} from '@/utils/node-mailer';

const LIMIT = 5;
const WINDOW_MS = 60 * 1000;
const MAX_RATE_LIMIT_ENTRIES = 10_000;

const MAX_BODY_BYTES = 16 * 1024;
const MAX_SOURCE_LENGTH = 64;
const MAX_MOSHAF_ID_LENGTH = 100;
const MAX_DIRECTION_LENGTH = 32;
const MAX_COMMENT_LENGTH = 2000;
const MAX_DEEP_LINK_LENGTH = 500;

const VALID_DIRECTIONS = new Set(['early', 'late', 'other']);

const rateLimitMap = new Map<string, { count: number; lastReset: number }>();
let lastCleanup = 0;

const cleanupRateLimit = (now: number) => {
  if (
    now - lastCleanup < WINDOW_MS &&
    rateLimitMap.size <= MAX_RATE_LIMIT_ENTRIES
  ) {
    return;
  }
  lastCleanup = now;

  for (const [key, value] of rateLimitMap) {
    if (now - value.lastReset > WINDOW_MS) {
      rateLimitMap.delete(key);
    }
  }

  if (rateLimitMap.size > MAX_RATE_LIMIT_ENTRIES) {
    const excess = rateLimitMap.size - MAX_RATE_LIMIT_ENTRIES;
    let removed = 0;
    for (const key of rateLimitMap.keys()) {
      rateLimitMap.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
};

const getClientIp = (request: NextRequest): string => {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';

  return request.headers.get('x-real-ip')?.trim() || 'unknown';
};

const badRequest = (message: string, status: number) =>
  NextResponse.json({ message }, { status });

const isValidDeepLink = (value: string): boolean =>
  value.startsWith('/reciter/') ||
  value.startsWith('https://') ||
  value.startsWith('http://');

export async function POST(request: NextRequest) {
  if (!isMailConfigured) {
    return badRequest('Timing reports are not configured on this server.', 503);
  }

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return badRequest('Payload too large.', 413);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('Invalid JSON body', 400);
  }

  if (typeof body !== 'object' || body === null) {
    return badRequest('Invalid data', 422);
  }

  const {
    source,
    moshafId,
    surah,
    ayah,
    wordIndex,
    positionMs,
    leadMs,
    direction,
    comment,
    deepLink,
  } = body as Record<string, unknown>;

  if (
    typeof source !== 'string' ||
    typeof moshafId !== 'string' ||
    typeof surah !== 'number' ||
    typeof ayah !== 'number' ||
    (wordIndex !== null && typeof wordIndex !== 'number') ||
    typeof positionMs !== 'number' ||
    typeof leadMs !== 'number' ||
    typeof direction !== 'string' ||
    typeof comment !== 'string' ||
    typeof deepLink !== 'string'
  ) {
    return badRequest('Invalid data', 422);
  }

  const trimmedSource = source.trim();
  const trimmedMoshafId = moshafId.trim();
  const trimmedDirection = direction.trim().toLowerCase();
  const trimmedComment = comment.trim();
  const trimmedDeepLink = deepLink.trim();

  if (
    trimmedSource.length === 0 ||
    trimmedSource.length > MAX_SOURCE_LENGTH ||
    trimmedMoshafId.length === 0 ||
    trimmedMoshafId.length > MAX_MOSHAF_ID_LENGTH ||
    !Number.isInteger(surah) ||
    surah < 1 ||
    surah > 114 ||
    !Number.isInteger(ayah) ||
    ayah < 1 ||
    (wordIndex !== null && (!Number.isInteger(wordIndex) || wordIndex < 0)) ||
    !Number.isFinite(positionMs) ||
    positionMs < 0 ||
    !Number.isFinite(leadMs) ||
    leadMs < 0 ||
    trimmedDirection.length === 0 ||
    trimmedDirection.length > MAX_DIRECTION_LENGTH ||
    !VALID_DIRECTIONS.has(trimmedDirection) ||
    trimmedComment.length > MAX_COMMENT_LENGTH ||
    trimmedDeepLink.length === 0 ||
    trimmedDeepLink.length > MAX_DEEP_LINK_LENGTH ||
    !isValidDeepLink(trimmedDeepLink)
  ) {
    return badRequest('Invalid data', 422);
  }

  const now = Date.now();
  const ip = getClientIp(request);

  cleanupRateLimit(now);

  const userData = rateLimitMap.get(ip) ?? { count: 0, lastReset: now };

  if (now - userData.lastReset > WINDOW_MS) {
    userData.count = 0;
    userData.lastReset = now;
  }

  if (userData.count >= LIMIT) {
    return NextResponse.json(
      { message: 'Too many requests, please try again later.' },
      { status: 429, statusText: 'Too Many Requests' }
    );
  }

  userData.count += 1;
  rateLimitMap.set(ip, userData);

  try {
    const safeSource = sanitizeHTML(trimmedSource);
    const safeMoshafId = sanitizeHTML(trimmedMoshafId);
    const safeDirection = sanitizeHTML(trimmedDirection);
    const safeComment = sanitizeHTML(trimmedComment);
    const safeDeepLink = sanitizeHTML(trimmedDeepLink);
    const safeWordIndex = wordIndex === null ? 'none' : String(wordIndex);

    await getTransporter().sendMail({
      ...mailOptions,
      subject: `${clientConfig.APP_NAME} - timing report (Surah ${surah}, Ayah ${ayah})`,
      text: [
        `Timing report from ${clientConfig.APP_NAME}`,
        `Source: ${safeSource}`,
        `Moshaf: ${safeMoshafId}`,
        `Surah: ${surah}`,
        `Ayah: ${ayah}`,
        `Word index: ${safeWordIndex}`,
        `Position (ms): ${Math.round(positionMs)}`,
        `Lead (ms): ${Math.round(leadMs)}`,
        `Direction: ${safeDirection}`,
        `Comment: ${safeComment || '(none)'}`,
        `Link: ${trimmedDeepLink}`,
      ].join('\n'),
      html: `
        <section style="font-family: Arial, sans-serif; color: #333; padding: 20px;">
          <header><h1 style="color: #0066cc;">Timing report from ${clientConfig.APP_NAME}</h1></header>
          <p><strong>Source:</strong> ${safeSource}</p>
          <p><strong>Moshaf:</strong> ${safeMoshafId}</p>
          <p><strong>Surah:</strong> ${surah}</p>
          <p><strong>Ayah:</strong> ${ayah}</p>
          <p><strong>Word index:</strong> ${safeWordIndex}</p>
          <p><strong>Position (ms):</strong> ${Math.round(positionMs)}</p>
          <p><strong>Lead (ms):</strong> ${Math.round(leadMs)}</p>
          <p><strong>Direction:</strong> ${safeDirection}</p>
          <p><strong>Comment:</strong> ${safeComment || '(none)'}</p>
          <p><strong>Link:</strong> <a href="${safeDeepLink}">${safeDeepLink}</a></p>
        </section>`,
    });

    return NextResponse.json({ message: 'Timing report sent successfully' });
  } catch (error) {
    console.error('Failed to send timing report email', error);
    return badRequest('Failed to send timing report. Please try again.', 500);
  }
}
