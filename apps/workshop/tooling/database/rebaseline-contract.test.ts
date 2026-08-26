import { describe, expect, it } from 'vitest';

import type { FullRecordedMigrationJournalRow } from './migration-plumbing';
import {
  createWorkshopRebaselineApplySequence,
  evaluateWorkshopRebaselineGates,
  parseWorkshopRebaselineArguments,
  workshopRebaselineReadinessContract,
  type WorkshopRebaselineGateInput,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';

const nonTargetJournal = Object.freeze([
  Object.freeze({ id: '1', hash: 'a'.repeat(64), createdAt: '1' }),
  Object.freeze({ id: '2', hash: 'b'.repeat(64), createdAt: '2' }),
]) satisfies readonly FullRecordedMigrationJournalRow[];
const targetJournal = Object.freeze([
  Object.freeze({ id: '1', hash: 'c'.repeat(64), createdAt: '3' }),
  Object.freeze({ id: '2', hash: 'd'.repeat(64), createdAt: '4' }),
  Object.freeze({ id: '3', hash: 'e'.repeat(64), createdAt: '5' }),
]) satisfies readonly FullRecordedMigrationJournalRow[];

const previewTarget = Object.freeze({
  environment: 'preview',
  platform: 'cloudflare',
  neonProjectId: 'polished-frog-76125629',
  databaseName: 'neondb',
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
      journalRows: nonTargetJournal,
      catalogManifestSha256: 'source-catalog',
      catalogTableCount: 46,
      catalogObjectCount: 419,
      businessRowCount: 12,
      nonIdleClientConnections: 0,
      openTransactions: 0,
      nonTerminalWorkCount: 0,
      counterpartLedgerRowCount: 0,
    },
    cloudflare: {
      activeWorkflowCount: 0,
      workerDeploymentCompatible: true,
    },
    storage: {
      publicObjectCount: 1,
      privateObjectCount: 1,
      certifiedEmptyRegistry: false,
      currentInventoryIsControlSubset: true,
    },
    control: {
      present: false,
      targetMatches: true,
      databaseDefaultReadOnly: 'off',
      guardFunctionExists: false,
      guardTriggerCount: 0,
      currentRoleOverrideCount: 0,
    },
    capabilities: {
      exactPurgeInventory: 'verified',
      emptyRegistryRebuild: 'available',
    },
    expected: {
      targetJournalRows: targetJournal,
      targetCatalogManifestSha256: 'target-catalog',
      targetCatalogTableCount: 44,
    },
    ...overrides,
  };
}

describe('Workshop rebaseline contract', () => {
  it('defaults to the safe in-place operation and gates destructive reset', () => {
    expect(parseWorkshopRebaselineArguments('preview', [])).toEqual({
      mode: 'dry-run',
      operation: 'asset-in-place',
      allowRegistryUnready: false,
    });
    expect(parseWorkshopRebaselineArguments('preview', ['--', '--apply']))
      .toEqual({
        mode: 'apply',
        operation: 'asset-in-place',
        allowRegistryUnready: false,
      });
    expect(parseWorkshopRebaselineArguments('preview', ['--destructive-reset']))
      .toEqual({
        mode: 'dry-run',
        operation: 'destructive-reset',
        allowRegistryUnready: false,
      });
    expect(parseWorkshopRebaselineArguments('preview', [
      '--destructive-reset',
      '--apply',
    ])).toEqual({
      mode: 'apply',
      operation: 'destructive-reset',
      allowRegistryUnready: false,
    });
    expect(parseWorkshopRebaselineArguments('production', [
      '--apply',
      '--destructive-reset',
      '--allow-registry-unready',
    ])).toEqual({
      mode: 'apply',
      operation: 'destructive-reset',
      allowRegistryUnready: true,
    });
    expect(() => parseWorkshopRebaselineArguments('production', [
      '--apply',
      '--allow-registry-unready',
    ])).toThrow();
    expect(() => parseWorkshopRebaselineArguments('preview', [
      '--asset-in-place',
    ])).toThrow();
    expect(() => parseWorkshopRebaselineArguments('preview', [
      '--apply',
      '--allow-registry-unready',
    ])).toThrow();
    expect(() => parseWorkshopRebaselineArguments('preview', ['--force']))
      .toThrow(
        'Usage: pnpm workshop:db:rebaseline:preview [--apply] [--destructive-reset]',
      );
    expect(() => parseWorkshopRebaselineArguments(
      'preview',
      ['--apply', '--force'],
    )).toThrow();
  });

  it('preserves the environment-specific readiness contract', () => {
    expect(workshopRebaselineReadinessContract('preview')).toEqual({
      expectedStatus: 404,
      credentialRequired: false,
    });
    expect(workshopRebaselineReadinessContract('production')).toEqual({
      expectedStatus: 204,
      credentialRequired: true,
    });
  });

  it('keeps purge, database, deployment, and Registry boundaries ordered', () => {
    const sequence = createWorkshopRebaselineApplySequence('preview');
    const position = (step: string) => sequence.indexOf(step);

    expect(position('drain-issued-upload-grants')).toBeLessThan(
      position('purge-exact-preview-external-objects'),
    );
    expect(position('purge-exact-preview-external-objects')).toBeLessThan(
      position('destructive-preview-database-rebaseline'),
    );
    expect(position('verify-journal-idempotence-and-catalog')).toBeLessThan(
      position('require-compatible-preview-worker-version'),
    );
    expect(position('require-compatible-preview-worker-version')).toBeLessThan(
      position('rebuild-empty-registry'),
    );
    expect(position('rebuild-empty-registry')).toBeLessThan(
      position('release-preview-write-fence-after-smoke'),
    );
  });

  it('recognizes any stopped fixed-target source as ready to rebuild', () => {
    const result = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput(),
    );

    expect(result.lineage).toBe('reset-source');
    expect(result.state).toBe('not-started');
    expect(result.disposition).toBe('rebaseline-plan-ready');
    expect(result.blockers).toEqual([]);
  });

  it('resets a populated target prefix instead of resuming the final migration', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        journalRows: targetJournal.slice(0, 2),
        catalogTableCount: 42,
        catalogObjectCount: 414,
        businessRowCount: 12,
      },
    }));

    expect(result).toEqual({
      lineage: 'reset-source',
      state: 'not-started',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });
  });

  it('treats an exact current target as idempotent read-only verification', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        journalRows: targetJournal,
        catalogManifestSha256: 'target-catalog',
        catalogTableCount: 44,
        catalogObjectCount: 1,
        businessRowCount: 0,
      },
      storage: {
        publicObjectCount: 1,
        privateObjectCount: 1,
        certifiedEmptyRegistry: true,
        currentInventoryIsControlSubset: true,
      },
    }));

    expect(result).toEqual({
      lineage: 'current-target',
      state: 'complete',
      disposition: 'idempotent-verify-only',
      blockers: [],
    });
  });

  it('requires a catalog-tagged Worker before releasing a target database', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        journalRows: targetJournal,
        catalogManifestSha256: 'target-catalog',
        catalogTableCount: 44,
        catalogObjectCount: 380,
        businessRowCount: 0,
      },
      cloudflare: {
        activeWorkflowCount: 0,
        workerDeploymentCompatible: false,
      },
      storage: {
        ...input.storage,
        certifiedEmptyRegistry: true,
      },
    }));

    expect(result.state).toBe('complete');
    expect(result.disposition).toBe('blocked');
    expect(result.blockers).toContain('COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED');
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
        journalRows: [{ id: '1', hash: 'f'.repeat(64), createdAt: '6' }],
        catalogManifestSha256: 'unexpected-catalog',
        catalogTableCount: 0,
        catalogObjectCount: 0,
        businessRowCount: 0,
        counterpartLedgerRowCount: 1,
      },
    }));

    expect(result.lineage).toBe('unknown');
    expect(result.state).toBe('unsafe');
    expect(result.disposition).toBe('blocked');
    expect(result.blockers).toEqual([
      'COUNTERPART_IDENTITY_COLLISION',
      'DATABASE_HAS_COUNTERPART_EXTERNAL_OBJECT_LEDGER',
      'JOURNAL_OR_CATALOG_LINEAGE_UNKNOWN',
      'REBASELINE_INTERMEDIATE_STATE_UNSAFE',
    ]);
  });

  it('blocks active executors but permits database work discarded by reset', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      database: {
        ...input.database,
        nonIdleClientConnections: 1,
        openTransactions: 1,
        nonTerminalWorkCount: 2,
      },
      cloudflare: {
        ...input.cloudflare,
        activeWorkflowCount: 1,
      },
      capabilities: {
        exactPurgeInventory: 'unavailable',
        emptyRegistryRebuild: 'unavailable',
      },
    }));

    expect(result.blockers).toEqual([
      'CLOUDFLARE_HAS_ACTIVE_WORKFLOWS',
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
      lineage: 'reset-source',
      state: 'not-started',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });
  });

  it('recognizes the two empty checkpoints and requires an owned fence after reset', () => {
    const input = gateInput();
    const purgeComplete = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
      }),
    );
    expect(purgeComplete).toMatchObject({
      lineage: 'reset-source',
      state: 'purge-complete',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });

    const unsafeReset = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: {
          ...input.database,
          journalRows: [],
          catalogManifestSha256: 'empty-catalog',
          catalogTableCount: 0,
          catalogObjectCount: 0,
          businessRowCount: 0,
        },
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
      }),
    );
    expect(unsafeReset).toMatchObject({
      lineage: 'empty-reset-checkpoint',
      state: 'database-reset-checkpoint',
      disposition: 'blocked',
    });
    expect(unsafeReset.blockers).toContain(
      'RESET_CHECKPOINT_HAS_NO_OWNED_WRITE_FENCE',
    );

    const ownedReset = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: {
          ...input.database,
          journalRows: [],
          catalogManifestSha256: 'empty-catalog',
          catalogTableCount: 0,
          catalogObjectCount: 0,
          businessRowCount: 0,
        },
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
        control: {
          ...input.control,
          present: true,
          databaseDefaultReadOnly: 'on',
        },
      }),
    );
    expect(ownedReset).toMatchObject({
      lineage: 'empty-reset-checkpoint',
      state: 'database-reset-checkpoint',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });

    const ownedPrefix = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: {
          ...input.database,
          journalRows: targetJournal.slice(0, 2),
          catalogTableCount: 42,
          catalogObjectCount: 414,
          businessRowCount: 0,
        },
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
        control: {
          ...input.control,
          present: true,
          databaseDefaultReadOnly: 'on',
        },
      }),
    );
    expect(ownedPrefix).toMatchObject({
      lineage: 'target-prefix-checkpoint',
      state: 'database-reset-checkpoint',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });
  });

  it('distinguishes an empty target from a certified complete Registry', () => {
    const input = gateInput();
    const targetDatabase = {
      ...input.database,
      journalRows: targetJournal,
      catalogManifestSha256: 'target-catalog',
      catalogTableCount: 44,
      catalogObjectCount: 380,
      businessRowCount: 0,
    };
    const targetWithEmptyStorage = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: targetDatabase,
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
      }),
    );
    expect(targetWithEmptyStorage).toMatchObject({
      lineage: 'current-target',
      state: 'database-baseline-complete',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });

    const currentTargetWithBusinessData = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: {
          ...targetDatabase,
          businessRowCount: 12,
        },
        cloudflare: {
          activeWorkflowCount: 0,
          workerDeploymentCompatible: false,
        },
      }),
    );
    expect(currentTargetWithBusinessData).toEqual({
      lineage: 'current-target',
      state: 'not-started',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });

    const currentTargetAfterPurge = evaluateWorkshopRebaselineGates(
      previewTarget,
      gateInput({
        database: {
          ...targetDatabase,
          businessRowCount: 12,
        },
        storage: {
          ...input.storage,
          publicObjectCount: 0,
          privateObjectCount: 0,
        },
        control: {
          ...input.control,
          present: true,
          databaseDefaultReadOnly: 'on',
        },
      }),
    );
    expect(currentTargetAfterPurge).toEqual({
      lineage: 'current-target',
      state: 'purge-complete',
      disposition: 'rebaseline-plan-ready',
      blockers: [],
    });
  });

  it('allows only stored R2 subsets while resuming a purge', () => {
    const input = gateInput();
    const result = evaluateWorkshopRebaselineGates(previewTarget, gateInput({
      control: {
        ...input.control,
        present: true,
        databaseDefaultReadOnly: 'on',
      },
      storage: {
        ...input.storage,
        currentInventoryIsControlSubset: false,
      },
    }));

    expect(result.state).toBe('purge-in-progress');
    expect(result.disposition).toBe('blocked');
    expect(result.blockers).toContain('R2_INVENTORY_NOT_CONTROL_SUBSET');
  });
});
