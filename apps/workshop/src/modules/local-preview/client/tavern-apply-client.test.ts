import { describe, expect, it } from 'vitest';

import type { WorkshopTavernApplyPlanDraftV1 } from './workshop-preview-session';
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
          componentSelection: null,
          packages: [{
            release: {
              packageId: 'mod:publisher.example',
              version: '1.0.0',
              artifactSha256: 'b'.repeat(64),
              releaseDocumentSha256: 'c'.repeat(64),
            },
            entries: [{
              entryId: 'entry_018f0000-0000-7000-8000-000000000001',
              kind: 'regex',
              enabled: true,
            }],
          }],
          cardRegexes: [],
          primaryWorldbooks: [],
        },
        target: {
          componentSelection: null,
          packages: [],
          cardRegexes: [],
          primaryWorldbooks: [],
        },
      },
      releaseDocuments: [],
    },
    registrySnapshot: {
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    },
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
    const draft: WorkshopTavernApplyPlanDraftV1 = {
      workerResponse: {
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'apply-plan',
        requestId: 'request_unmanaged_regex_removal_01',
        sessionRevision: 4,
        plan: {
          kind: 'source-target',
          snapshotId: 'snapshot_unmanaged_regex_removal_01',
          registry: {
            trustDomain: 'preview',
            generation: '4',
            indexSha256: 'a'.repeat(64),
          },
          evidence: [release],
          source: {
            componentSelection: null,
            packages: [{
              release: {
                packageId: release.packageId,
                version: release.version,
                artifactSha256: release.artifact.sha256,
                releaseDocumentSha256: release.releaseDocumentSha256,
              },
              entries: [{
                entryId: 'entry_018f0000-0000-7000-8000-000000000001',
                kind: 'regex',
                enabled: true,
              }],
            }],
            cardRegexes: [],
            primaryWorldbooks: [],
          },
          target: {
            componentSelection: null,
            packages: [],
            cardRegexes: [],
            primaryWorldbooks: [],
          },
        },
        releaseDocuments: [{ release, bytes: new Uint8Array([3]) }],
      },
      registrySnapshot: {
        descriptorBytes: new Uint8Array([1]),
        indexBytes: new Uint8Array([2]),
      },
    };

    expect(createWorkshopTavernApplyPreparation(draft).downloads).toEqual([{
      release,
      releaseDocumentBytes: new Uint8Array([3]),
    }]);
  });
});
