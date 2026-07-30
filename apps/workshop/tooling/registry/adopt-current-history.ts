import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type * as NextEnv from '@next/env';
import { z } from 'zod';

import {
  readDymodTrustedPublicKeyRegistry,
} from '@/modules/dymod/server/signing-config';
import {
  resolveWorkshopPublicationRuntimeConfiguration,
} from '@/modules/publication/server/runtime-config';
import {
  createDrizzleRegistryHistoryAdoptionPersistence,
} from '@/modules/registry/server/drizzle-history-adoption';
import {
  createWorkshopRegistryHistoryAdoptionService,
  WorkshopRegistryHistoryAdoptionError,
} from '@/modules/registry/server/history-adoption';
import {
  createVercelRegistryReadinessBlobPort,
} from '@/platform/blob/server/vercel-blob-adapter';
import {
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';
import {
  withWorkshopDb,
} from '@/platform/database/server';
import {
  readWorkshopMigrationPlan,
} from '../database/migration-contract';
import {
  createWorkshopRegistryHistoryAdoptionSource,
} from './history-adoption-source';

const { loadEnvConfig } = createRequire(import.meta.url)('@next/env') as typeof NextEnv;
const workshopAppRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const targetSchema = z.enum(['preview', 'production']);

type Command = Readonly<{
  target: z.infer<typeof targetSchema>;
  mode: 'dry-run' | 'apply';
}>;

function fail(): never {
  throw new Error('Workshop Registry history adoption arguments are invalid');
}

export function parseWorkshopRegistryHistoryAdoptionArguments(
  arguments_: readonly string[],
): Command {
  const target = targetSchema.safeParse(arguments_[0]);
  if (!target.success || arguments_.length < 1 || arguments_.length > 2) {
    return fail();
  }
  const mode = arguments_.length === 1
    ? 'dry-run'
    : arguments_[1] === '--apply'
      ? 'apply'
      : fail();
  return Object.freeze({ target: target.data, mode });
}

function targetEnvironment(
  target: Command['target'],
  environment: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string | undefined>> {
  return Object.freeze({
    ...environment,
    VERCEL_ENV: target,
  });
}

export async function adoptWorkshopRegistryCurrentHistory(
  command: Command,
  environment: Readonly<Record<string, string | undefined>>,
) {
  const targetEnv = targetEnvironment(command.target, environment);
  const publication = resolveWorkshopPublicationRuntimeConfiguration(targetEnv);
  const blobConfig = resolveWorkshopRuntimeBlobConfig(targetEnv);
  const source = createWorkshopRegistryHistoryAdoptionSource({
    environment: command.target,
    publicOrigin: publication.publicOrigin,
    blob: createVercelRegistryReadinessBlobPort(blobConfig),
    trustedPublicKeys: readDymodTrustedPublicKeyRegistry(targetEnv),
  });
  const persistence = createDrizzleRegistryHistoryAdoptionPersistence({
    execute: (operation) => withWorkshopDb(operation, targetEnv),
    expectedJournal: readWorkshopMigrationPlan().map((migration, index) => (
      Object.freeze({
        id: String(index + 1),
        hash: migration.hash,
        createdAt: String(migration.folderMillis),
      })
    )),
  });
  const service = createWorkshopRegistryHistoryAdoptionService(
    source,
    persistence,
  );
  return command.mode === 'apply'
    ? service.apply()
    : service.prepare();
}

export function formatWorkshopRegistryHistoryAdoptionFailure(
  error: unknown,
): string {
  if (!(error instanceof WorkshopRegistryHistoryAdoptionError)) {
    return 'Workshop Registry history adoption failed';
  }
  return error.operatorStage === undefined
    ? error.code
    : `${error.code}:${error.operatorStage}`;
}

async function main(): Promise<void> {
  const { combinedEnv } = loadEnvConfig(
    workshopAppRoot,
    true,
    { info: () => undefined, error: () => undefined },
    true,
  );
  const command = parseWorkshopRegistryHistoryAdoptionArguments(
    process.argv.slice(2),
  );
  const result = await adoptWorkshopRegistryCurrentHistory(
    command,
    combinedEnv,
  );
  console.log(JSON.stringify({
    target: result.environment,
    mode: command.mode,
    generation: result.generation,
    changed: result.changed,
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(formatWorkshopRegistryHistoryAdoptionFailure(error));
    process.exitCode = 1;
  });
}
