import type {
  WorkshopTavernApplyWorkerRequest, WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';

export function tavernApplyResponseFor(
  request: Pick<WorkshopTavernApplyWorkerRequest, 'requestId' | 'sessionRevision' | 'snapshotId'>,
) {
  return {
    source: 'daoyuan-workshop-tavern-apply-worker',
    type: 'apply-plan',
    requestId: request.requestId,
    sessionRevision: request.sessionRevision,
    plan: {
      kind: 'source-target',
      snapshotId: request.snapshotId,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      evidence: [],
      source: {
        componentSelection: null,
        packages: [],
        cardRegexes: [],
        primaryWorldbooks: [],
      },
      target: {
        componentSelection: {
          coreVersion: '5.2.0',
          cardManifestHash: `sha256:${'f'.repeat(64)}`,
          selectedComponentIds: [],
        },
        packages: [],
        cardRegexes: [],
        primaryWorldbooks: [],
      },
    },
    releaseDocuments: [],
  } satisfies WorkshopTavernApplyWorkerResponse;
}
