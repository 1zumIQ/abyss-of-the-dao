import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse } from 'dotenv';
import { z } from 'zod';

/**
 * Deployment targets and where their configuration lives. Operations resolve
 * origins and environment files here instead of reading the working directory,
 * so every caller addresses the same files for the same target.
 */
export const targetSchema = z.enum(['preview', 'production']).describe('Deployment target');
export type Target = z.infer<typeof targetSchema>;

export const TARGET_SITE_ORIGINS: Readonly<Record<Target, string>> = {
  preview: 'https://preview.daoyuan.mayuworld.com',
  production: 'https://daoyuan.mayuworld.com',
};

export type TargetEnvironmentKind = 'cloudflare' | 'database';

/** `<workspace>/.env.<kind>.<target>`, the local operator file for one target. */
export function targetEnvironmentFile(workspaceRoot: string, kind: TargetEnvironmentKind, target: Target): string {
  return resolve(workspaceRoot, `.env.${kind}.${target}`);
}

/** Parses a target environment file without exporting it into `process.env`. */
export async function readTargetEnvironmentFile(
  workspaceRoot: string,
  kind: TargetEnvironmentKind,
  target: Target,
): Promise<Readonly<Record<string, string>> | null> {
  try {
    return parse(await readFile(targetEnvironmentFile(workspaceRoot, kind, target), 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** The Cloudflare zone for zone-scoped operations: the explicit value, else `CLOUDFLARE_ZONE_ID`. */
export function resolveCloudflareZoneId(
  zoneId: string | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  return zoneId?.trim() || environment.CLOUDFLARE_ZONE_ID?.trim() || null;
}
