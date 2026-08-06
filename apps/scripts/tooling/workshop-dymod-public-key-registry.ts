import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse as parseDotenv } from 'dotenv';

import type { ScriptChannel } from './build-script-assets';

export const WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV =
  'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY';

export type WorkshopDymodPublicKeyRegistryResolution = {
  value: string;
  source: string;
};

const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const monorepoRoot = path.resolve(scriptsAppRoot, '..', '..');

export function resolveWorkshopDymodPublicKeyRegistry(
  channel: ScriptChannel,
  envFiles: readonly string[] = workshopDymodPublicKeyRegistryEnvFiles(channel),
): WorkshopDymodPublicKeyRegistryResolution | undefined {
  const explicit = process.env[WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV];
  if (explicit !== undefined && explicit !== '') {
    return { value: explicit, source: 'environment' };
  }
  for (const file of envFiles) {
    if (!fs.existsSync(file)) continue;
    const value = parseDotenv(
      fs.readFileSync(file, 'utf8'),
    )[WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV];
    if (value !== undefined && value !== '') {
      return { value, source: path.relative(monorepoRoot, file) };
    }
  }
  return undefined;
}

export function workshopDymodPublicKeyRegistryEnvFileHints(
  channel: ScriptChannel,
): readonly string[] {
  const environment = environmentNameForChannel(channel);
  return [
    `apps/scripts/.env.${environment}.local`,
    `apps/workshop/.env.cloudflare.${environment}`,
  ];
}

function workshopDymodPublicKeyRegistryEnvFiles(
  channel: ScriptChannel,
): readonly string[] {
  const environment = environmentNameForChannel(channel);
  return [
    path.join(scriptsAppRoot, `.env.${environment}.local`),
    path.join(monorepoRoot, 'apps', 'workshop', `.env.cloudflare.${environment}`),
  ];
}

function environmentNameForChannel(channel: ScriptChannel): string {
  return channel === 'prod' ? 'production' : 'preview';
}
