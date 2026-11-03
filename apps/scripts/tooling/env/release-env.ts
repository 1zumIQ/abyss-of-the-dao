import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseDotenv } from 'dotenv';

import type { ScriptChannel } from '../build/build-script-assets';

export type ReleaseEnvValueResolution = {
  value: string;
  source: string;
};

const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const monorepoRoot = path.resolve(scriptsAppRoot, '..', '..');

/** Monorepo-relative env files a release channel reads, in precedence order. */
export function releaseEnvFileHints(channel: ScriptChannel): readonly string[] {
  const environment = environmentNameForChannel(channel);
  return [
    `apps/scripts/.env.${environment}.local`,
    `apps/workshop/.env.cloudflare.${environment}`,
  ];
}

export function releaseEnvFiles(channel: ScriptChannel): readonly string[] {
  return releaseEnvFileHints(channel).map((file) => path.join(monorepoRoot, file));
}

/**
 * Every non-empty value of `name` in precedence order: the process environment
 * first, then each existing env file.
 */
export function readReleaseEnvValues(
  name: string,
  envFiles: readonly string[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ReleaseEnvValueResolution[] {
  const values: ReleaseEnvValueResolution[] = [];
  const explicit = environment[name];
  if (explicit !== undefined && explicit !== '') {
    values.push({ value: explicit, source: 'environment' });
  }
  for (const file of envFiles) {
    if (!fs.existsSync(file)) continue;
    const value = parseDotenv(fs.readFileSync(file, 'utf8'))[name];
    if (value !== undefined && value !== '') {
      values.push({ value, source: path.relative(monorepoRoot, file) });
    }
  }
  return values;
}

function environmentNameForChannel(channel: ScriptChannel): string {
  return channel === 'prod' ? 'production' : 'preview';
}
