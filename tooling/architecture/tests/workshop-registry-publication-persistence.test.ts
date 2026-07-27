import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const publicationRoot = resolve(
  root,
  'apps/workshop/src/modules/registry/server/publication',
);

const persistenceFiles = {
  facade: 'drizzle-persistence.ts',
  metadata: 'drizzle-persistence-metadata.ts',
  requests: 'drizzle-persistence-requests.ts',
  records: 'drizzle-persistence-records.ts',
  snapshots: 'drizzle-persistence-snapshots.ts',
} as const;

function source(file: string): string {
  return readFileSync(resolve(publicationRoot, file), 'utf8');
}

function lineCount(value: string): number {
  const lines = value.split(/\r?\n/u);
  return lines.at(-1) === '' ? lines.length - 1 : lines.length;
}

describe('Workshop Registry publication persistence structure', () => {
  it('keeps the public facade small and every private responsibility under budget', () => {
    const budgets: Readonly<Record<keyof typeof persistenceFiles, number>> = {
      facade: 175,
      metadata: 400,
      requests: 1_100,
      records: 1_150,
      snapshots: 1_000,
    };

    for (const [responsibility, file] of Object.entries(persistenceFiles)) {
      expect(
        lineCount(source(file)),
        `${responsibility} persistence exceeded its ${budgets[
          responsibility as keyof typeof persistenceFiles
        ]}-line budget`,
      ).toBeLessThanOrEqual(
        budgets[responsibility as keyof typeof persistenceFiles],
      );
    }
  });

  it('keeps operations in their owning private module behind one public facade', () => {
    const owners = {
      acquireWriterLock: persistenceFiles.records,
      claimNextRequest: persistenceFiles.requests,
      decodeObjectRow: persistenceFiles.records,
      decodeRequestRow: persistenceFiles.records,
      finalizePostCas: persistenceFiles.snapshots,
      hasPublishedReleases: persistenceFiles.metadata,
      hasQueuedRequests: persistenceFiles.metadata,
      lockNonterminalReleaseRequest: persistenceFiles.requests,
      lockPackageWithdrawalReservation: persistenceFiles.metadata,
      planIndexSnapshot: persistenceFiles.snapshots,
      prepareRequest: persistenceFiles.requests,
      readReleasePackageProjection: persistenceFiles.metadata,
      recordObjectVerified: persistenceFiles.snapshots,
      recordObjectWritten: persistenceFiles.snapshots,
      recordPreCasFailure: persistenceFiles.snapshots,
      recordSnapshotReady: persistenceFiles.snapshots,
      renewClaim: persistenceFiles.requests,
      requireLiveFence: persistenceFiles.requests,
    } as const;
    const privateFiles = Object.values(persistenceFiles)
      .filter((file) => file !== persistenceFiles.facade);

    for (const [operation, owner] of Object.entries(owners)) {
      const declarations = privateFiles.filter((file) => (
        new RegExp(`(?:async )?function ${operation}\\b`, 'u').test(source(file))
      ));
      expect(declarations, `${operation} must have one private owner`).toEqual([owner]);
    }

    const facade = source(persistenceFiles.facade);
    expect(facade).toContain(
      'export function createDrizzleRegistryPublicationPersistence()',
    );
    expect(facade).not.toMatch(/\b(?:async )?function (?:prepare|claim|plan|record|finalize)/u);
    expect(source('index.ts')).toContain("export * from './drizzle-persistence';");
    expect(source('index.ts')).not.toContain('drizzle-persistence-');
  });

  it('keeps private dependency direction acyclic and responsibility-specific', () => {
    const records = source(persistenceFiles.records);
    const metadata = source(persistenceFiles.metadata);
    const requests = source(persistenceFiles.requests);
    const snapshots = source(persistenceFiles.snapshots);

    expect(records).not.toMatch(
      /from '\.\/(?:drizzle-governance-producer|drizzle-persistence-(?:metadata|requests|snapshots))'/u,
    );
    expect(metadata).not.toMatch(
      /from '\.\/drizzle-persistence-(?:requests|snapshots)'/u,
    );
    expect(requests).not.toContain("from './drizzle-persistence-snapshots'");
    expect(snapshots).not.toContain("from './drizzle-persistence-metadata'");
    expect(snapshots).toContain(
      "import { requireLiveFence } from './drizzle-persistence-requests';",
    );
  });
});
