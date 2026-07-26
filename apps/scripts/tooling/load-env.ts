import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require('@next/env') as typeof import('@next/env');
const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export type ScriptsToolingEnvMode = 'development' | 'production';

export function loadScriptsToolingEnv(
  mode?: ScriptsToolingEnvMode,
): void {
  const development = mode
    ? mode === 'development'
    : process.env.VERCEL_ENV !== 'production'
      && process.env.VERCEL_ENV !== 'preview';
  loadEnvConfig(scriptsAppRoot, development, console, true);
}
