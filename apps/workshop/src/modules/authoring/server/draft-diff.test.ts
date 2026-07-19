import { describe, expect, it, jest } from '@jest/globals';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';

import {
  createWorkshopAuthoringDraftDiffService,
  type WorkshopAuthoringDraftDiffPersistence,
  type WorkshopAuthoringDraftDiffSource,
} from './draft-diff';

const ids = Object.freeze({
  draft: '01890d57-02d8-7cc1-98a1-123456789ab1',
  package: '01890d57-02d8-7cc1-98a1-123456789ab2',
  owner: '01890d57-02d8-7cc1-98a1-123456789ab3',
  other: '01890d57-02d8-7cc1-98a1-123456789ab4',
  entry: 'entry_01890d57-02d8-7cc1-98a1-123456789ab5',
  variant: 'variant_01890d57-02d8-7cc1-98a1-123456789ab6',
});

function actor(
  profileId: string = ids.owner,
  roles: WorkshopActor['roles'] = [],
): WorkshopActor {
  return {
    profileId,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles,
  };
}

function source(overrides: Partial<WorkshopAuthoringDraftDiffSource> = {}) {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    {
      entryId: () => ids.entry,
      regexId: () => ids.other,
      variantId: () => ids.variant,
    },
  ).draft;
  return {
    draftId: ids.draft,
    revision: 3,
    packageRecordId: ids.package,
    packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
    packageType: 'mod' as const,
    ownerProfileId: ids.owner,
    baseReleaseId: null,
    draft: {
      ...created,
      summary: 'A test package',
      dependencies: { 'daoyuan.core': '^5.2.0' },
    },
    ...overrides,
  } satisfies WorkshopAuthoringDraftDiffSource;
}

describe('Workshop authoring Draft diff service', () => {
  it('pins an owner-authorized first-release diff to the current Draft revision', async () => {
    const readDraftDiffSource = jest.fn(async () => source());
    const readBaseline = jest.fn(async () => null);
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readDraftDiffSource } satisfies WorkshopAuthoringDraftDiffPersistence<void>,
      baseline: { readBaseline },
    });

    const result = await service.readDraftDiff(undefined, actor(), ids.draft);

    expect(result).toMatchObject({
      draftId: ids.draft,
      revision: 3,
      baseReleaseId: null,
      diff: { isInitialRelease: true, baselinePackage: null },
    });
    expect(result?.diff.entryChanges).toHaveLength(1);
    expect(readBaseline).not.toHaveBeenCalled();
  });

  it('uses same-shape absence for every non-owner of a MOD, including admins', async () => {
    const readDraftDiffSource = jest.fn(async () => source());
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readDraftDiffSource },
      baseline: { readBaseline: jest.fn(async () => null) },
    });

    await expect(service.readDraftDiff(undefined, actor(ids.other), ids.draft)).resolves.toBeNull();
    await expect(service.readDraftDiff(undefined, actor(ids.other, ['admin']), ids.draft))
      .resolves.toBeNull();
  });

  it('allows a current admin to read a DLC Draft without granting MOD access', async () => {
    const readDraftDiffSource = jest.fn(async () => source({
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      ownerProfileId: null,
    }));
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readDraftDiffSource },
      baseline: { readBaseline: jest.fn(async () => null) },
    });

    await expect(service.readDraftDiff(undefined, actor(ids.other), ids.draft))
      .resolves.toBeNull();
    await expect(service.readDraftDiff(undefined, actor(ids.other, ['admin']), ids.draft))
      .resolves.toMatchObject({ draftId: ids.draft, revision: 3 });
  });

  it('classifies incomplete current data separately from missing immutable baseline data', async () => {
    const invalidCurrent = createWorkshopAuthoringDraftDiffService({
      persistence: {
        readDraftDiffSource: async () => source({
          draft: { ...source().draft, summary: '' },
        }),
      },
      baseline: { readBaseline: jest.fn(async () => null) },
    });
    await expect(invalidCurrent.readDraftDiff(undefined, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_CURRENT_INVALID',
    });

    const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789ab7';
    const missingBaseline = createWorkshopAuthoringDraftDiffService({
      persistence: { readDraftDiffSource: async () => source({ baseReleaseId }) },
      baseline: { readBaseline: jest.fn(async () => null) },
    });
    await expect(missingBaseline.readDraftDiff(undefined, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_BASELINE_INVALID',
    });
  });
});
