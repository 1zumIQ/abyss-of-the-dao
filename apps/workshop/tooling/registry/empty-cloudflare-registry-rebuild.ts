import { z } from 'zod';

import {
  workshopDeploymentTargetSchema,
  type WorkshopDeploymentTarget,
} from '../deployment/contracts';

const decimalSchema = z.string().regex(/^(0|[1-9][0-9]*)$/u);

export const emptyCloudflareRegistryRebuildTableNames = Object.freeze([
  'workshop_package_release_registry_states',
  'workshop_registry_heads',
  'workshop_registry_objects',
  'workshop_registry_publication_requests',
  'workshop_registry_snapshots',
] as const);

const rebuildTableNames = new Set<string>(
  emptyCloudflareRegistryRebuildTableNames,
);

export type EmptyCloudflareRegistryRebuildMode = 'apply' | 'dry-run';

export type EmptyCloudflareRegistryRebuildCommand = Readonly<{
  target: WorkshopDeploymentTarget;
  mode: EmptyCloudflareRegistryRebuildMode;
}>;

export type EmptyCloudflareRegistryTableCount = Readonly<{
  table: string;
  count: string;
}>;

export type EmptyCloudflareRegistryDatabaseEvidence = Readonly<{
  tableCounts: readonly EmptyCloudflareRegistryTableCount[];
  activeRegistryRows: string;
  invalidRegistryRows: string;
}>;

export type EmptyCloudflareRegistryStorageEvidence = Readonly<{
  publicObjectCount: number;
  privateObjectCount: number;
}>;

export type EmptyCloudflareRegistryRebuildDependencies = Readonly<{
  inspectDatabase(): Promise<EmptyCloudflareRegistryDatabaseEvidence>;
  inspectStorage(): Promise<EmptyCloudflareRegistryStorageEvidence>;
  resetDatabase(): Promise<EmptyCloudflareRegistryDatabaseEvidence>;
}>;

export type EmptyCloudflareRegistryRebuildOutcome = Readonly<{
  mode: EmptyCloudflareRegistryRebuildMode;
  businessRowCount: number;
  registryRowCountBefore: number;
  registryRowCountAfter: number;
  publicObjectCount: number;
  privateObjectCount: number;
}>;

const USAGE = 'Usage: rebuild-empty-cloudflare-registry preview|production [--apply]';

export function parseEmptyCloudflareRegistryRebuildArguments(
  arguments_: readonly string[],
): EmptyCloudflareRegistryRebuildCommand {
  const commandArguments = arguments_[0] === '--'
    ? arguments_.slice(1)
    : arguments_;
  const target = workshopDeploymentTargetSchema.safeParse(commandArguments[0]);
  if (!target.success || commandArguments.length < 1 || commandArguments.length > 2) {
    throw new Error(USAGE);
  }
  const mode = commandArguments.length === 1
    ? 'dry-run'
    : commandArguments[1] === '--apply'
      ? 'apply'
      : null;
  if (mode === null) throw new Error(USAGE);
  return Object.freeze({ target: target.data, mode });
}

function safeCount(value: string): number {
  const count = Number(decimalSchema.parse(value));
  if (!Number.isSafeInteger(count)) {
    throw new Error('Workshop empty Registry rebuild evidence is invalid');
  }
  return count;
}

export function validateEmptyCloudflareRegistryRebuildEvidence(
  database: EmptyCloudflareRegistryDatabaseEvidence,
  storage: EmptyCloudflareRegistryStorageEvidence,
  target: WorkshopDeploymentTarget,
): Readonly<{ businessRowCount: number; registryRowCount: number }> {
  let businessRowCount = 0;
  let registryRowCount = 0;
  const observedTables = new Set<string>();
  for (const row of database.tableCounts) {
    if (!/^workshop_[a-z0-9_]+$/u.test(row.table) || observedTables.has(row.table)) {
      throw new Error('Workshop empty Registry rebuild evidence is invalid');
    }
    observedTables.add(row.table);
    const count = safeCount(row.count);
    if (rebuildTableNames.has(row.table)) registryRowCount += count;
    else businessRowCount += count;
  }
  if (
    emptyCloudflareRegistryRebuildTableNames.some(
      (table) => !observedTables.has(table),
    )
  ) {
    throw new Error('Workshop empty Registry rebuild evidence is incomplete');
  }
  if (businessRowCount !== 0) {
    throw new Error('Workshop core business data is not empty');
  }
  if (safeCount(database.activeRegistryRows) !== 0) {
    throw new Error('Workshop Registry has active publication work');
  }
  if (safeCount(database.invalidRegistryRows) !== 0) {
    throw new Error('Workshop Registry contains non-bootstrap history');
  }
  if (
    !Number.isSafeInteger(storage.publicObjectCount)
    || !Number.isSafeInteger(storage.privateObjectCount)
    || storage.publicObjectCount < 0
    || storage.privateObjectCount < 0
  ) {
    throw new Error('Workshop R2 inventory is invalid');
  }
  if (storage.publicObjectCount !== 0 || storage.privateObjectCount !== 0) {
    throw new Error(`Workshop ${target} R2 is not empty`);
  }
  return Object.freeze({ businessRowCount, registryRowCount });
}

export async function rebuildEmptyCloudflareRegistry(
  command: EmptyCloudflareRegistryRebuildCommand,
  dependencies: EmptyCloudflareRegistryRebuildDependencies,
): Promise<EmptyCloudflareRegistryRebuildOutcome> {
  const [database, storage] = await Promise.all([
    dependencies.inspectDatabase(),
    dependencies.inspectStorage(),
  ]);
  const before = validateEmptyCloudflareRegistryRebuildEvidence(
    database,
    storage,
    command.target,
  );
  if (command.mode === 'dry-run') {
    return Object.freeze({
      mode: command.mode,
      businessRowCount: before.businessRowCount,
      registryRowCountBefore: before.registryRowCount,
      registryRowCountAfter: before.registryRowCount,
      publicObjectCount: storage.publicObjectCount,
      privateObjectCount: storage.privateObjectCount,
    });
  }

  const afterDatabase = await dependencies.resetDatabase();
  const after = validateEmptyCloudflareRegistryRebuildEvidence(
    afterDatabase,
    storage,
    command.target,
  );
  if (after.registryRowCount !== 0) {
    throw new Error('Workshop Registry rebuild reset did not complete');
  }
  return Object.freeze({
    mode: command.mode,
    businessRowCount: after.businessRowCount,
    registryRowCountBefore: before.registryRowCount,
    registryRowCountAfter: after.registryRowCount,
    publicObjectCount: storage.publicObjectCount,
    privateObjectCount: storage.privateObjectCount,
  });
}
