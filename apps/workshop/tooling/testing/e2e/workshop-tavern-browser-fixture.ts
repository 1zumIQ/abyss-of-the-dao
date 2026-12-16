import type {
  WorkshopTavernApplyPlan,
  WorkshopTavernArtifactTransferV1,
  WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/domain/tavern';

import {
  createWorkshopPrivateArtifactClient,
} from '@daoyuan/previewer/workshop/client/private-artifact-fetch';
import {
  createWorkshopTavernBridgeClient,
  type WorkshopTavernBridgeClient,
  type WorkshopTavernBridgeState,
} from '@daoyuan/previewer/workshop/client/tavern-bridge';

export { createWorkshopPrivateArtifactClient };

type WorkshopBridgeFixture = {
  bridge: WorkshopTavernBridgeClient;
  status: WorkshopTavernBridgeState;
  transfer(): Promise<Readonly<{
    detachedArtifactBytes: number;
    detachedReleaseDocumentBytes: number;
    prepared: Readonly<{
      snapshotId: string;
      previewId: string;
      planHash: string;
    }>;
  }>>;
};

declare global {
  interface Window {
    __workshopBridgeFixture?: WorkshopBridgeFixture;
  }
}

function installBridgeFixture(): void {
  const actionIds = ['handshake_0123456789', 'prepare_0123456789'];
  const bridge = createWorkshopTavernBridgeClient({
    reportingAvailable: false,
    targetWindow: window,
    createActionId: () => {
      const actionId = actionIds.shift();
      if (actionId === undefined) {
        throw new TypeError('Workshop bridge fixture exhausted its actions');
      }
      return actionId;
    },
  });
  const fixture: WorkshopBridgeFixture = {
    bridge,
    status: bridge.getSnapshot(),
    async transfer() {
      const transfer: WorkshopTavernArtifactTransferV1 = {
        release: {
          packageId: 'mod:publisher.example',
          version: '1.0.0',
          artifact: {
            sha256: 'a'.repeat(64),
            byteLength: 4,
            mediaType: 'application/vnd.daoyuan.dymod+zip',
          },
          releaseDocumentSha256: 'b'.repeat(64),
        },
        releaseDocumentBytes: new Uint8Array([1, 2, 3]),
        artifactBytes: new Uint8Array([4, 5, 6, 7]),
      };
      const plan: WorkshopTavernApplyPlan = {
        kind: 'source-target',
        snapshotId: 'snapshot_0123456789',
        registry: {
          trustDomain: 'preview',
          generation: '1',
          indexSha256: 'c'.repeat(64),
        },
        evidence: [transfer.release],
        source: {
          packages: [],
          cardRegexes: [],
          primaryWorldbooks: [],
          cardScripts: [],
          replacements: [],
        },
        target: {
          packages: [{
            release: {
              packageId: transfer.release.packageId,
              version: transfer.release.version,
              artifactSha256: transfer.release.artifact.sha256,
              releaseDocumentSha256:
                transfer.release.releaseDocumentSha256,
            },
            installationOwnership: 'manual',
            contentVersion: 1,
            entries: [{
              entryId: 'entry_fixture_regex',
              kind: 'regex',
              enabled: true,
              body: { mode: 'restore-signed' },
            }],
            patches: [],
          }],
          cardRegexes: [],
          primaryWorldbooks: [],
          cardScripts: [],
          replacements: [],
        },
      };
      const registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1 = {
        descriptorBytes: new Uint8Array([8]),
        indexBytes: new Uint8Array([9]),
      };
      const prepared = await bridge.prepareApply(
        plan,
        registrySnapshot,
        [transfer],
      );
      return {
        detachedArtifactBytes: transfer.artifactBytes.byteLength,
        detachedReleaseDocumentBytes:
          transfer.releaseDocumentBytes.byteLength,
        prepared,
      };
    },
  };
  bridge.subscribe(() => {
    fixture.status = bridge.getSnapshot();
  });
  bridge.connect();
  window.__workshopBridgeFixture = fixture;
}

if (window.location.pathname === '/bridge-client') {
  installBridgeFixture();
}
