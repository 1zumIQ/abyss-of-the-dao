import { describe, expect, it } from 'vitest';

import {
  createLocalSnapshotFromWorkshopTavern,
  deepFreezeLocalPreviewValue,
  type LocalPreviewProposalStateV1,
} from '@/modules/local-preview/domain';

import { createWorkshopTavernApplyPlanDraft } from './tavern-apply-plan';

const CORE_ID = 'daoyuan.core';
const PEACH_COMPONENT_ID = 'daoyuan.桃花灼灼';
const PEACH_ENTRY_ID = 'daoyuan.character.桃幽';
const SNAPSHOT_ID = 'snapshot_0123456789';
const SOURCE_ID = 'primary_0123456789';

function worldbookEntry(enabled: boolean) {
  return {
    uid: 154,
    name: '人物详情：桃幽',
    enabled,
    strategy: {
      type: 'selective' as const,
      keys: [],
      keysSecondary: { logic: 'and_any' as const, keys: [] },
      scanDepth: 'same_as_global' as const,
    },
    position: {
      type: 'at_depth' as const,
      role: 'system' as const,
      depth: 4,
      order: 100,
    },
    content: 'fixture',
    probability: 100,
    recursion: {
      preventIncoming: false,
      preventOutgoing: false,
      delayUntil: null,
    },
    effect: { sticky: null, cooldown: null, delay: null },
  };
}

function proposal(peachEnabled: boolean): LocalPreviewProposalStateV1 {
  return deepFreezeLocalPreviewValue({
    actual: null,
    components: [{
      kind: 'component',
      id: CORE_ID,
      version: '5.3.0',
      required: true,
      enabled: null,
      entries: [],
    }, {
      kind: 'component',
      id: PEACH_COMPONENT_ID,
      version: '5.3.0',
      required: false,
      enabled: peachEnabled,
      entries: [{
        entryId: PEACH_ENTRY_ID,
        kind: 'character',
        enabled: peachEnabled,
        defaultEnabled: true,
        editable: true,
        source: 'actual',
      }],
    }],
    packages: [],
    hardPins: [],
    hardExclusions: [],
    resolution: {
      status: 'resolved',
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: 1,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function plan(peachEnabled: boolean) {
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: SNAPSHOT_ID,
    cardName: '《道渊》v5.3',
    installation: null,
    worldbookEntries: [{
      sourceId: SOURCE_ID,
      source: 'primary',
      managed: null,
      entry: worldbookEntry(true),
    }],
    regexes: [],
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const manifest = {
    coreVersion: '5.3.0',
    source: {
      catalogVersion: 'v53',
      formalName: '《道渊》v5.3',
      aliases: [],
      contentHash: `sha256:${'f'.repeat(64)}`,
    },
    components: [{
      id: CORE_ID,
      displayName: '道渊核心',
      description: '',
      required: true,
      memberEntryIds: [],
      dependencies: {},
      conflicts: {},
    }, {
      id: PEACH_COMPONENT_ID,
      displayName: '桃花灼灼',
      description: '',
      required: false,
      memberEntryIds: [PEACH_ENTRY_ID],
      dependencies: { [CORE_ID]: '>=4.9.0 <6.0.0' },
      conflicts: {},
    }],
    entries: [{
      entryId: PEACH_ENTRY_ID,
      kind: 'character',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'worldbook',
        sourceId: 154,
        sourceName: '人物详情：桃幽',
        contentHash: `sha256:${'e'.repeat(64)}`,
      },
    }],
  };
  const input = {
    requestId: 'request_0123456789',
    snapshotId: SNAPSHOT_ID,
    sessionRevision: 1,
    descriptor: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256: 'a'.repeat(64),
    },
    index: { cardManifests: [manifest], packages: [] },
    binding: {
      status: 'exact',
      coverage: snapshot.coverage,
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'f'.repeat(64)}`,
      matchedNameKind: 'formal',
      manifest,
      entries: [{
        entryId: PEACH_ENTRY_ID,
        kind: 'character',
        status: 'exact',
        sourceIndex: 0,
        enabled: true,
        diagnostics: [],
      }],
      diagnostics: [],
    },
    snapshot,
    recognition: { markerCount: 0, releases: [] },
    proposal: proposal(peachEnabled),
    closure: {
      status: 'complete',
      registryIndexIdentity: { sha256: 'a'.repeat(64), byteLength: 1 },
      releases: [],
      withdrawn: [],
      usage: { releases: 0, releaseDocumentBytes: 0, entries: 0 },
    },
  } as unknown as Parameters<typeof createWorkshopTavernApplyPlanDraft>[0];
  return createWorkshopTavernApplyPlanDraft(input).plan;
}

describe('Workshop Tavern apply plan', () => {
  it('writes only the changed 桃幽 switch for a v5.3 structural core', () => {
    expect(plan(false).primarySwitches).toEqual([{
      sourceId: SOURCE_ID,
      enabled: false,
    }]);
    expect(plan(true).primarySwitches).toEqual([]);
  });
});
