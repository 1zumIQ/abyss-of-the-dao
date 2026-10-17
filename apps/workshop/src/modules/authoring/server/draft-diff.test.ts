import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import { submissionContentDataSchemaV2 } from '@/modules/validation/domain';

import type {
  WorkshopAuthoringCurrentDraftSource,
  WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';
import { createWorkshopAuthoringDraftDiffService } from './draft-diff';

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

function source(overrides: Partial<WorkshopAuthoringCurrentDraftSource> = {}) {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    {
      entryId: () => ids.entry,
      regexId: () => ids.other,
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
  } satisfies WorkshopAuthoringCurrentDraftSource;
}

describe('Workshop authoring Draft diff service', () => {
  it('pins an owner-authorized first-release diff to the current Draft revision', async () => {
    const readCurrentDraftSource = vi.fn(async () => source());
    const readBaseline = vi.fn(async () => null);
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readCurrentDraftSource } satisfies WorkshopAuthoringCurrentDraftSourcePersistence<void>,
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

  it('compares saved content against the exact immutable release baseline', async () => {
    const initial = source();
    const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789ab7';
    const stylePath = 'assets/theme.css';
    const { version, displayName, ...content } = initial.draft;
    const baseline = submissionContentDataSchemaV2.parse({
      ...content,
      package: {
        type: 'mod', id: initial.packageId, name: initial.packageId.slice(4),
        publisherId: actor().publisherId, version, displayName,
      },
      readme: '# Before\n',
      styles: { [stylePath]: '.snow { color: white; }\n' },
      ordering: { ...content.ordering, styleOrder: [stylePath] },
    });
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: {
        readCurrentDraftSource: async () => source({
          baseReleaseId,
          draft: {
            ...initial.draft,
            version: '1.1.0',
            readme: '# After\n',
            styles: { [stylePath]: '.snow { color: blue; }\n' },
            ordering: baseline.ordering,
          },
        }),
      },
      baseline: {
        readBaseline: async (_transaction, address) => (
          address.packageRecordId === ids.package && address.baseReleaseId === baseReleaseId
            ? baseline : null
        ),
      },
    });

    const result = await service.readDraftDiff(undefined, actor(), ids.draft);

    expect(result).toMatchObject({
      draftId: ids.draft,
      revision: 3,
      baseReleaseId,
      diff: {
        isInitialRelease: false,
        baselinePackage: { version },
        currentPackage: { version: '1.1.0' },
        entryChanges: [],
        readmeChange: {
          kind: 'changed',
          parts: expect.arrayContaining([
            expect.objectContaining({ kind: 'removed', value: '# Before\n' }),
            expect.objectContaining({ kind: 'added', value: '# After\n' }),
          ]),
        },
        styleChanges: [{
          kind: 'changed', path: stylePath,
          parts: expect.arrayContaining([
            expect.objectContaining({ kind: 'added', value: '.snow { color: blue; }\n' }),
          ]),
        }],
      },
    });
    expect(baseline.readme).toBe('# Before\n');
    expect(baseline.styles[stylePath]).toBe('.snow { color: white; }\n');
  });

  it('uses same-shape absence for every non-owner of a MOD, including admins', async () => {
    const readCurrentDraftSource = vi.fn(async () => source());
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readCurrentDraftSource },
      baseline: { readBaseline: vi.fn(async () => null) },
    });

    await expect(service.readDraftDiff(undefined, actor(ids.other), ids.draft)).resolves.toBeNull();
    await expect(service.readDraftDiff(undefined, actor(ids.other, ['admin']), ids.draft))
      .resolves.toBeNull();
  });

  it('allows a current admin to read a DLC Draft without granting MOD access', async () => {
    const readCurrentDraftSource = vi.fn(async () => source({
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      ownerProfileId: null,
    }));
    const service = createWorkshopAuthoringDraftDiffService({
      persistence: { readCurrentDraftSource },
      baseline: { readBaseline: vi.fn(async () => null) },
    });

    await expect(service.readDraftDiff(undefined, actor(ids.other), ids.draft))
      .resolves.toBeNull();
    await expect(service.readDraftDiff(undefined, actor(ids.other, ['admin']), ids.draft))
      .resolves.toMatchObject({ draftId: ids.draft, revision: 3 });
  });

  it('classifies incomplete current data separately from missing immutable baseline data', async () => {
    const invalidCurrent = createWorkshopAuthoringDraftDiffService({
      persistence: {
        readCurrentDraftSource: async () => source({
          draft: { ...source().draft, summary: '' },
        }),
      },
      baseline: { readBaseline: vi.fn(async () => null) },
    });
    await expect(invalidCurrent.readDraftDiff(undefined, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_CURRENT_INVALID',
    });

    const baseReleaseId = '01890d57-02d8-7cc1-98a1-123456789ab7';
    const missingBaseline = createWorkshopAuthoringDraftDiffService({
      persistence: { readCurrentDraftSource: async () => source({ baseReleaseId }) },
      baseline: { readBaseline: vi.fn(async () => null) },
    });
    await expect(missingBaseline.readDraftDiff(undefined, actor(), ids.draft)).rejects.toMatchObject({
      code: 'DRAFT_DIFF_BASELINE_INVALID',
    });
  });
});
