import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'dotenv';

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require('@next/env') as typeof import('@next/env');
const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

type ScriptsToolingEnvMode = 'development' | 'production';

/** Env files a channel build reads: Preview builds use the development files, Production the production files. */
export function scriptsToolingEnvMode(channel: 'preview' | 'prod'): ScriptsToolingEnvMode {
  return channel === 'preview' ? 'development' : 'production';
}

export function loadScriptsToolingEnv(
  mode?: ScriptsToolingEnvMode,
): void {
  const development = mode
    ? mode === 'development'
    : process.env.VERCEL_ENV !== 'production'
      && process.env.VERCEL_ENV !== 'preview';
  loadEnvConfig(scriptsAppRoot, development, console, true);
}

/**
 * The same files and precedence as `loadScriptsToolingEnv` (`base` wins, then
 * `.env.<mode>.local`, `.env.local`, `.env.<mode>`, `.env`) without mutating
 * `process.env`; values are not `$`-expanded.
 */
export function readScriptsToolingEnv(
  base: Readonly<Record<string, string | undefined>>,
  options: Readonly<{ mode?: ScriptsToolingEnvMode; projectRoot?: string }> = {},
): Readonly<Record<string, string | undefined>> {
  const development = options.mode
    ? options.mode === 'development'
    : base.VERCEL_ENV !== 'production' && base.VERCEL_ENV !== 'preview';
  const mode = development ? 'development' : 'production';
  const environment: Record<string, string | undefined> = { ...base };
  for (const file of [`.env.${mode}.local`, '.env.local', `.env.${mode}`, '.env']) {
    let contents: string;
    try {
      contents = readFileSync(path.join(options.projectRoot ?? scriptsAppRoot, file), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    for (const [name, value] of Object.entries(parse(contents))) environment[name] ??= value;
  }
  return environment;
}
