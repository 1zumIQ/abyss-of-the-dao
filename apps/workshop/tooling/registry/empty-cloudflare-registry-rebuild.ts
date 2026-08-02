import { z } from 'zod';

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

const USAGE = 'Usage: pnpm registry:rebuild-empty:cloudflare:preview [--apply]';

export function parseEmptyCloudflareRegistryRebuildArguments(
  arguments_: readonly string[],
): EmptyCloudflareRegistryRebuildMode {
  const commandArguments = arguments_[0] === '--'
    ? arguments_.slice(1)
    : arguments_;
  if (commandArguments.length === 0) return 'dry-run';
  if (commandArguments.length === 1 && commandArguments[0] === '--apply') {
    return 'apply';
  }
  throw new Error(USAGE);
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
    throw new Error('Workshop Preview R2 is not empty');
  }
  return Object.freeze({ businessRowCount, registryRowCount });
}

export async function rebuildEmptyCloudflareRegistry(
  mode: EmptyCloudflareRegistryRebuildMode,
  dependencies: EmptyCloudflareRegistryRebuildDependencies,
): Promise<EmptyCloudflareRegistryRebuildOutcome> {
  const [database, storage] = await Promise.all([
    dependencies.inspectDatabase(),
    dependencies.inspectStorage(),
  ]);
  const before = validateEmptyCloudflareRegistryRebuildEvidence(database, storage);
  if (mode === 'dry-run') {
    return Object.freeze({
      mode,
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
  );
  if (after.registryRowCount !== 0) {
    throw new Error('Workshop Registry rebuild reset did not complete');
  }
  return Object.freeze({
    mode,
    businessRowCount: after.businessRowCount,
    registryRowCountBefore: before.registryRowCount,
    registryRowCountAfter: after.registryRowCount,
    publicObjectCount: storage.publicObjectCount,
    privateObjectCount: storage.privateObjectCount,
  });
}
