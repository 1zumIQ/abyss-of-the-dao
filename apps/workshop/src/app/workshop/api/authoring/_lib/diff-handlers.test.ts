import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS } from '@daoyuan/domain/content-diff';
import {
  projectWorkshopAuthoringDraftDiffTransport,
  workshopAuthoringDraftDiffTransportCodec,
  workshopAuthoringDraftDiffTransportSchemaV2,
  workshopAuthoringDraftDiffTransportResponseSchemaV2,
} from '@daoyuan/editor/authoring/domain';
import {
  WorkshopAuthoringDraftDiffError,
  type readDraftDiff,
} from '@daoyuan/editor/authoring/server/draft-diff';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopReadOnlyRequestIdentity } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
  encodeWorkshopBrowserJson,
} from '@daoyuan/workshop-client/server/browser-json';

import { createWorkshopAuthoringDiffHttpHandlers } from './diff-handlers';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

const mocks = vi.hoisted(() => ({ read: vi.fn(), readDetails: vi.fn() }));

vi.mock('@daoyuan/editor/authoring/server/draft-diff', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/editor/authoring/server/draft-diff')>(),
  readDraftDiff: mocks.read,
}));

vi.mock('@daoyuan/editor/authoring/server/entry-details', () => ({ readDraftEntryDetails: mocks.readDetails }));

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const requestIdentity = {
  readActor: vi.fn(async () => actor),
  withReadOnlyActor: vi.fn(async (
    _request: Request,
    read: (actor: WorkshopActor, transaction: WorkshopDatabaseTransaction) => Promise<unknown>,
  ): Promise<Readonly<{ actor: WorkshopActor; result: unknown }> | null> => ({
    actor,
    result: await read(actor, transaction),
  })),
};

function handlersFor(
  read: (...args: Parameters<typeof readDraftDiff>) => ReturnType<typeof readDraftDiff>,
  handlerEnvironment: Readonly<Record<string, string | undefined>> = environment,
) {
  mocks.read.mockReset().mockImplementation(read);
  return createWorkshopAuthoringDiffHttpHandlers({
    requestIdentity: requestIdentity as unknown as WorkshopReadOnlyRequestIdentity<
      WorkshopDatabaseTransaction
    >,
    environment: handlerEnvironment,
  });
}

beforeEach(() => {
  requestIdentity.withReadOnlyActor.mockClear();
});
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abf';
const entryIds = Object.freeze({
  added: 'entry_01890d57-02d8-7cc1-98a1-123456789ac1',
  removed: 'entry_01890d57-02d8-7cc1-98a1-123456789ac2',
  changed: 'entry_01890d57-02d8-7cc1-98a1-123456789ac3',
});
const fixtureEntityId = (prefix: 'entry' | 'asset', index: number) => (
  `${prefix}_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`
);
const readModel = {
  draftId,
  revision: 7,
  baseReleaseId: null,
  entryLabel: () => undefined,
  diff: {
    isInitialRelease: true,
    baselinePackage: null,
    currentPackage: {
      type: 'mod' as const,
      id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      name: `pub_v1_${'a'.repeat(32)}.snow`,
      version: '1.0.0',
      displayName: 'Snow',
      publisherId: `pub_v1_${'a'.repeat(32)}`,
    },
    packageChanges: [],
    relationChanges: [],
    entryChanges: [],
    assetChanges: [],
    readmeChange: null,
    styleChanges: [],
    summary: {
      packageFieldChanges: 0,
      relationChanges: 0,
      entryChanges: 0,
      assetChanges: 0,
      textFileChanges: 0,
    },
  },
};

describe('Workshop authoring Draft diff HTTP handler', () => {
  it('returns a CAS-pinned private V1 read model', async () => {
    const getDraftDiff = vi.fn<typeof readDraftDiff>(
      async () => readModel,
    );
    const handlers = handlersFor(getDraftDiff);
    const request = new Request(`${origin}/workshop/api/drafts/${draftId}/diff`);

    const response = await handlers.getDraftDiff(request, Promise.resolve({ draftId }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      data: projectWorkshopAuthoringDraftDiffTransport(readModel),
    });
    expect(requestIdentity.withReadOnlyActor).toHaveBeenCalledWith(
      request,
      expect.any(Function),
      environment,
    );
    expect(getDraftDiff).toHaveBeenCalledWith(transaction, actor, draftId);
  });

  it('sends no diff whose package identity exceeds the transport limits', async () => {
    const response = await handlersFor(async () => ({
      ...readModel,
      diff: { ...readModel.diff, currentPackage: { ...readModel.diff.currentPackage, displayName: '雪'.repeat(200) } },
    })).getDraftDiff(new Request(`${origin}/workshop/api/drafts/${draftId}/diff`), Promise.resolve({ draftId }));

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain('雪');
  });

  it('replaces author-facing Blob identities with a content-changed fact', async () => {
    const internal = {
      ...readModel,
      diff: {
        ...readModel.diff,
        assetChanges: [{
          kind: 'changed' as const,
          assetId,
          before: {
            assetId,
            label: 'Snow',
            path: 'assets/snow.webp',
            blobId: `sha256:${'a'.repeat(64)}`,
          },
          after: {
            assetId,
            label: 'Snow',
            path: 'assets/snow.webp',
            blobId: `sha256:${'b'.repeat(64)}`,
          },
          pathChange: null,
          contentChange: {
            before: `sha256:${'a'.repeat(64)}`,
            after: `sha256:${'b'.repeat(64)}`,
          },
          metadataChanges: [],
        }],
        summary: { ...readModel.diff.summary, assetChanges: 1 },
      },
    };
    const handlers = handlersFor(async () => internal);

    const response = await handlers.getDraftDiff(
      new Request(`${origin}/workshop/api/drafts/${draftId}/diff`),
      Promise.resolve({ draftId }),
    );
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(body).toMatchObject({
      schemaVersion: 2,
      data: {
        diff: {
          assetChanges: [{ contentChanged: true }],
        },
      },
    });
    expect(serialized).not.toContain('blobId');
    expect(serialized).not.toContain('sha256:');
    expect(serialized).not.toContain('"contentChange":');
    expect(serialized).not.toContain('baseReleaseId');
  });

  it('projects near-limit full bodies away before API and RSC budgets', async () => {
    const addedBody = `ENTRY_ADDED_SECRET_${'a'.repeat(3_000_000)}`;
    const removedBody = `ENTRY_REMOVED_SECRET_${'b'.repeat(3_000_000)}`;
    const changedBefore = `ENTRY_BEFORE_SECRET_${'c'.repeat(450_000)}`;
    const changedAfter = `ENTRY_AFTER_SECRET_${'d'.repeat(450_000)}`;
    const readmeBody = `README_BODY_SECRET_${'界'.repeat(300_000)}`;
    const styleBody = `STYLE_BODY_SECRET_${'🍎'.repeat(225_000)}`;
    const internal = {
      ...readModel,
      diff: {
        ...readModel.diff,
        entryChanges: [
          {
            kind: 'added' as const,
            entryId: entryIds.added,
            afterIndex: 0,
            after: {
              entryId: entryIds.added,
              type: 'worldbook' as const,
              content: { text: addedBody },
            },
          },
          {
            kind: 'removed' as const,
            entryId: entryIds.removed,
            beforeIndex: 1,
            before: {
              entryId: entryIds.removed,
              type: 'regex' as const,
              content: { script: removedBody },
            },
          },
          {
            kind: 'changed' as const,
            entryId: entryIds.changed,
            beforeType: 'character' as const,
            afterType: 'character' as const,
            beforeIndex: 2,
            afterIndex: 1,
            moved: true,
            fields: [{
              kind: 'changed' as const,
              pointer: '/content/description',
              before: changedBefore,
              after: changedAfter,
            }],
          },
        ],
        readmeChange: {
          path: 'README.md' as const,
          kind: 'added' as const,
          beforeIndex: null,
          afterIndex: 0,
          moved: false,
          parts: [{ kind: 'added' as const, value: readmeBody, lineCount: 1 }],
        },
        styleChanges: [{
          path: 'assets/theme.css' as const,
          kind: 'added' as const,
          beforeIndex: null,
          afterIndex: 0,
          moved: false,
          parts: [{ kind: 'added' as const, value: styleBody, lineCount: 1 }],
        }],
        summary: {
          ...readModel.diff.summary,
          entryChanges: 3,
          textFileChanges: 2,
        },
      },
    };
    expect(Buffer.byteLength(JSON.stringify(internal), 'utf8'))
      .toBeGreaterThan(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);

    const handlers = handlersFor(async () => internal);
    const response = await handlers.getDraftDiff(
      new Request(`${origin}/workshop/api/drafts/${draftId}/diff`),
      Promise.resolve({ draftId }),
    );
    const body = await response.json();
    const transport = projectWorkshopAuthoringDraftDiffTransport(internal);
    const apiSerialized = JSON.stringify(body);
    const transportSerialized = JSON.stringify(transport);

    expect(response.status).toBe(200);
    expect(Number(response.headers.get('content-length'))).toBeLessThan(10_000);
    expect(body.data).toEqual(transport);
    expect(transport.diff).toMatchObject({
      entryChanges: [
        { kind: 'added', entryId: entryIds.added, afterType: 'worldbook', afterIndex: 0 },
        { kind: 'removed', entryId: entryIds.removed, beforeType: 'regex', beforeIndex: 1 },
        {
          kind: 'changed',
          entryId: entryIds.changed,
          fieldChangeCount: 1,
          fieldChanges: [{ kind: 'changed', pointer: '/content/description' }],
          fieldChangesTruncated: false,
        },
      ],
      readmeChange: {
        contentChanged: true,
        beforeByteLength: 0,
        afterByteLength: Buffer.byteLength(readmeBody, 'utf8'),
        addedLineCount: 1,
      },
      styleChanges: [{
        path: 'assets/theme.css',
        contentChanged: true,
        beforeByteLength: 0,
        afterByteLength: Buffer.byteLength(styleBody, 'utf8'),
        addedLineCount: 1,
      }],
    });
    for (const secret of [
      'ENTRY_ADDED_SECRET_',
      'ENTRY_REMOVED_SECRET_',
      'ENTRY_BEFORE_SECRET_',
      'ENTRY_AFTER_SECRET_',
      'README_BODY_SECRET_',
      'STYLE_BODY_SECRET_',
    ]) {
      expect(apiSerialized).not.toContain(secret);
      expect(transportSerialized).not.toContain(secret);
    }
    for (const forbiddenField of ['"content":', '"parts":', '"value":', '"blobId":']) {
      expect(apiSerialized).not.toContain(forbiddenField);
      expect(transportSerialized).not.toContain(forbiddenField);
    }
  });

  it('bounds changed-entry pointers without returning their values', () => {
    const fields = Array.from({ length: 300 }, (_, index) => ({
      kind: 'changed' as const,
      pointer: `/content/fields/${index}`,
      before: `POINTER_BEFORE_SECRET_${index}`,
      after: `POINTER_AFTER_SECRET_${index}`,
    }));
    const safe = projectWorkshopAuthoringDraftDiffTransport({
      ...readModel,
      diff: {
        ...readModel.diff,
        entryChanges: [{
          kind: 'changed',
          entryId: entryIds.changed,
          beforeType: 'worldbook',
          afterType: 'worldbook',
          beforeIndex: 0,
          afterIndex: 0,
          moved: false,
          fields,
        }],
        summary: { ...readModel.diff.summary, entryChanges: 1 },
      },
    });
    const [change] = safe.diff.entryChanges;

    expect(change).toMatchObject({
      kind: 'changed',
      fieldChangeCount: 300,
      fieldChangesTruncated: true,
    });
    expect(change && change.kind === 'changed' ? change.fieldChanges : [])
      .toHaveLength(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges);
    expect(safe.diff.sections.entryFieldChanges).toEqual({
      totalCount: 300,
      visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges,
      truncated: true,
    });
    expect(JSON.stringify(change)).not.toContain('POINTER_BEFORE_SECRET_');
    expect(JSON.stringify(change)).not.toContain('POINTER_AFTER_SECRET_');
  });

  it('globally bounds adversarial collections and multibyte metadata', () => {
    const relationCount = WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationChanges + 64;
    const entryCount = WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges + 64;
    const assetCount = WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetChanges + 64;
    const styleCount = WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.styleChanges + 64;
    const fieldsPerEntry = 8;
    const packageChanges = Array.from(
      { length: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageChanges },
      (_, index) => ({
        kind: 'changed' as const,
        pointer: `/summary/${index}`,
        before: '界'.repeat(341),
        after: '🍎'.repeat(256),
      }),
    );
    const oversizedRelation = '界'.repeat(
      Math.floor(WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationTextBytes / 3) + 1,
    );
    const oversizedStylePath = `assets/${'s'.repeat(
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.stylePathBytes,
    )}.css`;
    const relations = Array.from({ length: relationCount }, (_, index) => ({
      kind: 'added' as const,
      relation: 'dependency' as const,
      targetId: index === 0 ? oversizedRelation : `dependency_${index}`,
      beforeRange: null,
      afterRange: '^1.0.0',
    }));
    const entries = Array.from({ length: entryCount }, (_, entryIndex) => ({
      kind: 'changed' as const,
      entryId: fixtureEntityId('entry', entryIndex),
      beforeType: 'worldbook' as const,
      afterType: 'worldbook' as const,
      beforeIndex: entryIndex,
      afterIndex: entryIndex,
      moved: false,
      fields: Array.from({ length: fieldsPerEntry }, (_, fieldIndex) => ({
        kind: 'changed' as const,
        pointer: `/content/fields/${entryIndex}/${fieldIndex}`,
        before: `EXTREME_BODY_SECRET_${'界'.repeat(170)}`,
        after: `EXTREME_BODY_SECRET_${'🍎'.repeat(128)}`,
      })),
    }));
    const assets = Array.from({ length: assetCount }, (_, index) => {
      const currentAssetId = fixtureEntityId('asset', index);
      return {
        kind: 'changed' as const,
        assetId: currentAssetId,
        before: {
          assetId: currentAssetId,
          label: '前'.repeat(256),
          path: `assets/item_${index}.webp`,
          blobId: `sha256:${'a'.repeat(64)}`,
        },
        after: {
          assetId: currentAssetId,
          label: '后'.repeat(256),
          path: `assets/item_${index}.webp`,
          blobId: `sha256:${'b'.repeat(64)}`,
        },
        pathChange: null,
        contentChange: {
          before: `sha256:${'a'.repeat(64)}`,
          after: `sha256:${'b'.repeat(64)}`,
        },
        metadataChanges: Array.from({ length: 16 }, (_, metadataIndex) => ({
          kind: 'changed' as const,
          pointer: `/label/${metadataIndex}`,
          before: '界'.repeat(341),
          after: '🍎'.repeat(256),
        })),
      };
    });
    const styles = Array.from({ length: styleCount }, (_, index) => ({
      path: index === 0 ? oversizedStylePath : `assets/style_${index}.css`,
      kind: 'added' as const,
      beforeIndex: null,
      afterIndex: index,
      moved: false,
      parts: [{
        kind: 'added' as const,
        value: `STYLE_BODY_SECRET_${'x'.repeat(5_000)}`,
        lineCount: 1,
      }],
    }));
    const internal = {
      ...readModel,
      diff: {
        ...readModel.diff,
        packageChanges,
        relationChanges: relations,
        entryChanges: entries,
        assetChanges: assets,
        styleChanges: styles,
        summary: {
          packageFieldChanges: packageChanges.length,
          relationChanges: relationCount,
          entryChanges: entryCount,
          assetChanges: assetCount,
          textFileChanges: styleCount,
        },
      },
    };
    expect(Buffer.byteLength(JSON.stringify(internal), 'utf8'))
      .toBeGreaterThan(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);

    const safe = projectWorkshopAuthoringDraftDiffTransport(internal);
    const encoded = encodeWorkshopBrowserJson(
      workshopAuthoringDraftDiffTransportResponseSchemaV2,
      { schemaVersion: 2, data: safe },
    );
    const flattenedPointers = safe.diff.entryChanges.flatMap((change) => (
      change.kind === 'changed' ? change.fieldChanges.map((field) => field.pointer) : []
    ));

    expect(safe.diff.summary).toEqual(internal.diff.summary);
    expect(safe.diff.sections).toMatchObject({
      packageChanges: {
        totalCount: packageChanges.length,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageChanges,
        truncated: false,
      },
      relationChanges: {
        totalCount: relationCount,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.relationChanges,
        truncated: true,
      },
      entryChanges: {
        totalCount: entryCount,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryChanges,
        truncated: true,
      },
      entryFieldChanges: {
        totalCount: entryCount * fieldsPerEntry,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges,
        truncated: true,
      },
      valueChanges: {
        totalCount: packageChanges.length + assetCount * 16,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.valueChanges,
        truncated: true,
      },
      assetChanges: {
        totalCount: assetCount,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetChanges,
        truncated: true,
      },
      styleChanges: {
        totalCount: styleCount,
        visibleCount: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.styleChanges,
        truncated: true,
      },
    });
    expect(flattenedPointers).toEqual(
      entries.flatMap((entry) => entry.fields.map((field) => field.pointer)).slice(
        0,
        WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges,
      ),
    );
    expect(safe.diff.relationChanges[0]?.targetId).toBe('dependency_1');
    expect(safe.diff.styleChanges[0]?.path).toBe('assets/style_1.css');
    expect(safe.diff.relationChanges.some((change) => change.targetId === oversizedRelation))
      .toBe(false);
    expect(safe.diff.styleChanges.some((change) => change.path === oversizedStylePath))
      .toBe(false);
    expect(encoded.byteLength).toBeLessThan(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES / 3,
    );
    expect(encoded.json).not.toContain('EXTREME_BODY_SECRET_');
    expect(encoded.json).not.toContain('STYLE_BODY_SECRET_');
    expect(encoded.json).not.toContain('blobId');
    expect(encoded.json).not.toContain('sha256:');
  });

  it('bounds JSON-escaped control characters before browser serialization', () => {
    const escapedScalar = '\u0000'.repeat(
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.metadataValueBytes * 3,
    );
    const escapedLabel = '\u0000'.repeat(256);
    const packageChanges = Array.from(
      { length: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.packageChanges },
      (_, index) => ({
        kind: 'changed' as const,
        pointer: `/control/${index}`,
        before: escapedScalar,
        after: escapedScalar,
      }),
    );
    const assetChanges = Array.from(
      { length: WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.assetChanges },
      (_, index) => {
        const currentAssetId = fixtureEntityId('asset', index);
        const asset = {
          assetId: currentAssetId,
          label: escapedLabel,
          path: `assets/control_${index}.webp`,
          blobId: `sha256:${'a'.repeat(64)}`,
        };
        return {
          kind: 'changed' as const,
          assetId: currentAssetId,
          before: asset,
          after: asset,
          pathChange: null,
          contentChange: null,
          metadataChanges: [0, 1].map((metadataIndex) => ({
            kind: 'changed' as const,
            pointer: `/control_${metadataIndex}`,
            before: escapedScalar,
            after: escapedScalar,
          })),
        };
      },
    );
    const internal = {
      ...readModel,
      diff: {
        ...readModel.diff,
        packageChanges,
        assetChanges,
        summary: {
          ...readModel.diff.summary,
          packageFieldChanges: packageChanges.length,
          assetChanges: assetChanges.length,
        },
      },
    };
    expect(Buffer.byteLength(JSON.stringify(internal), 'utf8'))
      .toBeGreaterThan(MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES);

    const safe = projectWorkshopAuthoringDraftDiffTransport(internal);
    const encoded = encodeWorkshopBrowserJson(
      workshopAuthoringDraftDiffTransportResponseSchemaV2,
      { schemaVersion: 2, data: safe },
    );

    expect(safe.diff.summary).toEqual(internal.diff.summary);
    expect(safe.diff.sections.packageChanges).toEqual({
      totalCount: packageChanges.length,
      visibleCount: 0,
      truncated: true,
    });
    expect(safe.diff.sections.assetChanges).toEqual({
      totalCount: assetChanges.length,
      visibleCount: 0,
      truncated: true,
    });
    expect(safe.diff.sections.valueChanges).toEqual({
      totalCount: packageChanges.length + assetChanges.length * 2,
      visibleCount: 0,
      truncated: true,
    });
    expect(encoded.byteLength).toBeLessThan(
      MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES / 3,
    );
    expect(encoded.json).not.toContain('\\u0000');
  });

  it('rejects nested collections that bypass the projector global budgets', () => {
    const safe = projectWorkshopAuthoringDraftDiffTransport(readModel);
    const nestedChangeCount = Math.floor(
      WORKSHOP_REVIEW_DIFF_VISIBLE_LIMITS.entryFieldChanges / 2,
    ) + 1;
    const totalNestedChanges = nestedChangeCount * 2;
    const fieldChanges = Array.from({ length: nestedChangeCount }, (_, index) => ({
      kind: 'changed' as const,
      pointer: `/content/field_${index}`,
    }));
    const entryChanges = [0, 1].map((index) => ({
      kind: 'changed' as const,
      entryId: fixtureEntityId('entry', index),
      beforeType: 'worldbook' as const,
      afterType: 'worldbook' as const,
      beforeIndex: index,
      afterIndex: index,
      moved: false,
      fieldChangeCount: nestedChangeCount,
      fieldChanges,
      fieldChangesTruncated: false,
    }));
    const entryBypass = workshopAuthoringDraftDiffTransportSchemaV2.safeParse({
      ...safe,
      diff: {
        ...safe.diff,
        entryChanges,
        summary: { ...safe.diff.summary, entryChanges: entryChanges.length },
        sections: {
          ...safe.diff.sections,
          entryChanges: {
            totalCount: entryChanges.length,
            visibleCount: entryChanges.length,
            truncated: false,
          },
          entryFieldChanges: {
            totalCount: totalNestedChanges,
            visibleCount: totalNestedChanges,
            truncated: false,
          },
        },
      },
    });

    const metadataChanges = Array.from({ length: nestedChangeCount }, (_, index) => ({
      kind: 'changed' as const,
      pointer: `/label_${index}`,
      before: `Before ${index}`,
      after: `After ${index}`,
    }));
    const assetChanges = [0, 1].map((index) => {
      const currentAssetId = fixtureEntityId('asset', index);
      const asset = {
        assetId: currentAssetId,
        label: `Asset ${index}`,
        path: `assets/item_${index}.webp`,
      };
      return {
        kind: 'changed' as const,
        assetId: currentAssetId,
        before: asset,
        after: asset,
        pathChange: null,
        contentChanged: false,
        metadataChangeCount: nestedChangeCount,
        metadataChanges,
        metadataChangesTruncated: false,
      };
    });
    const valueBypass = workshopAuthoringDraftDiffTransportSchemaV2.safeParse({
      ...safe,
      diff: {
        ...safe.diff,
        assetChanges,
        summary: { ...safe.diff.summary, assetChanges: assetChanges.length },
        sections: {
          ...safe.diff.sections,
          valueChanges: {
            totalCount: totalNestedChanges,
            visibleCount: totalNestedChanges,
            truncated: false,
          },
          assetChanges: {
            totalCount: assetChanges.length,
            visibleCount: assetChanges.length,
            truncated: false,
          },
        },
      },
    });

    expect(entryBypass.success).toBe(false);
    expect(valueBypass.success).toBe(false);

    const completeEntryChange = {
      ...entryChanges[0]!,
      fieldChangeCount: 1,
      fieldChanges: fieldChanges.slice(0, 1),
    };
    const inflatedEntryTotal = workshopAuthoringDraftDiffTransportSchemaV2.safeParse({
      ...safe,
      diff: {
        ...safe.diff,
        entryChanges: [completeEntryChange],
        summary: { ...safe.diff.summary, entryChanges: 1 },
        sections: {
          ...safe.diff.sections,
          entryChanges: { totalCount: 1, visibleCount: 1, truncated: false },
          entryFieldChanges: { totalCount: 2, visibleCount: 1, truncated: true },
        },
      },
    });
    expect(inflatedEntryTotal.success).toBe(false);

    const completeAssetChange = {
      ...assetChanges[0]!,
      metadataChangeCount: 1,
      metadataChanges: metadataChanges.slice(0, 1),
    };
    const inflatedValueTotal = workshopAuthoringDraftDiffTransportSchemaV2.safeParse({
      ...safe,
      diff: {
        ...safe.diff,
        assetChanges: [completeAssetChange],
        summary: { ...safe.diff.summary, assetChanges: 1 },
        sections: {
          ...safe.diff.sections,
          assetChanges: { totalCount: 1, visibleCount: 1, truncated: false },
          valueChanges: { totalCount: 2, visibleCount: 1, truncated: true },
        },
      },
    });
    expect(inflatedValueTotal.success).toBe(false);
  });

  it('strips current additions and rejects obsolete or future transport versions', () => {
    const safe = projectWorkshopAuthoringDraftDiffTransport(readModel);
    const { entryLabels, ...beforeLabels } = safe;
    expect(workshopAuthoringDraftDiffTransportSchemaV2.parse(beforeLabels).entryLabels).toEqual(entryLabels);
    expect(workshopAuthoringDraftDiffTransportSchemaV2.safeParse({
      ...safe, entryLabels: { [entryIds.added]: 'Not in the diff' },
    }).success).toBe(false);

    expect(workshopAuthoringDraftDiffTransportResponseSchemaV2.parse({
      schemaVersion: 2,
      responseAddition: true,
      data: {
        ...safe,
        baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ac0',
      },
    })).toEqual({ schemaVersion: 2, data: safe });
    for (const schemaVersion of [1, 3]) {
      expect(workshopAuthoringDraftDiffTransportCodec.safeDecode({ schemaVersion, data: safe }).success)
        .toBe(false);
    }
  });

  it('fails closed before path/auth work and hides missing, unauthorized, and unauthenticated Drafts', async () => {
    const disabled = handlersFor(async () => null, { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' });
    const disabledResponse = await disabled.getDraftDiff(
      new Request(`${origin}/workshop/api/drafts/${draftId}/diff`),
      Promise.resolve({ draftId }),
    );
    expect(disabledResponse.status).toBe(404);
    expect(requestIdentity.withReadOnlyActor).not.toHaveBeenCalled();

    const hidden = handlersFor(async () => null);
    const hiddenResponse = await hidden.getDraftDiff(
      new Request(`${origin}/workshop/api/drafts/${draftId}/diff`),
      Promise.resolve({ draftId }),
    );
    expect(hiddenResponse.status).toBe(404);
    await expect(hiddenResponse.text()).resolves.not.toContain(draftId);

    const read = vi.fn(async () => null);
    const unauthenticated = handlersFor(read);
    requestIdentity.withReadOnlyActor.mockResolvedValueOnce(null);
    const unauthenticatedResponse = await unauthenticated.getDraftDiff(
      new Request(`${origin}/workshop/api/drafts/${draftId}/diff`),
      Promise.resolve({ draftId }),
    );
    expect(unauthenticatedResponse.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });

  it('distinguishes incomplete author input from baseline integrity failure without details', async () => {
    const request = new Request(`${origin}/workshop/api/drafts/${draftId}/diff`);
    const responseFor = (code: 'DRAFT_DIFF_CURRENT_INVALID' | 'DRAFT_DIFF_BASELINE_INVALID') => (
      handlersFor(async () => {
        throw new WorkshopAuthoringDraftDiffError(code);
      }).getDraftDiff(request, Promise.resolve({ draftId }))
    );

    const current = await responseFor('DRAFT_DIFF_CURRENT_INVALID');
    const baseline = await responseFor('DRAFT_DIFF_BASELINE_INVALID');

    expect(current.status).toBe(422);
    expect(baseline.status).toBe(503);
    await expect(current.text()).resolves.not.toContain('projected');
    await expect(baseline.text()).resolves.not.toContain('baseline');
  });
});

describe('Workshop entry details HTTP handler', () => {
  const details = {
    draftId, revision: 7, baselineVersion: '1.0.0', total: 0, entries: [], nextOffset: null, missingEntryIds: [],
  };
  const get = (query: string, handlerEnvironment: Readonly<Record<string, string>> = environment) => handlersFor(async () => null, handlerEnvironment).getEntryDetails(
    new Request(`${origin}/workshop/api/drafts/${draftId}/entry-details${query}`), Promise.resolve({ draftId }),
  );

  beforeEach(() => { mocks.readDetails.mockReset().mockResolvedValue(async () => details); });

  it('reads the named entries and fields, and finishes after the transaction', async () => {
    const response = await get(`?entryIds=${entryIds.added},${entryIds.changed}&fields=/content/name,/content/worldbook/content&offset=2`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: details });
    expect(mocks.readDetails).toHaveBeenCalledExactlyOnceWith(transaction, actor, draftId, {
      entryIds: [entryIds.added, entryIds.changed], fields: ['/content/name', '/content/worldbook/content'], offset: 2,
    }, expect.any(Function));
  });

  it.each([
    ['every changed entry', '', { fields: [], offset: 0 }],
    ['the whole of each entry', '?fields=', { fields: [''], offset: 0 }],
  ])('reads %s', async (_case, query, request) => {
    expect((await get(query)).status).toBe(200);
    expect(mocks.readDetails).toHaveBeenCalledExactlyOnceWith(transaction, actor, draftId, request, expect.any(Function));
  });

  it.each([
    'entryIds=', 'entryIds=entry', `entryIds=${entryIds.added},${entryIds.added}`, 'fields=name', 'offset=-1', 'offset=x', 'limit=5',
  ])('refuses ?%s before it reads', async (query) => {
    expect((await get(`?${query}`)).status).toBe(400);
    expect(mocks.readDetails).not.toHaveBeenCalled();
  });

  it('answers nothing about its query while the zone is off', async () => {
    expect((await get('?limit=5', { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' })).status).toBe(404);
  });

  it('tells a draft that cannot be compared from an outage', async () => {
    mocks.readDetails.mockRejectedValueOnce(new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_CURRENT_INVALID'));
    await expect((await get('')).json()).resolves.toMatchObject({ data: { code: 'DRAFT_DIFF_UNAVAILABLE' } });
    mocks.readDetails.mockRejectedValueOnce(new WorkshopAuthoringDraftDiffError('DRAFT_DIFF_BASELINE_INVALID'));
    await expect((await get('')).json()).resolves.toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
  });
});
