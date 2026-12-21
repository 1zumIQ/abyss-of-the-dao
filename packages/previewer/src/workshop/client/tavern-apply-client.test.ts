import { describe, expect, it } from 'vitest';

import type { WorkshopTavernApplyPlanDraftV1 } from './session';
import { createWorkshopTavernApplyPreparation } from './tavern-apply-client';

function removalDraft(): WorkshopTavernApplyPlanDraftV1 {
  return {
    workerResponse: {
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'apply-plan',
      requestId: 'request_removal_01',
      sessionRevision: 3,
      plan: {
        kind: 'source-target',
        snapshotId: 'snapshot_removal_01',
        registry: {
          trustDomain: 'preview',
          generation: '3',
          indexSha256: 'a'.repeat(64),
        },
        evidence: [],
        source: {
          packages: [{
            release: {
              packageId: 'mod:publisher.example',
              version: '1.0.0',
              artifactSha256: 'b'.repeat(64),
              releaseDocumentSha256: 'c'.repeat(64),
            },
            contentVersion: 1,
            entries: [{
              entryId: 'entry_018f0000-0000-7000-8000-000000000001',
              kind: 'regex',
              enabled: true,
            }],
          }],
          cardRegexes: [],
          primaryWorldbooks: [],
          cardScripts: [],
          replacements: [],
        },
        target: {
          packages: [],
          cardRegexes: [],
          primaryWorldbooks: [],
          cardScripts: [],
          replacements: [],
        },
      },
      releaseDocuments: [],
    },
    copyRegistrySnapshot: () => ({
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    }),
  };
}

describe('Workshop Tavern apply preparation', () => {
  it('prepares a removal-only plan without artifact downloads', () => {
    const draft = removalDraft();
    const preparation = createWorkshopTavernApplyPreparation(draft);

    expect(preparation).toMatchObject({
      plan: {
        kind: 'source-target',
        source: { packages: [expect.objectContaining({
          release: expect.objectContaining({
            packageId: 'mod:publisher.example',
          }),
        })] },
        target: { packages: [] },
      },
      downloads: [],
    });
  });

  it('rejects Worker evidence bytes absent from the plan closure', () => {
    const draft = removalDraft();
    const invalidDraft = {
      ...draft,
      workerResponse: {
        ...draft.workerResponse,
        releaseDocuments: [{
          release: {
            packageId: 'mod:publisher.example',
            version: '1.0.0',
            artifact: {
              sha256: 'b'.repeat(64),
              byteLength: 1,
              mediaType: 'application/vnd.daoyuan.dymod+zip',
            },
            releaseDocumentSha256: 'c'.repeat(64),
          },
          bytes: new Uint8Array([1]),
        }],
      },
    } as unknown as WorkshopTavernApplyPlanDraftV1;

    expect(() => createWorkshopTavernApplyPreparation(invalidDraft)).toThrow();
  });

  it('counts what a retiring plan restores and removes', () => {
    const baseline = removalDraft();
    const { plan } = baseline.workerResponse;
    const recorded = { packageId: 'daoyuan.core', entryId: 'entry_018f0000-0000-7000-8000-000000000010' };
    const unrecorded = { packageId: 'daoyuan.core', entryId: 'entry_018f0000-0000-7000-8000-000000000011' };
    const restore = (target: typeof recorded) => ({
      target, kind: 'worldbook' as const, declarations: [], contentSha256: 'd'.repeat(64), write: 'reconcile' as const,
    });
    const draft: WorkshopTavernApplyPlanDraftV1 = {
      ...baseline,
      workerResponse: {
        ...baseline.workerResponse,
        plan: {
          ...plan,
          retire: true,
          source: {
            ...plan.source,
            packages: plan.source.packages.map((pkg) => ({
              ...pkg,
              entries: [
                ...pkg.entries,
                { entryId: 'entry_018f0000-0000-7000-8000-000000000002', kind: 'script' as const, enabled: true },
                { entryId: 'entry_018f0000-0000-7000-8000-000000000003', kind: 'worldbook' as const, enabled: true },
              ],
            })),
            replacements: [{
              target: recorded,
              kind: 'worldbook',
              ownerVersion: '5.7.0',
              declarations: [{ packageId: 'mod:publisher.example', version: '1.0.0', entryId: recorded.entryId }],
            }],
          },
          target: { ...plan.target, replacements: [restore(recorded), restore(unrecorded)] },
        },
      },
    };

    // One Regex and one Script leave with the package; only the Ledger-recorded replacement is restored.
    expect(createWorkshopTavernApplyPreparation(draft).retirement).toEqual({
      replacementRestores: 1,
      extensionRemovals: 2,
    });
    expect(createWorkshopTavernApplyPreparation(baseline).retirement).toBeNull();
  });

  it('downloads signed evidence for a source-only marker Regex', () => {
    const release = {
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifact: {
        sha256: 'b'.repeat(64),
        byteLength: 1,
        mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
      },
      releaseDocumentSha256: 'c'.repeat(64),
    };
    const baseline = removalDraft();
    const draft: WorkshopTavernApplyPlanDraftV1 = {
      ...baseline,
      workerResponse: {
        ...baseline.workerResponse,
        plan: { ...baseline.workerResponse.plan, evidence: [release] },
        releaseDocuments: [{ release, bytes: new Uint8Array([3]) }],
      },
    };

    expect(createWorkshopTavernApplyPreparation(draft).downloads).toEqual([{
      release,
      releaseDocumentBytes: new Uint8Array([3]),
    }]);
  });
});
