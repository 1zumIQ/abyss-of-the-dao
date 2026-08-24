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
        kind: 'package-removal',
        snapshotId: 'snapshot_removal_01',
        registry: {
          trustDomain: 'preview',
          generation: '3',
          indexSha256: 'a'.repeat(64),
        },
        removePackageIds: ['mod:publisher.example'],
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
        kind: 'package-removal',
        removePackageIds: ['mod:publisher.example'],
      },
      downloads: [],
    });
  });

  it('rejects removal-only Worker data carrying a ReleaseDocument', () => {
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

  it('downloads signed material for an unmanaged Regex removal', () => {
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
          kind: 'resolved-target',
          snapshotId: 'snapshot_unmanaged_regex_removal_01',
          registry: {
            trustDomain: 'preview',
            generation: '4',
            indexSha256: 'a'.repeat(64),
          },
          componentSelection: {
            coreVersion: '5.3.0',
            cardManifestHash: `sha256:${'d'.repeat(64)}`,
            selectedComponentIds: [],
          },
          packages: [],
          unmanagedRegexRemovals: [{
            release,
            entries: [{
              entryId: 'entry_018f0000-0000-7000-8000-000000000001',
              kind: 'regex',
            }],
          }],
          builtinRegexChanges: [],
          primarySwitches: [],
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
