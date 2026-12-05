#!/usr/bin/env node
/**
 * Fetch the pinned QUD Warsh corpus and verify it before it can be built.
 * `--check` verifies the local copy without network access.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { WARSH_TEXT } from './sources.mjs';

const sha256 = (value) =>
  createHash('sha256').update(value).digest('hex');

const checkOnly = process.argv.includes('--check');

const verify = (buffer) => {
  const digest = sha256(buffer);
  if (digest !== WARSH_TEXT.sha256) {
    throw new Error(
      `${WARSH_TEXT.id}: expected ${WARSH_TEXT.sha256}, got ${digest}`
    );
  }
  return buffer;
};

if (checkOnly) {
  const buffer = verify(await readFile(WARSH_TEXT.path));
  console.log(`verified ${WARSH_TEXT.path} (${buffer.length} bytes)`);
} else {
  const response = await fetch(WARSH_TEXT.url, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) {
    throw new Error(`${WARSH_TEXT.id}: HTTP ${response.status}`);
  }
  const body = await response.json();
  if (typeof body.content !== 'string' || body.encoding !== 'base64') {
    throw new Error(`${WARSH_TEXT.id}: unexpected GitHub blob response`);
  }
  const buffer = verify(Buffer.from(body.content, 'base64'));
  await mkdir(dirname(WARSH_TEXT.path), { recursive: true });
  await writeFile(WARSH_TEXT.path, buffer);
  console.log(`wrote ${WARSH_TEXT.path} (${buffer.length} bytes)`);
}
