/**
 * Runs the Gradle wrapper for the Android host and the Wear OS app.
 * Usage: node scripts/build-android.mjs [phone] [wear]
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDirectory = path.join(root, 'android');
const requested = process.argv
  .slice(2)
  .filter((name) => ['phone', 'wear'].includes(name));
const targets = requested.length > 0 ? requested : ['phone', 'wear'];
const tasks = targets.map((target) => `:${target}:assembleDebug`);
const isWindows = process.platform === 'win32';
const wrapper = path.join(
  androidDirectory,
  isWindows ? 'gradlew.bat' : 'gradlew'
);

const environment = { ...process.env };
if (!environment.ANDROID_HOME && !environment.ANDROID_SDK_ROOT) {
  const candidates = [
    process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    process.env.HOME && path.join(process.env.HOME, 'Android', 'Sdk'),
    process.env.HOME &&
      path.join(process.env.HOME, 'Library', 'Android', 'sdk'),
  ].filter(Boolean);
  const sdk = candidates.find((directory) =>
    existsSync(path.join(directory, 'platforms'))
  );
  if (sdk) {
    environment.ANDROID_HOME = sdk;
    environment.ANDROID_SDK_ROOT = sdk;
  }
}

const result = spawnSync(isWindows ? `"${wrapper}"` : wrapper, tasks, {
  cwd: androidDirectory,
  env: environment,
  stdio: 'inherit',
  shell: isWindows,
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
