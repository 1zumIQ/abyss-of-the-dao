import { describe, expect, it, vi } from 'vitest';

import { createBlankAuthoringDraft } from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import {
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@/modules/resolution/domain';

import type { WorkshopAuthoringCurrentDraftSource } from './current-draft-source';
import {
  createWorkshopDraftResolutionPreviewService,
  WorkshopDraftResolutionPreviewError,
  type WorkshopTrustedCatalogLoader,
} from './draft-resolution-preview';

const ids = Object.freeze({
  draft: '01890d57-02d8-7cc1-98a1-123456789ab1',
  package: '01890d57-02d8-7cc1-98a1-123456789ab2',
  owner: '01890d57-02d8-7cc1-98a1-123456789ab3',
  other: '01890d57-02d8-7cc1-98a1-123456789ab4',
});
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const dependencyId = 'dlc:daoyuan.foundation';

function actor(
  profileId: string = ids.owner,
  roles: WorkshopActor['roles'] = [],
): WorkshopActor {
  return { profileId, publisherId, status: 'active', roles };
}

function source(
  dependencies: Readonly<Record<string, string>> = { 'daoyuan.core': '^5.2.0' },
): WorkshopAuthoringCurrentDraftSource {
  return {
    draftId: ids.draft,
    revision: 7,
    packageRecordId: ids.package,
    packageId,
    packageType: 'mod',
    ownerProfileId: ids.owner,
    baseReleaseId: null,
    draft: {
      ...createBlankAuthoringDraft('Snow'),
      summary: 'A dependency preview fixture',
      dependencies,
    },
  };
}

function catalog(): TrustedCatalogSnapshotDataV2 {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'b'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

describe('Workshop Draft resolution preview service', () => {
  it('pins the production resolver result and trusted catalog to the saved revision', async () => {
    const readCurrentDraftSource = vi.fn(async () => source());
    const loadTrustedCatalog = vi.fn<WorkshopTrustedCatalogLoader<void>>(
      async () => catalog(),
    );
    const service = createWorkshopDraftResolutionPreviewService(
      { readCurrentDraftSource },
      loadTrustedCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(), ids.draft)).resolves.toEqual({
      draftId: ids.draft,
      revision: 7,
      version: { status: 'valid', value: '1.0.0' },
      resolvable: true,
      compatibleCoreVersions: ['5.2.0'],
      attempts: [{
        coreVersion: '5.2.0',
        status: 'resolved',
        loadOrder: [
          { kind: 'component', id: 'daoyuan.core' },
          { kind: 'package', id: packageId },
        ],
        dependencyDeclarations: [{
          declaredById: packageId,
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
        dependencyPath: [{
          declaredById: packageId,
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
      }],
    });
    expect(loadTrustedCatalog).toHaveBeenCalledWith(undefined);
  });

  it('returns structured resolver issues for every incompatible core', async () => {
    const service = createWorkshopDraftResolutionPreviewService(
      { readCurrentDraftSource: async () => source({ 'daoyuan.core': '^9.0.0' }) },
      async () => catalog(),
    );

    const preview = await service.readResolutionPreview(undefined, actor(), ids.draft);

    expect(preview).toMatchObject({
      draftId: ids.draft,
      revision: 7,
      resolvable: false,
      compatibleCoreVersions: [],
      attempts: [{
        coreVersion: '5.2.0',
        status: 'failed',
        issues: expect.arrayContaining([
          expect.objectContaining({ code: 'DEPENDENCY_RANGE_UNSATISFIED' }),
        ]),
      }],
    });
  });

  it('hides every non-owner MOD read, including admins, without catalog I/O', async () => {
    const loadTrustedCatalog = vi.fn<WorkshopTrustedCatalogLoader<void>>(
      async () => catalog(),
    );
    const service = createWorkshopDraftResolutionPreviewService(
      { readCurrentDraftSource: async () => source() },
      loadTrustedCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(ids.other), ids.draft))
      .resolves.toBeNull();
    expect(loadTrustedCatalog).not.toHaveBeenCalled();

    await expect(service.readResolutionPreview(
      undefined,
      actor(ids.other, ['admin']),
      ids.draft,
    )).resolves.toBeNull();
    expect(loadTrustedCatalog).not.toHaveBeenCalled();
  });

  it('allows a current admin with manage_dlc to preview a DLC Draft', async () => {
    const loadTrustedCatalog = vi.fn<WorkshopTrustedCatalogLoader<void>>(
      async () => catalog(),
    );
    const service = createWorkshopDraftResolutionPreviewService(
      {
        readCurrentDraftSource: async () => ({
          ...source(),
          packageId: 'dlc:daoyuan.snow',
          packageType: 'dlc',
          ownerProfileId: null,
        }),
      },
      loadTrustedCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(ids.other), ids.draft))
      .resolves.toBeNull();
    await expect(service.readResolutionPreview(
      undefined,
      actor(ids.other, ['admin']),
      ids.draft,
    )).resolves.toMatchObject({ draftId: ids.draft, revision: 7 });
    expect(loadTrustedCatalog).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['', 'VERSION_REQUIRED'],
    ['not-semver', 'VERSION_INVALID'],
  ] as const)(
    'reports version %j separately and still resolves the saved graph',
    async (version, code) => {
      const loadTrustedCatalog = vi.fn<WorkshopTrustedCatalogLoader<void>>(
        async () => catalog(),
      );
      const service = createWorkshopDraftResolutionPreviewService(
        {
          readCurrentDraftSource: async () => ({
            ...source(),
            draft: { ...source().draft, version },
          }),
        },
        loadTrustedCatalog,
      );

      await expect(service.readResolutionPreview(undefined, actor(), ids.draft))
        .resolves.toMatchObject({
          draftId: ids.draft,
          revision: 7,
          version: { status: 'invalid', value: version, code },
          resolvable: true,
          compatibleCoreVersions: ['5.2.0'],
          attempts: [{
            coreVersion: '5.2.0',
            status: 'resolved',
            dependencyPath: [{
              declaredById: packageId,
              targetId: 'daoyuan.core',
              range: '^5.2.0',
            }],
          }],
        });
      expect(loadTrustedCatalog).toHaveBeenCalledWith(undefined);
    },
  );

  it('still reports resolver issues while the author version is invalid', async () => {
    const service = createWorkshopDraftResolutionPreviewService(
      {
        readCurrentDraftSource: async () => ({
          ...source({ 'daoyuan.core': '^9.0.0' }),
          draft: { ...source({ 'daoyuan.core': '^9.0.0' }).draft, version: '' },
        }),
      },
      async () => catalog(),
    );

    const preview = await service.readResolutionPreview(undefined, actor(), ids.draft);

    expect(preview).toMatchObject({
      version: { status: 'invalid', code: 'VERSION_REQUIRED' },
      resolvable: false,
      attempts: [{
        status: 'failed',
        issues: expect.arrayContaining([
          expect.objectContaining({ code: 'DEPENDENCY_RANGE_UNSATISFIED' }),
        ]),
      }],
    });
    expect(JSON.stringify(preview)).not.toContain('0.0.0');
  });

  it('still reports conflicts while the author version is invalid', async () => {
    const conflictCatalog = trustedCatalogSnapshotDataSchemaV2.parse({
      ...catalog(),
      packages: [{
        availability: 'available',
        id: dependencyId,
        type: 'dlc',
        releases: [{
          availability: 'available',
          version: '1.0.0',
          artifactSha256: 'd'.repeat(64),
          blobIds: [],
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: { [packageId]: '*' },
          entries: [],
        }],
      }],
    });
    const service = createWorkshopDraftResolutionPreviewService(
      {
        readCurrentDraftSource: async () => ({
          ...source({ [dependencyId]: '^1.0.0' }),
          draft: {
            ...source({ [dependencyId]: '^1.0.0' }).draft,
            version: '',
          },
        }),
      },
      async () => conflictCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(), ids.draft))
      .resolves.toMatchObject({
        version: { status: 'invalid', code: 'VERSION_REQUIRED' },
        attempts: [{
          status: 'failed',
          issues: expect.arrayContaining([
            expect.objectContaining({ code: 'NODE_CONFLICT' }),
          ]),
        }],
      });
  });

  it('still reports dependency cycles while the author version is invalid', async () => {
    const cycleCatalog = trustedCatalogSnapshotDataSchemaV2.parse({
      ...catalog(),
      packages: [{
        availability: 'available',
        id: dependencyId,
        type: 'dlc',
        releases: [{
          availability: 'available',
          version: '1.0.0',
          artifactSha256: 'c'.repeat(64),
          blobIds: [],
          dependencies: { [dependencyId]: '^1.0.0' },
          conflicts: {},
          entries: [],
        }],
      }],
    });
    const service = createWorkshopDraftResolutionPreviewService(
      {
        readCurrentDraftSource: async () => ({
          ...source({ [dependencyId]: '^1.0.0' }),
          draft: {
            ...source({ [dependencyId]: '^1.0.0' }).draft,
            version: 'not-semver',
          },
        }),
      },
      async () => cycleCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(), ids.draft))
      .resolves.toMatchObject({
        version: { status: 'invalid', code: 'VERSION_INVALID' },
        attempts: [{
          status: 'failed',
          issues: expect.arrayContaining([
            expect.objectContaining({ code: 'DEPENDENCY_CYCLE' }),
          ]),
        }],
      });
  });

  it('classifies other structurally incomplete candidate data before catalog I/O', async () => {
    const loadTrustedCatalog = vi.fn<WorkshopTrustedCatalogLoader<void>>(
      async () => catalog(),
    );
    const service = createWorkshopDraftResolutionPreviewService(
      {
        readCurrentDraftSource: async () => ({
          ...source(),
          draft: {
            ...source().draft,
            dependencies: { [packageId]: '^1.0.0' },
          },
        }),
      },
      loadTrustedCatalog,
    );

    await expect(service.readResolutionPreview(undefined, actor(), ids.draft))
      .rejects.toBeInstanceOf(WorkshopDraftResolutionPreviewError);
    expect(loadTrustedCatalog).not.toHaveBeenCalled();
  });
});
