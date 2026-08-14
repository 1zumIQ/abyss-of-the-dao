import { describe, expect, it } from 'vitest';

import type { FullRecordedMigrationJournalRow } from './migration-plumbing';
import {
  evaluateWorkshopRebaselineGates,
  parseWorkshopRebaselineArguments,
  type WorkshopRebaselineGateInput,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';

const sourceJournal = Object.freeze([
  Object.freeze({ id: '1', hash: 'a'.repeat(64), createdAt: '1' }),
  Object.freeze({ id: '2', hash: 'b'.repeat(64), createdAt: '2' }),
]) satisfies readonly FullRecordedMigrationJournalRow[];
const targetJournal = Object.freeze([
  Object.freeze({ id: '1', hash: 'c'.repeat(64), createdAt: '3' }),
  Object.freeze({ id: '2', hash: 'd'.repeat(64), createdAt: '4' }),
]) satisfies readonly FullRecordedMigrationJournalRow[];

const previewTarget = Object.freeze({
  environment: 'preview',
  platform: 'cloudflare',
  neonProjectId: 'polished-frog-76125629',
  databaseName: 'neondb',
  sourceCatalog: Object.freeze({
    manifestSha256: 'source-catalog',
    tableCount: 46,
    objectCount: 419,
  }),
  cloudflare: Object.freeze({
    workerName: 'daoyuan-workshop-preview',
    publicBucketName: 'daoyuan-workshop-preview-public',
    privateBucketName: 'daoyuan-workshop-preview-private',
    hyperdriveId: 'a'.repeat(32),
    validationWorkflowName: 'daoyuan-workshop-preview-validation',
    publicationWorkflowName: 'daoyuan-workshop-preview-publication',
  }),
} satisfies WorkshopRebaselineTarget);

function gateInput(
  overrides: Partial<WorkshopRebaselineGateInput> = {},
): WorkshopRebaselineGateInput {
  return {
    collectionBlockers: [],
    identity: {
      environment: 'preview',
      platform: 'cloudflare',
      neonProjectId: 'polished-frog-76125629',
      databaseName: 'neondb',
      endpointId: 'ep-preview',
      roleName: 'neondb_owner',
      cloudflareAccountId: 'a'.repeat(32),
      cloudflareWorkerName: 'daoyuan-workshop-preview',
      cloudflareProviderReadbackExact: true,
      bucketsResolvedExactly: true,
      counterpartIdentityCollision: false,
    },
    database: {
      journalRows: sourceJournal,
      catalogManifestSha256: 'source-catalog',
      catalogTableCount: 46,
      catalogObjectCount: 419,
      nonIdleClientConnections: 0,
      openTransactions: 0,
      nonTerminalWorkCount: 0,
      counterpartLedgerRowCount: 0,
    },
    cloudflare: {
      activeWorkflowCount: 0,
    },
    capabilities: {
      exactPurgeInventory: 'verified',
      emptyRegistryRebuild: 'available',
    },
    expected: {
      sourceJournalRows: sourceJournal,
      targetJournalRows: targetJournal,
      targetCatalogManifestSha256: 'target-catalog',
      targetCatalogTableCount: 42,
    },
    ...overrides,
  };
}

describe('Workshop rebaseline contract', () => {
  it('defaults to dry-run and accepts only the explicit apply flag', () => {
    expect(parseWorkshopRebaselineArguments('preview', [])).toEqual({
      mode: 'dry-run',
    });
    expect(parseWorkshopRebaselineArguments('preview', ['--', '--apply']))
      .toEqual({ mode: 'apply' });
    expect(() => parseWorkshopRebaselineArguments('preview', ['--force']))
      .toThrow('Usage: pnpm workshop:db:rebaseline:preview [--apply]');
    expect(() => parseWorkshopRebaselineArguments(
      'preview',
      ['--apply', '--force'],
    )).toThrow();
  });

  it('recognizes the stopped, isolated source as ready to rehearse', () => {
    const result = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput(),
    );

    expect(result.lineage).toBe('known-source');
    expect(result.disposition).toBe('rebaseline-plan-ready');
    expect(result.blockers).toEqual([]);
  });

  it('treats an exact current target as idempotent read-only verification', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        journalRows: targetJournal,
        catalogManifestSha256: 'target-catalog',
        catalogTableCount: 42,
        catalogObjectCount: 1,
      },
    }));

    expect(result).toEqual({
      lineage: 'current-target',
      disposition: 'idempotent-verify-only',
      blockers: [],
    });
  });

  it('fails closed on unknown lineage and counterpart data', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      identity: {
        ...input.identity,
        counterpartIdentityCollision: true,
      },
      database: {
        ...input.database,
        journalRows: [{ id: '1', hash: 'e'.repeat(64), createdAt: '5' }],
        catalogManifestSha256: 'unexpected-catalog',
        catalogObjectCount: 418,
        counterpartLedgerRowCount: 1,
      },
    }));

    expect(result.lineage).toBe('unknown');
    expect(result.disposition).toBe('blocked');
    expect(result.blockers).toEqual([
      'COUNTERPART_IDENTITY_COLLISION',
      'DATABASE_HAS_COUNTERPART_EXTERNAL_OBJECT_LEDGER',
      'JOURNAL_OR_CATALOG_LINEAGE_UNKNOWN',
    ]);
  });

  it('requires no active work and a complete fixed-bucket inventory', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        nonIdleClientConnections: 1,
        openTransactions: 1,
        nonTerminalWorkCount: 2,
      },
      cloudflare: {
        activeWorkflowCount: 1,
      },
      capabilities: {
        exactPurgeInventory: 'unavailable',
        emptyRegistryRebuild: 'unavailable',
      },
    }));

    expect(result.blockers).toEqual([
      'CLOUDFLARE_HAS_ACTIVE_WORKFLOWS',
      'DATABASE_HAS_NONTERMINAL_WORK',
      'DATABASE_HAS_NON_IDLE_CLIENT_CONNECTIONS',
      'DATABASE_HAS_OPEN_TRANSACTIONS',
      'EMPTY_REGISTRY_REBUILD_UNAVAILABLE',
      'EXACT_EXTERNAL_OBJECT_PURGE_UNAVAILABLE',
    ]);
  });

  it('uses the same gates with an explicitly pinned Production target', () => {
    const input = gateInput();
    const productionTarget = Object.freeze({
      ...previewTarget,
      environment: 'production',
      neonProjectId: 'production-project',
      cloudflare: Object.freeze({
        ...previewTarget.cloudflare,
        workerName: 'daoyuan-workshop',
      }),
    } satisfies WorkshopRebaselineTarget);
    const result = evaluateWorkshopRebaselineGates(productionTarget, gateInput({
      identity: {
        ...input.identity,
        environment: 'production',
        neonProjectId: 'production-project',
        cloudflareWorkerName: 'daoyuan-workshop',
      },
    }));

    expect(result).toEqual({
      lineage: 'known-source',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });
  });
});
