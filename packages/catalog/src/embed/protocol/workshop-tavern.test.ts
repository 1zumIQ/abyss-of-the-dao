import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  decodeWorkshopTavernSnapshotBytesV1,
  encodeWorkshopTavernSnapshotBytesV1,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernWorldbookObservableV1,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  workshopTavernApplyPlanSchemaV1,
  workshopTavernCapturedInstallationSummarySchemaV1,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernPlanPackageSchemaV1,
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
  },
  environment: { runtime: null, extensions: [] },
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

    expect(WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION).toBe(6);
    expect(encoded.schemaVersion).toBe(6);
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
    for (const schemaVersion of [2, 3, 4]) {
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
      snapshotId: 'snapshot_0123456789',
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      componentSelection: emptyComponentSelection,
      packages: [],
      worldbookEntries: [],
      regexes: [],
      builtinRegexChanges: implementationChanges,
      primarySwitches: [],
    };

    expect(workshopTavernApplyPlanSchemaV1.safeParse(plan).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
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
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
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
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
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
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => (
        index === 1
          ? { ...change, sourceIdentity: implementationChanges[0].sourceIdentity }
          : change
      )),
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.slice(0, 7),
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      builtinRegexChanges: implementationChanges.map((change, index) => (
        index === 0 ? { ...change, targetEntryId: change.sourceEntryId } : change
      )),
    }).success).toBe(false);

    expect(workshopTavernApplyPlanSchemaV1.safeParse({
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

  it('carries exact entity images and rejects pre-rebaseline inventories', () => {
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
      displayName: '林雪\n别名',
      images: [{
        url: imageUrl,
        theme: 'default',
        tags: ['portrait'],
        comment: '默认立绘',
      }],
    };
    const worldbookEntry = {
      entryId: 'worldbook-entry',
      kind: 'worldbook' as const,
      enabled: true,
      displayName: '玄门设定',
      images: [{
        url: 'https://images.example/sect.webp',
        theme: 'map',
        tags: ['lore', 'location'],
      }],
    };
    const currentPlanPackage = {
      release,
      entries: [characterEntry, worldbookEntry],
    };

    expect(workshopTavernPlanPackageSchemaV1.parse(currentPlanPackage))
      .toEqual(currentPlanPackage);
    for (const displayName of ['名'.repeat(101), 'e\u0301', '名称\r别名']) {
      expect(workshopTavernPlanPackageSchemaV1.safeParse({
        ...currentPlanPackage,
        entries: [{ ...characterEntry, displayName }, worldbookEntry],
      }).success).toBe(false);
    }
    expect(workshopTavernPlanPackageSchemaV1.safeParse({
      release,
      entries: [{
        entryId: 'character-entry',
        kind: 'character',
        enabled: true,
      }],
    }).success).toBe(false);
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
        entries: [{
          entryId: characterEntry.entryId,
          kind: characterEntry.kind,
          displayName: characterEntry.displayName,
          images: characterEntry.images,
        }, {
          entryId: worldbookEntry.entryId,
          kind: worldbookEntry.kind,
          displayName: worldbookEntry.displayName,
          images: worldbookEntry.images,
        }],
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
        images: [{
          assetId: 'asset_018f0f24-7b6c-7a11-8bc4-121212121212',
          theme: 'default',
        }],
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
    expect(workshopTavernPlanPackageSchemaV1.safeParse({
      release,
      entries: [{
        ...characterEntry,
        images: [{
          ...characterEntry.images[0],
          tags: ['portrait', 'portrait'],
        }],
      }],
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
      },
      environment: { runtime: null, extensions: [] },
    }).success).toBe(true);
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
