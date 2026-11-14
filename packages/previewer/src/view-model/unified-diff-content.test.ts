import { describe, expect, it } from 'vitest';

import type { LocalPreviewDiffV1 } from '@daoyuan/previewer/domain';
import type {
  LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { createLocalPreviewUnifiedDiffViewModelV1 } from './unified-diff';

const PACKAGE_ID = 'dlc:daoyuan.content_diff';
const VERSION = '1.2.3';
const ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000001';
const LEGACY_COMPONENT_ID = 'daoyuan.regex.legacy_character_injection';

function registryIndex(): VerifiedPinnedRegistryIndexV1 {
  return {
    current: {
      cardManifests: [{
        coreVersion: '5.2.0',
        components: [{
          id: LEGACY_COMPONENT_ID,
          displayName: 'Legacy character pool',
        }],
      }],
      packages: [],
    },
  } as unknown as VerifiedPinnedRegistryIndexV1;
}

function unchangedDiff(): LocalPreviewDiffV1 {
  return {
    nodes: [{
      kind: 'package',
      id: PACKAGE_ID,
      change: 'unchanged',
      beforeVersion: VERSION,
      afterVersion: VERSION,
      beforeRuntimeStatus: 'enabled',
      afterRuntimeStatus: 'enabled',
      runtimeStatusChanged: false,
      beforeInstallationOwnership: 'manual',
      afterInstallationOwnership: 'manual',
      installationOwnershipChanged: false,
      hardPinned: false,
      hardExcluded: false,
      provenance: 'actual',
      entries: [{
        entryId: ENTRY_ID,
        kind: 'worldbook',
        change: 'unchanged',
        beforeEnabled: true,
        afterEnabled: true,
        beforeDefaultEnabled: true,
        afterDefaultEnabled: true,
      }],
    }],
    summary: {
      addedNodes: 0,
      removedNodes: 0,
      versionChangedNodes: 0,
      runtimeStatusChangedNodes: 0,
      installationOwnershipChangedNodes: 0,
      changedEntries: 0,
    },
  };
}

function restoredContent(): LocalPreviewPackageContentInventoryV1 {
  return {
    schemaVersion: 1,
    packageId: PACKAGE_ID,
    version: VERSION,
    availability: 'available',
    entries: [{
      detailId: ENTRY_ID,
      entryId: ENTRY_ID,
      kind: 'worldbook',
      title: 'Markdown 渲染测试条目',
      actualContentStatus: 'modified-package-content',
      proposedContentStatus: 'exact',
      contentChangedFromActual: true,
      actualEnabled: true,
      proposedEnabled: true,
      defaultEnabled: true,
      switchChangedFromActual: false,
      diagnostics: [{
        code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
        effect: 'warning',
      }],
    }],
  };
}

describe('local preview unified content diff', () => {
  it('presents one component replacement with expandable Regex content changes', () => {
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
      registryIndex: registryIndex(),
      diff: {
        nodes: [{
          kind: 'component',
          id: 'daoyuan.regex.workshop_character_injection',
          change: 'added',
          beforeVersion: null,
          afterVersion: '5.2.0',
          beforeRuntimeStatus: null,
          afterRuntimeStatus: 'disabled',
          runtimeStatusChanged: false,
          beforeInstallationOwnership: null,
          afterInstallationOwnership: null,
          installationOwnershipChanged: false,
          hardPinned: false,
          hardExcluded: false,
          provenance: null,
          replacementFromId: LEGACY_COMPONENT_ID,
          replacementToId: null,
          entries: [{
            entryId: 'daoyuan.regex.pool_1.workshop',
            beforeEntryId: 'daoyuan.regex.pool_1',
            kind: 'regex',
            change: 'content-changed',
            beforeEnabled: false,
            afterEnabled: false,
            beforeDefaultEnabled: false,
            afterDefaultEnabled: false,
          }],
        }, {
          kind: 'component',
          id: LEGACY_COMPONENT_ID,
          change: 'removed',
          beforeVersion: '5.2.0',
          afterVersion: null,
          beforeRuntimeStatus: 'disabled',
          afterRuntimeStatus: null,
          runtimeStatusChanged: false,
          beforeInstallationOwnership: null,
          afterInstallationOwnership: null,
          installationOwnershipChanged: false,
          hardPinned: false,
          hardExcluded: false,
          provenance: null,
          replacementFromId: null,
          replacementToId: 'daoyuan.regex.workshop_character_injection',
          entries: [],
        }],
        summary: {
          addedNodes: 1,
          removedNodes: 1,
          versionChangedNodes: 0,
          runtimeStatusChangedNodes: 0,
          installationOwnershipChangedNodes: 0,
          changedEntries: 1,
        },
      },
    });

    expect(diff.groups).toMatchObject([{
      groupId: 'added',
      items: [{
        ownerId: 'daoyuan.regex.workshop_character_injection',
        entryGroups: [{
          groupId: 'content-changed',
          items: [{
            entryId: 'daoyuan.regex.pool_1.workshop',
            componentReplacement: true,
          }],
        }],
      }],
    }]);
    expect(diff.summary).toMatchObject({
      changedNodes: 1,
      changedEntries: 1,
    });
    expect(diff.groups[0]?.items[0]?.status).toEqual({
      kind: 'switch',
      from: { kind: 'named', name: 'Legacy character pool' },
    });
  });

  it('shows a content restore as one unified entry adjustment', () => {
    const diff = createLocalPreviewUnifiedDiffViewModelV1({
      diff: unchangedDiff(),
      packageContent: new Map([[
        `${PACKAGE_ID}\u0000${VERSION}`,
        restoredContent(),
      ]]),
    });

    expect(diff.groups).toMatchObject([{
      groupId: 'settings-changed',
      items: [{
        ownerId: PACKAGE_ID,
        status: { kind: 'entries-adjusted' },
        entryGroups: [{
          groupId: 'enabled-changed',
          items: [{
            entryId: ENTRY_ID,
            beforeEnabled: true,
            afterEnabled: true,
            contentChangedFromInstalled: true,
          }],
        }],
      }],
    }]);
    expect(diff.summary).toMatchObject({
      hasChanges: true,
      changedNodes: 1,
      changedEntries: 1,
    });
  });
});
