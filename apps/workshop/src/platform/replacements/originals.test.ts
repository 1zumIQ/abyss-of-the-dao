import { describe, expect, it, vi } from 'vitest';

import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';

import {
  createWorkshopReplacementOriginalReader,
  type WorkshopReplacementOriginalSources,
  type WorkshopReplacementOwnerRelease,
} from './originals';

const coreTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.creator' } as const;
const packageId = 'dlc:daoyuan.winter';
const regexContent = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: 'Creator',
  disabled: false,
  runOnEdit: false,
  findRegex: '/a/g',
  trimStrings: [],
  replaceString: 'b',
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
};

/** A verified release whose reader only consults its entries. */
function release(
  availability: WorkshopReplacementOwnerRelease['availability'],
  entries: Readonly<Record<string, unknown>>,
): WorkshopReplacementOwnerRelease {
  return { availability, document: { entries } as unknown as ReleaseDocument };
}

const winterEntries = {
  entry_regex: { type: 'regex', operation: 'add', content: regexContent },
  entry_patch: {
    type: 'regex',
    operation: 'replace',
    target: coreTarget,
    patch: [{ op: 'replace', path: '/replaceString', value: 'c' }],
  },
};

function sources(overrides: Partial<WorkshopReplacementOriginalSources> = {}): WorkshopReplacementOriginalSources {
  return {
    readCoreOriginal: vi.fn(async () => ({ status: 'available' as const, kind: 'regex' as const, content: regexContent })),
    listCoreEntries: vi.fn(async (coreVersion: string) => (coreVersion === '5.2.0'
      ? [{ entryId: coreTarget.entryId, kind: 'regex' as const, label: 'Creator' }]
      : null)),
    loadRelease: vi.fn(async ({ version }) => (version === '1.0.0'
      ? release('available', winterEntries)
      : version === '0.9.0' ? release('yanked', winterEntries) : null)),
    ...overrides,
  };
}

describe('Workshop replacement original reader', () => {
  it('reads a built-in original from the registered card source of the exact core version', async () => {
    const supplied = sources();
    const reader = createWorkshopReplacementOriginalReader(supplied);

    await expect(reader.read({ target: coreTarget, ownerVersion: '5.2.0', releases: 'available' })).resolves.toEqual({
      status: 'available',
      kind: 'regex',
      ownerVersion: '5.2.0',
      content: regexContent,
    });
    expect(supplied.readCoreOriginal).toHaveBeenCalledExactlyOnceWith({ coreVersion: '5.2.0', entryId: coreTarget.entryId });
    expect(supplied.loadRelease).not.toHaveBeenCalled();
  });

  it('distinguishes an unpublished core, a missing built-in entry and an unverifiable source', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources({
      readCoreOriginal: async () => ({ status: 'unavailable', reason: 'source-binding-mismatch' }),
    }));

    await expect(reader.read({ target: coreTarget, ownerVersion: '9.9.9', releases: 'available' }))
      .resolves.toMatchObject({ status: 'unavailable', reason: 'owner-version-unavailable' });
    await expect(reader.read({
      target: { ...coreTarget, entryId: 'daoyuan.regex.missing' },
      ownerVersion: '5.2.0',
      releases: 'available',
    })).resolves.toMatchObject({ status: 'unavailable', reason: 'target-missing' });
    await expect(reader.read({ target: coreTarget, ownerVersion: '5.2.0', releases: 'available' })).resolves.toEqual({
      status: 'unavailable',
      reason: 'owner-version-unavailable',
      detail: expect.stringContaining('source-binding-mismatch'),
    });
  });

  it('never accepts a built-in original of another kind', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources({
      readCoreOriginal: async () => ({ status: 'available', kind: 'script', content: { name: 'x' } }),
    }));

    await expect(reader.read({ target: coreTarget, ownerVersion: '5.2.0', releases: 'available' }))
      .resolves.toMatchObject({ status: 'unavailable', reason: 'owner-version-unavailable' });
  });

  it('reads a package addition from the exact verified release as an independent copy', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources());
    const target = { packageId, entryId: 'entry_regex' };

    const read = await reader.read({ target, ownerVersion: '1.0.0', releases: 'available' });

    expect(read).toEqual({ status: 'available', kind: 'regex', ownerVersion: '1.0.0', content: regexContent });
    expect(read.status === 'available' && read.content).not.toBe(regexContent);
  });

  it.each([
    ['a release the Registry does not list', '2.0.0', 'entry_regex', 'owner-version-unavailable'],
    ['a missing entry', '1.0.0', 'entry_missing', 'target-missing'],
    ['an entry that is itself a replacement', '1.0.0', 'entry_patch', 'target-is-replacement'],
  ] as const)('answers %s as unavailable', async (_case, ownerVersion, entryId, reason) => {
    const reader = createWorkshopReplacementOriginalReader(sources());

    await expect(reader.read({ target: { packageId, entryId }, ownerVersion, releases: 'listed' }))
      .resolves.toMatchObject({ status: 'unavailable', reason });
  });

  it('reads a yanked release only for listed reads', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources());
    const target = { packageId, entryId: 'entry_regex' };

    await expect(reader.read({ target, ownerVersion: '0.9.0', releases: 'available' }))
      .resolves.toMatchObject({ status: 'unavailable', reason: 'owner-version-unavailable' });
    await expect(reader.read({ target, ownerVersion: '0.9.0', releases: 'listed' }))
      .resolves.toMatchObject({ status: 'available', ownerVersion: '0.9.0' });
  });

  it('lets a failed source read reject so callers can retry', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources({
      loadRelease: async () => { throw new Error('fetch failed'); },
    }));

    await expect(reader.read({ target: { packageId, entryId: 'entry_regex' }, ownerVersion: '1.0.0', releases: 'available' }))
      .rejects.toThrow('fetch failed');
  });

  it('lists the core entries and only the additions of an available release as targets', async () => {
    const reader = createWorkshopReplacementOriginalReader(sources());

    await expect(reader.listTargets({ ownerId: 'daoyuan.core', ownerVersion: '5.2.0' })).resolves.toEqual({
      status: 'available',
      entries: [{ entryId: coreTarget.entryId, kind: 'regex', label: 'Creator' }],
    });
    await expect(reader.listTargets({ ownerId: packageId, ownerVersion: '1.0.0' })).resolves.toEqual({
      status: 'available',
      entries: [{ entryId: 'entry_regex', kind: 'regex', label: 'Creator' }],
    });
    for (const query of [
      { ownerId: 'daoyuan.core', ownerVersion: '9.9.9' },
      { ownerId: packageId, ownerVersion: '0.9.0' },
      { ownerId: packageId, ownerVersion: '2.0.0' },
    ]) {
      await expect(reader.listTargets(query)).resolves.toMatchObject({ status: 'unavailable', reason: 'owner-version-unavailable' });
    }
  });
});
