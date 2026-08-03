import { describe, expect, it, vi } from 'vitest';

import {
  parseEmptyCloudflareRegistryRebuildArguments,
  rebuildEmptyCloudflareRegistry,
  type EmptyCloudflareRegistryDatabaseEvidence,
} from './empty-cloudflare-registry-rebuild';

const emptyBusinessEvidence = Object.freeze({
  tableCounts: Object.freeze([
    { table: 'workshop_packages', count: '0' },
    { table: 'workshop_package_release_registry_states', count: '0' },
    { table: 'workshop_registry_heads', count: '1' },
    { table: 'workshop_registry_objects', count: '2' },
    { table: 'workshop_registry_publication_requests', count: '2' },
    { table: 'workshop_registry_snapshots', count: '2' },
  ]),
  activeRegistryRows: '0',
  invalidRegistryRows: '0',
} satisfies EmptyCloudflareRegistryDatabaseEvidence);

const resetEvidence = Object.freeze({
  ...emptyBusinessEvidence,
  tableCounts: Object.freeze(emptyBusinessEvidence.tableCounts.map((row) => (
    row.table.startsWith('workshop_registry_') ? { ...row, count: '0' } : row
  ))),
});

describe('empty Cloudflare Registry rebuild', () => {
  it('requires an explicit target and defaults to read-only mode', () => {
    expect(parseEmptyCloudflareRegistryRebuildArguments(['preview']))
      .toEqual({ target: 'preview', mode: 'dry-run' });
    expect(parseEmptyCloudflareRegistryRebuildArguments(['production', '--apply']))
      .toEqual({ target: 'production', mode: 'apply' });
    expect(parseEmptyCloudflareRegistryRebuildArguments(['--', 'preview', '--apply']))
      .toEqual({ target: 'preview', mode: 'apply' });
    expect(() => parseEmptyCloudflareRegistryRebuildArguments([]))
      .toThrow('Usage:');
  });

  it('reports an empty-business rebuild without mutating in dry-run mode', async () => {
    const resetDatabase = vi.fn(async () => resetEvidence);
    const outcome = await rebuildEmptyCloudflareRegistry({
      target: 'preview',
      mode: 'dry-run',
    }, {
      inspectDatabase: async () => emptyBusinessEvidence,
      inspectStorage: async () => ({
        publicObjectCount: 0,
        privateObjectCount: 0,
      }),
      resetDatabase,
    });
    expect(outcome).toMatchObject({
      mode: 'dry-run',
      businessRowCount: 0,
      registryRowCountBefore: 7,
      registryRowCountAfter: 7,
    });
    expect(resetDatabase).not.toHaveBeenCalled();
  });

  it('resets only after every business, Registry, and R2 guard passes', async () => {
    const resetDatabase = vi.fn(async () => resetEvidence);
    const outcome = await rebuildEmptyCloudflareRegistry({
      target: 'production',
      mode: 'apply',
    }, {
      inspectDatabase: async () => emptyBusinessEvidence,
      inspectStorage: async () => ({
        publicObjectCount: 0,
        privateObjectCount: 0,
      }),
      resetDatabase,
    });
    expect(outcome.registryRowCountAfter).toBe(0);
    expect(resetDatabase).toHaveBeenCalledOnce();
  });

  it.each([
    ['business data', {
      ...emptyBusinessEvidence,
      tableCounts: emptyBusinessEvidence.tableCounts.map((row) => (
        row.table === 'workshop_packages' ? { ...row, count: '1' } : row
      )),
    }, { publicObjectCount: 0, privateObjectCount: 0 }],
    ['active Registry work', {
      ...emptyBusinessEvidence,
      activeRegistryRows: '1',
    }, { publicObjectCount: 0, privateObjectCount: 0 }],
    ['non-bootstrap Registry history', {
      ...emptyBusinessEvidence,
      invalidRegistryRows: '1',
    }, { publicObjectCount: 0, privateObjectCount: 0 }],
    ['R2 objects', emptyBusinessEvidence, {
      publicObjectCount: 1,
      privateObjectCount: 0,
    }],
  ])('fails closed when %s exists', async (_label, database, storage) => {
    const resetDatabase = vi.fn(async () => resetEvidence);
    await expect(rebuildEmptyCloudflareRegistry({
      target: 'preview',
      mode: 'apply',
    }, {
      inspectDatabase: async () => database,
      inspectStorage: async () => storage,
      resetDatabase,
    })).rejects.toThrow();
    expect(resetDatabase).not.toHaveBeenCalled();
  });
});
