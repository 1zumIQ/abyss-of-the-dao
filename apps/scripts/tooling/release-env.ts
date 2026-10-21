import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ScriptChannel } from './build-script-assets';

export type ReleaseEnvValueResolution = {
  value: string;
  source: string;
};

const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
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

function environmentNameForChannel(channel: ScriptChannel): string {
  return channel === 'prod' ? 'production' : 'preview';
}
