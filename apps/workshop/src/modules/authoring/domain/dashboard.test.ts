import { describe, expect, it } from 'vitest';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardEnvelopeReaderSchema,
  workshopAuthoringDashboardSchemaV2,
} from './dashboard';

describe('unprovisioned authoring dashboard', () => {
  it('strips same-version transport additions while keeping nested permissions strict', () => {
    const dashboard = createUnprovisionedAuthoringDashboard();

    expect(workshopAuthoringDashboardSchemaV2.parse({
      ...dashboard,
      sameVersionAddition: true,
    })).toEqual(dashboard);
    expect(workshopAuthoringDashboardSchemaV2.safeParse({
      ...dashboard,
      permissions: {
        ...dashboard.permissions,
        sameVersionAddition: true,
      },
    }).success).toBe(false);
  });

  it('allows the first MOD mutation without pretending a profile already exists', () => {
    const dashboard = createUnprovisionedAuthoringDashboard();

    expect(workshopAuthoringDashboardSchemaV2.parse(dashboard)).toEqual(dashboard);
    expect(dashboard).toMatchObject({
      permissions: { canCreateMod: true, canCreateDlc: false },
      usage: { unpublishedContentBytes: 0, privateBlobUsedBytes: 0 },
      packages: [],
    });
  });

  it('migrates the supported V1 usage envelope and rejects unknown future versions', () => {
    const current = createUnprovisionedAuthoringDashboard();
    const legacyEnvelope = {
      schemaVersion: 1,
      data: {
        ...current,
        usage: {
          mutableDraftBytes: 1024,
          mutableDraftQuotaBytes: current.usage.unpublishedContentQuotaBytes,
          privateBlobBytes: 2048,
          privateBlobReservedBytes: 4096,
          privateBlobUsedBytes: 6144,
          privateBlobQuotaBytes: current.usage.privateBlobQuotaBytes,
        },
      },
    };

    expect(workshopAuthoringDashboardEnvelopeReaderSchema.parse(legacyEnvelope).usage)
      .toMatchObject({
        unpublishedContentBytes: 1024,
        unpublishedPrivateBlobBytes: 2048,
        privateBlobUsedBytes: 6144,
      });
    expect(workshopAuthoringDashboardEnvelopeReaderSchema.safeParse({
      ...legacyEnvelope,
      schemaVersion: 3,
    }).success).toBe(false);
  });

  it('requires the minimal creator audit identity only on DLC cards', () => {
    const basePackage = {
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'dlc:daoyuan.official',
      packageType: 'dlc' as const,
      createdByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac39002',
      slug: 'official',
      displayName: 'Official',
      stage: 'draft' as const,
      version: '1.0.0',
      isReadOnly: false,
      removedAt: null,
      latestRelease: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    expect(workshopAuthoringDashboardSchemaV2.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    }).success).toBe(true);
    expect(workshopAuthoringDashboardSchemaV2.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{ ...basePackage, createdByProfileId: null }],
    }).success).toBe(false);
    expect(workshopAuthoringDashboardSchemaV2.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.official',
        packageType: 'mod',
      }],
    }).success).toBe(false);
  });

  it('defaults a missing latestRejection to null and validates its shape', () => {
    const basePackage = {
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'dlc:daoyuan.official',
      packageType: 'dlc' as const,
      createdByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac39002',
      slug: 'official',
      displayName: 'Official',
      stage: 'rejected' as const,
      version: '1.0.0',
      isReadOnly: false,
      removedAt: null,
      latestRelease: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    // Older responses without the additive field still decode.
    const legacy = workshopAuthoringDashboardSchemaV2.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    });
    expect(legacy.packages[0]?.latestRejection).toBeNull();

    const withRejection = workshopAuthoringDashboardSchemaV2.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        latestRejection: {
          reasonExcerpt: '简介需要补充安装说明。',
          decidedAt: '2026-07-18T01:00:00.000Z',
        },
      }],
    });
    expect(withRejection.packages[0]?.latestRejection).toEqual({
      reasonExcerpt: '简介需要补充安装说明。',
      decidedAt: '2026-07-18T01:00:00.000Z',
    });

    expect(workshopAuthoringDashboardSchemaV2.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        latestRejection: {
          reasonExcerpt: 'x'.repeat(281),
          decidedAt: '2026-07-18T01:00:00.000Z',
        },
      }],
    }).success).toBe(false);
  });

  it('decodes an additive private thumbnail preview target without exposing storage identity', () => {
    const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac39005';
    const basePackage = {
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      packageType: 'mod' as const,
      createdByProfileId: null,
      slug: 'snow',
      displayName: 'Snow',
      stage: 'draft' as const,
      version: '1.0.0',
      isReadOnly: false,
      removedAt: null,
      latestRelease: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    const legacy = workshopAuthoringDashboardSchemaV2.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    });
    expect(legacy.packages[0]?.thumbnailPreview).toBeNull();

    const dashboard = workshopAuthoringDashboardSchemaV2.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        thumbnailPreview: { kind: 'draft_asset', draftId, assetId },
      }],
    });
    expect(dashboard.packages[0]?.thumbnailPreview).toEqual({
      kind: 'draft_asset',
      draftId,
      assetId,
    });
    expect(JSON.stringify(dashboard)).not.toMatch(/privateObjectId|blobId|pathname/iu);
  });
});
