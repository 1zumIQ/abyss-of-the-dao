import { createHash } from 'node:crypto';
import {
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { workshopPrelaunchCatalogReference } from './database-catalog-reference';

export type CatalogRuntimeReference = Readonly<{
  pglite: string;
  embeddedPostgres: string;
  drizzleOrm: string;
}>;

export type CatalogRuntimeProvenance = Readonly<{
  pglite: string;
  drizzleOrm: string;
}>;

export type CatalogReferenceShape = Omit<
  typeof workshopPrelaunchCatalogReference,
  'runtime'
> & { runtime: CatalogRuntimeReference };

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const databasePackageRoot = resolve(moduleDirectory, '../..');

const packageManifestSchema = z.object({ version: z.string() });

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Reads the resolved catalog-affecting dependency versions from this package's
 * installed dependency manifests. The manifests are the actual runtime evidence;
 * no lockfile parsing is involved.
 */
export async function readCatalogRuntimeProvenance(
  packageRoot = databasePackageRoot,
): Promise<CatalogRuntimeProvenance> {
  const readVersion = async (packageName: string): Promise<string> => {
    const manifest = packageManifestSchema.parse(JSON.parse(await readFile(
      resolve(packageRoot, 'node_modules', packageName, 'package.json'),
      'utf8',
    )) as unknown);
    return manifest.version;
  };
  try {
    return {
      pglite: await readVersion('@electric-sql/pglite'),
      drizzleOrm: await readVersion('drizzle-orm'),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read the installed catalog runtime manifests: ${message}; `
      + 'run pnpm install before verifying.',
      { cause: error },
    );
  }
}

/**
 * How to re-pin the runtime once its resolved versions change: record the new
 * versions in both references, then prove the catalog still matches them.
 */
const REPIN_RUNTIME = 're-pin `runtime` in packages/database/tooling/workshop/'
  + 'database-catalog-reference.ts and database-consolidation-reference.json, '
  + 'then confirm parity with pnpm --filter @daoyuan/database db:verify-rebaseline.';

/** Asserts the catalog reader file hash against the pinned provenance. */
export async function assertCatalogReaderProvenance(
  sourcePath: string,
  expectedSha256: string,
): Promise<string> {
  const actualSha256 = sha256(await readFile(sourcePath));
  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `Catalog reader changed without refreshing its provenance: ${sourcePath}; `
      + `update generator.sourceSha256 deliberately, then ${REPIN_RUNTIME}`,
    );
  }
  return actualSha256;
}

/** Asserts resolved dependency versions against the pinned runtime contract. */
export function assertCatalogRuntimeProvenance(
  provenance: CatalogRuntimeProvenance,
  runtime: CatalogRuntimeReference,
): void {
  const mismatches: string[] = [];
  if (provenance.pglite !== runtime.pglite) {
    mismatches.push(
      `@electric-sql/pglite ${runtime.pglite} -> ${provenance.pglite}`,
    );
  }
  if (provenance.drizzleOrm !== runtime.drizzleOrm) {
    mismatches.push(
      `drizzle-orm ${runtime.drizzleOrm} -> ${provenance.drizzleOrm}`,
    );
  }
  if (mismatches.length > 0) {
    throw new Error(
      `Catalog runtime provenance changed: ${mismatches.join(', ')}; ${REPIN_RUNTIME}`,
    );
  }
}

/** Normalizes a raw server version string to its `major.minor` prefix. */
export function normalizeEmbeddedPostgresVersion(serverVersion: string): string {
  return /^\d+\.\d+/u.exec(serverVersion)?.[0] ?? serverVersion;
}

/** Asserts the PGlite embedded server version against the pinned minor. */
export function assertEmbeddedPostgresVersion(
  serverVersion: string,
  expected: string,
): string {
  const normalized = normalizeEmbeddedPostgresVersion(serverVersion);
  if (normalized !== expected) {
    throw new Error(
      `Embedded PostgreSQL version changed: ${normalized} expected ${expected}; ${REPIN_RUNTIME}`,
    );
  }
  return normalized;
}

function serializeJsonValue(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(/"([A-Za-z][A-Za-z0-9]*)":/gu, '$1:')
    .replace(/"([^"\\]*)"/gu, (_match, inner: string) => (
      `'${inner.replace(/'/gu, "\\'")}'`
    ));
}

/**
 * Canonical TypeScript serialization of the reference fixture. The committed
 * fixture file must stay byte-identical to this output for unchanged values.
 */
export function serializeWorkshopPrelaunchCatalogReference(
  reference: CatalogReferenceShape,
): string {
  const { summary, ...rest } = reference;
  const restBody = serializeJsonValue(rest).split('\n').slice(1, -1);
  restBody[restBody.length - 1] += ',';
  const summaryBody = serializeJsonValue(summary).split('\n').slice(1, -1);
  return [
    "import type { WorkshopCatalogSummary } from './database-catalog';",
    '',
    'export const workshopPrelaunchCatalogReference = {',
    ...restBody,
    '  summary: {',
    ...summaryBody,
    '  } satisfies WorkshopCatalogSummary,',
    '} as const;',
    '',
  ].join('\n');
}

/**
 * Re-pins the runtime contract in the reference fixture file. Only the runtime
 * section changes; the source/generator/summary pins pass through untouched.
 * The write is atomic (same-directory temporary file + rename) and never runs
 * before the caller has proven catalog parity.
 */
export async function refreshCatalogRuntimeReference(
  referenceFilePath: string,
  reference: CatalogReferenceShape,
  newRuntime: CatalogRuntimeReference,
): Promise<void> {
  const nextText = serializeWorkshopPrelaunchCatalogReference({
    ...reference,
    runtime: newRuntime,
  });
  const temporaryPath = `${referenceFilePath}.refresh-${process.pid}`;
  try {
    await writeFile(temporaryPath, nextText, 'utf8');
    await rename(temporaryPath, referenceFilePath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}
