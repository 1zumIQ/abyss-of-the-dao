import { describe, expect, it } from 'vitest';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV1,
} from './dashboard';
import { createUnprovisionedAuthoringDashboardPage, workshopAuthoringDashboardPageEnvelopeReaderSchema } from './dashboard-page';

describe('unprovisioned authoring dashboard', () => {
  it('strips same-version transport additions while keeping nested permissions strict', () => {
    const dashboard = createUnprovisionedAuthoringDashboard();

    expect(workshopAuthoringDashboardSchemaV1.parse({
      ...dashboard,
      sameVersionAddition: true,
    })).toEqual(dashboard);
    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...dashboard,
      permissions: {
        ...dashboard.permissions,
        sameVersionAddition: true,
      },
    }).success).toBe(false);
  });

  it('allows the first MOD mutation without pretending a profile already exists', () => {
    const dashboard = createUnprovisionedAuthoringDashboard();

    expect(workshopAuthoringDashboardSchemaV1.parse(dashboard)).toEqual(dashboard);
    expect(dashboard).toMatchObject({
      permissions: { canCreateMod: true, canCreateDlc: false },
      usage: { unpublishedContentBytes: 0, privateBlobUsedBytes: 0 },
      packages: [],
    });
  });

  it('accepts only the current Dashboard usage envelope', () => {
    const current = createUnprovisionedAuthoringDashboardPage();
    const currentEnvelope = {
      schemaVersion: 1,
      data: current,
    };

    expect(workshopAuthoringDashboardPageEnvelopeReaderSchema.parse(currentEnvelope))
      .toEqual(current);
    expect(workshopAuthoringDashboardPageEnvelopeReaderSchema.safeParse({
      ...currentEnvelope,
      schemaVersion: 2,
    }).success).toBe(false);
    expect(workshopAuthoringDashboardPageEnvelopeReaderSchema.safeParse({
      ...currentEnvelope,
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
      thumbnailPreview: null,
      latestRejection: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    }).success).toBe(true);
    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{ ...basePackage, createdByProfileId: null }],
    }).success).toBe(false);
    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.official',
        packageType: 'mod',
      }],
    }).success).toBe(false);
  });

  it('requires latestRejection and validates its nullable shape', () => {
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
      thumbnailPreview: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    }).success).toBe(false);

    expect(workshopAuthoringDashboardSchemaV1.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{ ...basePackage, latestRejection: null }],
    }).packages[0]?.latestRejection).toBeNull();

    const withRejection = workshopAuthoringDashboardSchemaV1.parse({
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

    expect(workshopAuthoringDashboardSchemaV1.safeParse({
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

  it('requires a nullable private thumbnail preview target without exposing storage identity', () => {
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
      latestRejection: null,
      actions: [],
      lastChangedAt: '2026-07-19T01:00:00.000Z',
    };

    expect(workshopAuthoringDashboardSchemaV1.safeParse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [basePackage],
    }).success).toBe(false);

    expect(workshopAuthoringDashboardSchemaV1.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{ ...basePackage, thumbnailPreview: null }],
    }).packages[0]?.thumbnailPreview).toBeNull();

    const dashboard = workshopAuthoringDashboardSchemaV1.parse({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [{
        ...basePackage,
        thumbnailPreview: {
          kind: 'draft_asset',
          draftId,
          assetId,
          contentVersion: 'e'.repeat(64),
        },
      }],
    });
    expect(dashboard.packages[0]?.thumbnailPreview).toEqual({
      kind: 'draft_asset',
      draftId,
      assetId,
      contentVersion: 'e'.repeat(64),
    });
    expect(JSON.stringify(dashboard)).not.toMatch(/privateObjectId|blobId|pathname/iu);
  });
});
