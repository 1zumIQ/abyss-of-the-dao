import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE,
  decodeWorkshopTavernSnapshotBytesV1,
  encodeWorkshopTavernSnapshotBytesV1,
  isWorkshopTavernApplyPhaseDismissible,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV1,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  workshopTavernApplyPlanSchemaV2,
  workshopTavernCapturedInstallationSummarySchemaV1,
  workshopTavernEnvironmentSchemaV1,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernPlanPackageSchemaV1,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  workshopTavernRegexSchemaV1,
  workshopTavernSnapshotSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
} from './workshop-tavern';

const channelId = 'channel_0123456789';
const sessionNonce = 'session_0123456789';
const completeSnapshotEnvironment = {
  componentSelection: null,
  externalRegexes: [],
  coverage: {
    primaryWorldbook: true,
    managedWorldbooks: true,
    characterRegexes: true,
    globalRegexes: false,
    presetRegexes: false,
    runtime: true,
    extensions: true,
    regexExecution: true,
  },
  environment: {
    runtime: {
      sillyTavernVersion: '1.18.0',
      tavernHelperVersion: '4.8.19',
    },
    extensions: [],
    regexExecution: {
      extensionEnabled: false,
      characterAllowed: false,
      activePreset: null,
    },
  },
} as const;
const emptyComponentSelection = {
  coreVersion: '5.3.0',
  cardManifestHash: `sha256:${'b'.repeat(64)}`,
  selectedComponentIds: [],
} as const;

describe('Workshop Tavern protocol codecs', () => {
  it('round-trips current declarative messages', () => {
    const encoded = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'capture-snapshot',
      actionId: 'action_0123456789',
    });

    expect(WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION).toBe(10);
    expect(encoded.schemaVersion).toBe(10);
    expect(workshopTavernFrameMessageCodec.decode(encoded)).toEqual(encoded);
  });

  it('carries the verified final snapshot as the next apply baseline', () => {
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
      snapshotId: 'snapshot_final_0123456789',
      cardName: 'Character',
      installation: null,
      worldbookEntries: [],
      regexes: [],
      ...completeSnapshotEnvironment,
      diagnostics: [],
    });
    const encoded = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'result',
      actionId: 'action_0123456789',
      sourceSnapshotId: 'snapshot_source_0123456789',
      snapshotId: 'snapshot_final_0123456789',
      snapshotBytes,
      partial: false,
    });

    expect(workshopTavernHostMessageCodec.decode(encoded).data).toMatchObject({
      sourceSnapshotId: 'snapshot_source_0123456789',
      snapshotId: 'snapshot_final_0123456789',
      snapshotBytes,
    });
    expect(workshopTavernHostMessageCodec.safeDecode({
      ...encoded,
      data: {
        ...encoded.data,
        sourceSnapshotId: undefined,
        snapshotBytes: undefined,
      },
    }).success).toBe(false);
  });

  it('binds terminal consumption to the exact action and session', () => {
    const recovery = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'terminal-ready',
      actionId: 'connect_0123456789',
      releaseId: 'release-1',
      generation: 1,
      terminalActionId: 'action_0123456789',
    });
    const encoded = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'terminal-ack',
      actionId: 'action_0123456789',
    });

    expect(workshopTavernHostMessageCodec.decode(recovery).data).toMatchObject({
      type: 'terminal-ready',
      terminalActionId: 'action_0123456789',
    });
    expect(workshopTavernFrameMessageCodec.decode(encoded).data).toEqual({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'terminal-ack',
      actionId: 'action_0123456789',
    });
    expect(workshopTavernFrameMessageCodec.safeDecode({
      ...encoded,
      data: {
        ...encoded.data,
        sessionNonce: undefined,
      },
    }).success).toBe(false);
  });

  it('fails closed on future versions and arbitrary RPC fields', () => {
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 4,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    }).success).toBe(false);

    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION + 1,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    }).success).toBe(false);

    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
        javascript: 'alert(1)',
      },
    }).success).toBe(false);
  });

  it('accepts artifact bytes only as bounded transferable arrays', () => {
    const result = workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'prepare-apply',
        actionId: 'action_0123456789',
        plan: {},
        artifacts: [{
          release: {},
          releaseDocumentBytes: new ArrayBuffer(4),
          artifactBytes: new ArrayBuffer(4),
        }],
      },
    });

    expect(result.success).toBe(false);
  });

  it('requires bounded canonical RegistrySnapshot byte transfers for apply', () => {
    const registrySnapshot = {
      descriptorBytes: new Uint8Array([1]),
      indexBytes: new Uint8Array([2]),
    };
    expect(workshopTavernRegistrySnapshotTransferSchemaV1.parse(
      registrySnapshot,
    )).toEqual(registrySnapshot);

    const encoded = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'prepare-apply',
      actionId: 'action_0123456789',
      plan: {
        kind: 'resolved-target',
        snapshotId: 'snapshot_0123456789',
        registry: {
          trustDomain: 'preview',
          generation: '1',
          indexSha256: 'a'.repeat(64),
        },
        componentSelection: {
          ...emptyComponentSelection,
          selectedComponentIds: [],
        },
        packages: [],
        unmanagedRegexRemovals: [],
        builtinRegexChanges: [],
        primarySwitches: [],
      },
      registrySnapshot,
      artifacts: [],
    });
    expect(workshopTavernFrameMessageCodec.decode(encoded).data)
      .toMatchObject({ type: 'prepare-apply', registrySnapshot });
    expect(workshopTavernFrameMessageCodec.safeDecode({
      ...encoded,
      data: { ...encoded.data, registrySnapshot: undefined },
    }).success).toBe(false);
    expect(workshopTavernRegistrySnapshotTransferSchemaV1.safeParse({
      descriptorBytes: new ArrayBuffer(1),
      indexBytes: new Uint8Array([1]),
    }).success).toBe(false);
  });

  it('limits removal-only plans to a sorted non-empty package set', () => {
    const removalPlan = {
      kind: 'package-removal',
      snapshotId: 'snapshot_0123456789',
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      removePackageIds: ['dlc:publisher.alpha', 'mod:publisher.beta'],
    } as const;

    expect(workshopTavernApplyPlanSchemaV2.parse(removalPlan))
      .toEqual(removalPlan);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...removalPlan,
      removePackageIds: [],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...removalPlan,
      removePackageIds: ['mod:publisher.beta', 'dlc:publisher.alpha'],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...removalPlan,
      componentSelection: emptyComponentSelection,
    }).success).toBe(false);
  });

  it('rejects every pre-rebaseline envelope instead of migrating it', () => {
    const legacyV1Frame = {
      schemaVersion: 1,
      data: {
        source: 'daoyuan-workshop-frame',
        channelId,
        sessionNonce,
        type: 'handshake',
        actionId: 'connect_0123456789',
      },
    } as const;
    const legacyHostData = {
      source: 'daoyuan-workshop-host',
      channelId,
      sessionNonce,
      type: 'ready',
      actionId: 'connect_0123456789',
      releaseId: 'release-1',
      generation: 1,
      capabilities: {
        captureSnapshot: true,
        prepareApply: true,
        applyPrepared: true,
        transferableArtifacts: true,
        transferableSnapshots: true,
      },
    } as const;

    expect(workshopTavernFrameMessageCodec.safeDecode(legacyV1Frame).success)
      .toBe(false);
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 2,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    }).success).toBe(false);
    const currentFrame = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'capture-snapshot',
      actionId: 'action_0123456789',
    });
    expect(workshopTavernFrameMessageCodec.safeDecode({
      ...currentFrame,
      schemaVersion: 8,
    }).success).toBe(false);
    for (const schemaVersion of [2, 3, 4, 5, 6, 7, 8]) {
      expect(workshopTavernHostMessageCodec.safeDecode({
        schemaVersion,
        data: legacyHostData,
      }).success).toBe(false);
    }
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 1,
      data: {
        source: 'daoyuan-workshop-frame',
        channelId,
        sessionNonce,
        type: 'capture-snapshot',
        actionId: 'action_0123456789',
      },
    }).success).toBe(false);
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 1,
      data: {
        source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
        channelId,
        sessionNonce,
        type: 'handshake',
        actionId: 'connect_0123456789',
      },
    }).success).toBe(false);
  });

  it('binds page-owned modal lifecycle messages to the current attempt', () => {
    const attemptId = 'connect_0123456789';
    const handshake = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'handshake',
      actionId: attemptId,
      capabilities: { pageOwnedChrome: true },
    });
    const dismiss = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'dismiss-modal',
      actionId: attemptId,
    });
    const modalState = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'modal-state',
      actionId: attemptId,
      dismissible: false,
    });

    expect(workshopTavernFrameMessageCodec.decode(handshake).data)
      .toMatchObject({ type: 'handshake', actionId: attemptId });
    expect(workshopTavernFrameMessageCodec.decode(dismiss).data)
      .toMatchObject({ type: 'dismiss-modal', actionId: attemptId });
    expect(workshopTavernHostMessageCodec.decode(modalState).data)
      .toEqual(modalState.data);
  });

  it('derives apply dismissibility from phase and rejects the old mirror', () => {
    expect([
      isWorkshopTavernApplyPhaseDismissible('preflight'),
      isWorkshopTavernApplyPhaseDismissible('mutating'),
      isWorkshopTavernApplyPhaseDismissible('verifying'),
    ]).toEqual([true, false, false]);

    const applyState = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'apply-state',
      actionId: 'action_0123456789',
      state: 'preflight',
    });
    expect(workshopTavernHostMessageCodec.decode(applyState).data).toEqual(
      applyState.data,
    );
    expect(workshopTavernHostMessageCodec.safeDecode({
      ...applyState,
      data: {
        ...applyState.data,
        dismissible: true,
      },
    }).success).toBe(false);
  });

  it('carries only compatible bounded diagnostics', () => {
    const encoded = workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'failure',
      actionId: 'action_0123456789',
      code: 'host-incompatible',
      partial: false,
      diagnostic: {
        stage: 'content-projection',
        field: 'character-regex.replace-string',
        reason: 'size-limit-exceeded',
      },
    });

    expect(workshopTavernHostMessageCodec.decode(encoded)).toEqual(encoded);
    expect(workshopTavernHostMessageCodec.safeDecode({
      ...encoded,
      data: {
        ...encoded.data,
        diagnostic: {
          stage: 'content-projection',
          field: 'worldbook-entry.strategy.keys-secondary.logic',
          content: 'private worldbook body',
        },
      },
    }).success).toBe(false);
    expect(workshopTavernHostMessageCodec.safeDecode({
      ...encoded,
      data: {
        ...encoded.data,
        diagnostic: {
          stage: 'content-projection',
          field: 'character-regex.identity',
          reason: 'size-limit-exceeded',
        },
      },
    }).success).toBe(false);
  });

  it('defines built-in identity from Tavern-observable behavior only', () => {
    const worldbook = {
      uid: 1,
      name: 'Source locator',
      enabled: true,
      strategy: {
        type: 'selective' as const,
        keys: ['alpha'],
        keysSecondary: { logic: 'and_any' as const, keys: [] },
        scanDepth: 'same_as_global' as const,
      },
      position: {
        type: 'at_depth' as const,
        role: 'system' as const,
        depth: 4,
        order: 100,
      },
      content: 'observable body',
      probability: 100,
      recursion: {
        preventIncoming: false,
        preventOutgoing: false,
        delayUntil: null,
      },
      effect: { sticky: null, cooldown: null, delay: null },
    };
    const baseline = projectWorkshopTavernWorldbookObservableV1(worldbook);

    expect(projectWorkshopTavernWorldbookObservableV1({
      ...worldbook,
      uid: 99,
      name: 'Managed marker',
      enabled: false,
    })).toEqual(baseline);
    expect(projectWorkshopTavernWorldbookObservableV1({
      ...worldbook,
      content: 'changed body',
    })).not.toEqual(baseline);

    const regex = {
      id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
      scriptName: 'Source locator',
      enabled: true,
      findRegex: '/foo/g',
      replaceString: 'bar',
      trimStrings: [],
      source: {
        userInput: true,
        aiOutput: false,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: { display: true, prompt: true },
      runOnEdit: false,
      minDepth: null,
      maxDepth: null,
    };
    expect(projectWorkshopTavernRegexObservableV1({
      ...regex,
      id: '123e4567-e89b-42d3-a456-426614174000',
      scriptName: 'Managed marker',
      enabled: false,
    })).toEqual(projectWorkshopTavernRegexObservableV1(regex));
    expect(projectWorkshopTavernRegexObservableV1({
      ...regex,
      substituteRegex: 2,
    })).not.toEqual(projectWorkshopTavernRegexObservableV1(regex));
  });

  it('separates finite host observations from strict Workshop writes', () => {
    const observedRegex = {
      id: 'legacy-imported-id',
      scriptName: 'Imported Regex',
      enabled: true,
      findRegex: '/foo/g',
      replaceString: 'bar',
      trimStrings: [],
      source: {
        userInput: true,
        aiOutput: false,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: { display: true, prompt: false },
      runOnEdit: false,
      substituteRegex: 2,
      minDepth: 1.5,
      maxDepth: null,
    };
    const observedWorldbook = {
      uid: 1,
      name: 'Imported Worldbook entry',
      enabled: true,
      strategy: {
        type: 'selective' as const,
        keys: [],
        keysSecondary: { logic: 'and_any' as const, keys: [] },
        scanDepth: 2.5,
      },
      position: {
        type: 'at_depth' as const,
        role: 'system' as const,
        depth: -3.5,
        order: 10.5,
      },
      content: 'body',
      probability: 125.5,
      recursion: {
        preventIncoming: false,
        preventOutgoing: false,
        delayUntil: 1.5,
      },
      effect: { sticky: 2.5, cooldown: null, delay: null },
    };

    expect(workshopTavernObservedRegexSchemaV1.safeParse(observedRegex).success)
      .toBe(true);
    expect(workshopTavernRegexSchemaV1.safeParse(observedRegex).success)
      .toBe(false);
    expect(workshopTavernObservedWorldbookEntrySchemaV1.safeParse(
      observedWorldbook,
    ).success).toBe(true);
    expect(workshopTavernWorldbookEntrySchemaV1.safeParse(
      observedWorldbook,
    ).success).toBe(false);
    expect(workshopTavernObservedRegexSchemaV1.safeParse({
      ...observedRegex,
      minDepth: Number.NaN,
    }).success).toBe(false);
  });

  it('accepts ordinary switches and complete reviewed implementation intents', () => {
    const content = (replaceString: string) => ({
      findRegex: '/foo/g',
      replaceString,
      trimStrings: [],
      source: {
        userInput: true,
        aiOutput: false,
        slashCommand: false,
        worldInfo: false,
        reasoning: false,
      },
      destination: { display: true, prompt: true },
      runOnEdit: false,
      minDepth: null,
      maxDepth: null,
    });
    const implementationChanges = Array.from({ length: 8 }, (_, index) => ({
        sourceId: `source_${String(index).padStart(8, '0')}`,
        sourceEntryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
          .members[index].sourceEntryId,
        targetEntryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
          .members[index].generatedEntryId,
        sourceIdentity: {
          id: `123e4567-e89b-42d3-a456-42661417400${index}`,
          scriptName: `Random pool ${index}`,
        },
        initial: { enabled: index % 2 === 0, content: content(`legacy-${index}`) },
        target: { enabled: index % 2 === 0, content: content(`workshop-${index}`) },
        implementation: {
          sourceComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
          targetComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        },
    }));
    const plan = {
      kind: 'resolved-target' as const,
      snapshotId: 'snapshot_0123456789',
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      componentSelection: emptyComponentSelection,
      packages: [],
      unmanagedRegexRemovals: [],
      builtinRegexChanges: implementationChanges,
      primarySwitches: [],
    };

    expect(workshopTavernApplyPlanSchemaV2.safeParse(plan).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      worldbookEntries: [],
      regexes: [],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => ({
        ...change,
        targetEntryId: change.sourceEntryId,
        target: index === 0
          ? {
              enabled: !change.initial.enabled,
              content: content('restored-source'),
            }
          : change.initial,
        implementation: {
          sourceComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
          targetComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
        },
      })),
    }).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change) => ({
        ...change,
        implementation: {
          sourceComponentId: null,
          targetComponentId:
            WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
        },
      })),
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => (
        index === 0
          ? {
              ...change,
              target: { ...change.target, enabled: !change.initial.enabled },
            }
          : change
      )),
    }).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => (
        index === 1
          ? { ...change, sourceIdentity: implementationChanges[0].sourceIdentity }
          : change
      )),
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.slice(0, 7),
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => (
        index === 0 ? { ...change, targetEntryId: change.sourceEntryId } : change
      )),
    }).success).toBe(false);

    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      builtinRegexChanges: [{
        ...implementationChanges[0],
        sourceEntryId: 'daoyuan.regex.ordinary',
        targetEntryId: 'daoyuan.regex.ordinary',
        initial: { ...implementationChanges[0].initial, enabled: true },
        target: { ...implementationChanges[0].initial, enabled: false },
        implementation: null,
      }],
    }).success).toBe(true);
  });

  it('carries only bounded body intent and rejects pre-v9 plan bodies', () => {
    const release = {
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifact: {
        sha256: 'a'.repeat(64),
        byteLength: 1,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
      releaseDocumentSha256: 'b'.repeat(64),
    } as const;
    const imageUrl = 'https://images.example/portrait.webp';
    const characterEntry = {
      entryId: 'character-entry',
      kind: 'character' as const,
      enabled: true,
      body: { mode: 'preserve-current' as const },
    };
    const worldbookEntry = {
      entryId: 'worldbook-entry',
      kind: 'worldbook' as const,
      enabled: true,
      body: { mode: 'restore-signed' as const },
    };
    const currentPlanPackage = {
      release,
      entries: [characterEntry, worldbookEntry],
    };

    expect(workshopTavernPlanPackageSchemaV1.parse(currentPlanPackage))
      .toEqual(currentPlanPackage);
    const plan = {
      kind: 'resolved-target' as const,
      snapshotId: 'snapshot_0123456789',
      registry: {
        trustDomain: 'preview' as const,
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      componentSelection: emptyComponentSelection,
      packages: [currentPlanPackage],
      unmanagedRegexRemovals: [],
      builtinRegexChanges: [],
      primarySwitches: [],
    };
    expect(workshopTavernApplyPlanSchemaV2.safeParse(plan).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      packages: [{
        ...currentPlanPackage,
        entries: [
          characterEntry,
          { ...worldbookEntry, entryId: characterEntry.entryId },
        ],
      }],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      packages: [currentPlanPackage, currentPlanPackage],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      unmanagedRegexRemovals: [{
        release,
        entries: [{ entryId: 'regex-entry', kind: 'regex' }],
      }],
    }).success).toBe(false);
    expect(workshopTavernPlanPackageSchemaV1.safeParse({
      release,
      entries: [{
        ...characterEntry,
        displayName: 'Forged Character',
        images: [],
      }],
    }).success).toBe(false);
    expect(workshopTavernPlanPackageSchemaV1.safeParse({
      release,
      entries: [{
        ...characterEntry,
        body: { mode: 'release-document', raw: {} },
      }],
    }).success).toBe(false);
    const characterLedgerEntry = {
      entryId: characterEntry.entryId,
      kind: characterEntry.kind,
      displayName: '林雪\n别名',
      images: [{
        url: imageUrl,
        theme: 'default',
        tags: ['portrait'],
        comment: '默认立绘',
      }],
    } as const;
    const worldbookLedgerEntry = {
      entryId: worldbookEntry.entryId,
      kind: worldbookEntry.kind,
      displayName: '玄门设定',
      images: [{
        url: 'https://images.example/sect.webp',
        theme: 'map',
        tags: ['lore', 'location'],
      }],
    } as const;
    const currentInstallation = {
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      planHash: 'c'.repeat(64),
      packages: [{
        packageId: release.packageId,
        version: release.version,
        artifactSha256: release.artifact.sha256,
        releaseDocumentSha256: release.releaseDocumentSha256,
        entries: [characterLedgerEntry, worldbookLedgerEntry],
      }],
    };
    expect(workshopTavernInstallationSummarySchemaV1.parse(
      currentInstallation,
    )).toEqual(currentInstallation);

    expect(workshopTavernPlanPackageSchemaV1.safeParse({
      release,
      imageAssets: {
        'asset_018f0f24-7b6c-7a11-8bc4-121212121212': imageUrl,
      },
      entries: [{
        ...characterEntry,
        raw: {},
      }],
    }).success).toBe(false);
    expect(workshopTavernInstallationSummarySchemaV1.safeParse({
      ...currentInstallation,
      packages: [{
        ...currentInstallation.packages[0],
        imageAssets: null,
        entries: [{
          entryId: 'character-entry',
          kind: 'character',
          displayName: null,
          images: null,
        }],
      }],
    }).success).toBe(false);
    const historicalCapture = {
      ...currentInstallation,
      packages: [{
        ...currentInstallation.packages[0],
        entries: currentInstallation.packages[0].entries.map((entry) => ({
          ...entry,
          displayName: null,
          images: null,
        })),
      }],
    };
    expect(workshopTavernCapturedInstallationSummarySchemaV1.parse(
      historicalCapture,
    )).toEqual(historicalCapture);
    expect(workshopTavernSnapshotSchemaV1.safeParse({
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: historicalCapture,
      worldbookEntries: [],
      regexes: [],
      ...completeSnapshotEnvironment,
      diagnostics: [],
    }).success).toBe(true);
  });

  it('caps target and unmanaged removal releases as one transport budget', () => {
    const release = (index: number) => ({
      packageId: `mod:publisher.package_${String(index).padStart(3, '0')}`,
      version: '1.0.0',
      artifact: {
        sha256: 'a'.repeat(64),
        byteLength: 1,
        mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
      },
      releaseDocumentSha256: 'b'.repeat(64),
    });
    const targetCount = Math.floor(
      WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages / 2,
    );
    const packages = Array.from({ length: targetCount }, (_, index) => ({
      release: release(index),
      entries: [{
        entryId: `target-entry-${index}`,
        kind: 'regex' as const,
        enabled: true,
        body: { mode: 'restore-signed' as const },
      }],
    }));
    const unmanagedRegexRemovals = Array.from(
      { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages - targetCount },
      (_, index) => ({
        release: release(targetCount + index),
        entries: [{
          entryId: `removal-entry-${index}`,
          kind: 'regex' as const,
        }],
      }),
    );
    const plan = {
      kind: 'resolved-target' as const,
      snapshotId: 'snapshot_0123456789',
      registry: {
        trustDomain: 'preview' as const,
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      componentSelection: emptyComponentSelection,
      packages,
      unmanagedRegexRemovals,
      builtinRegexChanges: [],
      primarySwitches: [],
    };

    expect(workshopTavernApplyPlanSchemaV2.safeParse(plan).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...plan,
      unmanagedRegexRemovals: [
        ...unmanagedRegexRemovals,
        {
          release: release(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
          entries: [{
            entryId: 'removal-entry-over-limit',
            kind: 'regex' as const,
          }],
        },
      ],
    }).success).toBe(false);
  });

  it('requires the complete current snapshot projection', () => {
    const incomplete = {
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: null,
      worldbookEntries: [],
      regexes: [],
      diagnostics: [],
    };

    expect(workshopTavernSnapshotSchemaV1.safeParse(incomplete).success)
      .toBe(false);
    expect(workshopTavernSnapshotSchemaV1.safeParse({
      ...incomplete,
      componentSelection: null,
      externalRegexes: [],
      coverage: {
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: false,
        presetRegexes: false,
        runtime: true,
        extensions: true,
        regexExecution: true,
      },
      environment: completeSnapshotEnvironment.environment,
    }).success).toBe(true);

    const unknownRegexExecution = {
      ...completeSnapshotEnvironment,
      coverage: {
        ...completeSnapshotEnvironment.coverage,
        regexExecution: false,
      },
      environment: {
        ...completeSnapshotEnvironment.environment,
        regexExecution: null,
      },
    } as const;
    expect(workshopTavernSnapshotSchemaV1.safeParse({
      ...incomplete,
      ...unknownRegexExecution,
    }).success).toBe(true);
    expect(workshopTavernSnapshotSchemaV1.safeParse({
      ...incomplete,
      ...unknownRegexExecution,
      coverage: completeSnapshotEnvironment.coverage,
    }).success).toBe(false);
    expect(workshopTavernSnapshotSchemaV1.safeParse({
      ...incomplete,
      ...completeSnapshotEnvironment,
      coverage: unknownRegexExecution.coverage,
    }).success).toBe(false);
  });

  it('models only locally provable extension and Regex execution state', () => {
    expect(WORKSHOP_TAVERN_SUPPORTED_SILLY_TAVERN_VERSION_RANGE)
      .toBe('>=1.18.0');

    const installed = {
      id: 'JS-Slash-Runner',
      versionRange: '>=4.8.14',
      installed: true,
      enabled: true,
      type: 'local',
      version: '4.8.19',
    } as const;
    const environment = {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [installed],
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: false,
        activePreset: {
          apiId: 'openai',
          name: 'Workshop preset',
          allowed: true,
        },
      },
    } as const;

    expect(workshopTavernEnvironmentSchemaV1.parse(environment))
      .toEqual(environment);
    expect(workshopTavernEnvironmentSchemaV1.parse({
      ...environment,
      regexExecution: null,
    })).toEqual({ ...environment, regexExecution: null });
    expect(workshopTavernEnvironmentSchemaV1.safeParse({
      ...environment,
      extensions: [{
        id: 'missing-extension',
        versionRange: '*',
        installed: false,
      }],
    }).success).toBe(true);
    expect(workshopTavernEnvironmentSchemaV1.safeParse({
      ...environment,
      extensions: [{ ...installed, upToDate: true }],
    }).success).toBe(false);
    expect(workshopTavernEnvironmentSchemaV1.safeParse({
      ...environment,
      extensions: [{
        id: 'missing-extension',
        versionRange: '*',
        installed: false,
        enabled: false,
        type: null,
        version: null,
      }],
    }).success).toBe(false);
    expect(workshopTavernEnvironmentSchemaV1.safeParse({
      ...environment,
      regexExecution: {
        ...environment.regexExecution,
        activePreset: { allowed: true },
      },
    }).success).toBe(false);
  });

  it('encodes one bounded canonical snapshot byte sequence', () => {
    const snapshot = workshopTavernSnapshotSchemaV1.parse({
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: null,
      worldbookEntries: [],
      regexes: [],
      ...completeSnapshotEnvironment,
      diagnostics: [],
    });
    const bytes = encodeWorkshopTavernSnapshotBytesV1(snapshot);
    expect(decodeWorkshopTavernSnapshotBytesV1(bytes)).toEqual(snapshot);
    expect(() => decodeWorkshopTavernSnapshotBytesV1(
      new TextEncoder().encode(' { }'),
    )).toThrow();
  });

  it('rejects an aggregate snapshot over budget before transport', () => {
    const content = 'x'.repeat(512 * 1_024);
    expect(() => encodeWorkshopTavernSnapshotBytesV1({
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      installation: null,
      worldbookEntries: Array.from({ length: 32 }, (_, index) => ({
        sourceId: `source_${index.toString().padStart(8, '0')}`,
        source: 'managed-additional',
        managed: null,
        entry: {
          uid: index,
          name: `entry-${index}`,
          enabled: true,
          strategy: {
            type: 'constant',
            keys: [],
            keysSecondary: { logic: 'and_any', keys: [] },
            scanDepth: 'same_as_global',
          },
          position: {
            type: 'at_depth',
            role: 'system',
            depth: 4,
            order: index,
          },
          content,
          probability: 100,
          recursion: {
            preventIncoming: false,
            preventOutgoing: false,
            delayUntil: null,
          },
          effect: { sticky: null, cooldown: null, delay: null },
        },
      })),
      regexes: [],
      ...completeSnapshotEnvironment,
      diagnostics: [],
    })).toThrow('snapshot exceeds its byte budget');
  });
});
