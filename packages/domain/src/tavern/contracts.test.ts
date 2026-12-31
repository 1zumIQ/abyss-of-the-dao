import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';
import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  installableWorkshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';

import {
  WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT,
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION,
  WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION,
  WorkshopTavernSnapshotLimitError,
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytes,
  isWorkshopTavernApplyPhaseDismissible,
  isWorkshopTavernEntryInventoryContainedV1,
  isWorkshopTavernEntryInventoryExactV1,
  isWorkshopTavernPlanReleaseExactV1,
  observableWorkshopTavernWorldbookSecondaryKeys,
  projectWorkshopTavernRegexObservableV1,
  projectWorkshopTavernObservableV2ToV1,
  projectWorkshopTavernWorldbookObservableV1,
  projectWorkshopTavernWorldbookObservableV2,
  boundWorkshopTavernFailureEvidenceV4,
  workshopTavernWriteOutcome,
  workshopTavernCacheConflictFieldNameSchemaV1,
  workshopTavernConnectionRequestCodec,
  workshopTavernFrameMessageCodec,
  workshopTavernFrameMessageDataSchemaV1,
  workshopTavernFrameMessageDataSchemaV3,
  workshopTavernHostMessageCodec,
  workshopTavernApplyPlanSchemaV1,
  workshopTavernApplyPlanSchemaV2,
  workshopTavernApplyPlanSchemaV3,
  WorkshopTavernUnsupportedPlanError,
  workshopTavernArtifactTransfersSchemaV1,
  workshopTavernCapturedInstallationSummarySchemaV1,
  workshopTavernCapturedComponentSelectionSchemaV1,
  workshopTavernComponentSelectionStateSchemaV1,
  workshopTavernEnvironmentSchemaV1,
  workshopTavernInstallationSummarySchemaV1,
  workshopTavernObservedRegexSchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV1,
  workshopTavernObservedWorldbookEntrySchemaV2,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernPlanSourcePackageSchemaV1,
  workshopTavernPlanSourcePackageSchemaV2,
  workshopTavernPlanTargetPackageSchemaV1,
  workshopTavernPlanTargetPackageSchemaV2,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  workshopTavernRegexSchemaV1,
  workshopTavernReleaseCoordinateKeyV1,
  workshopTavernSnapshotSchemaV1,
  workshopTavernWorldbookEntrySchemaV1,
  workshopTavernWorldbookEntrySchemaV2,
  type WorkshopTavernWorldbookEntryV1,
  type WorkshopTavernRegexV1,
  type WorkshopTavernReleaseIdentityV1,
} from './contracts';
import {
  encodeWorkshopTavernSnapshotBytesV1,
  encodeWorkshopTavernSnapshotBytesV2,
  encodeWorkshopTavernSnapshotBytesV3,
  encodeWorkshopTavernSnapshotBytesV4,
  encodeWorkshopTavernSnapshotBytesV5,
} from '@daoyuan/domain/tavern/testing/snapshot-writers';
import {
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from './character-regex-contract';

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
const registryIdentity = {
  trustDomain: 'preview',
  generation: '1',
  indexSha256: 'a'.repeat(64),
} as const;
const emptySourceTargetPlan = {
  kind: 'source-target',
  snapshotId: 'snapshot_0123456789',
  registry: registryIdentity,
  evidence: [],
  source: {
    componentSelection: null,
    packages: [],
    cardRegexes: [],
    primaryWorldbooks: [],
  },
  target: {
    componentSelection: emptyComponentSelection,
    packages: [],
    cardRegexes: [],
    primaryWorldbooks: [],
  },
} as const;

/** The current plan V3: no component selection, every switch scope, replacements. */
const emptyPlanV3 = {
  kind: 'source-target',
  snapshotId: 'snapshot_0123456789',
  registry: registryIdentity,
  evidence: [],
  source: { packages: [], cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [] },
  target: { packages: [], cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [] },
} as const;

/** A snapshot as the current reader returns it: no captured component selection. */
function withoutComponentSelection<Snapshot extends { componentSelection?: unknown }>(
  { componentSelection: _componentSelection, ...snapshot }: Snapshot,
): Omit<Snapshot, 'componentSelection'> {
  return snapshot;
}

function planReleaseOf({ packageId, version, artifact, releaseDocumentSha256 }: WorkshopTavernReleaseIdentityV1) {
  return { packageId, version, artifactSha256: artifact.sha256, releaseDocumentSha256 };
}

const baseWorldbookEntry = {
  uid: 1,
  name: 'Managed entry',
  enabled: true,
  strategy: {
    type: 'selective',
    keys: ['alpha'],
    keysSecondary: { logic: 'and_any', keys: [] },
    scanDepth: 'same_as_global',
  },
  position: {
    type: 'at_depth',
    role: 'system',
    depth: 4,
    order: 100,
  },
  content: 'body',
  probability: 100,
  recursion: {
    preventIncoming: false,
    preventOutgoing: false,
    delayUntil: null,
  },
  effect: { sticky: null, cooldown: null, delay: null },
} satisfies WorkshopTavernWorldbookEntryV1;
const baseRegexContent = {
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
} satisfies Omit<WorkshopTavernRegexV1, 'id' | 'scriptName' | 'enabled'>;

describe('Workshop Tavern protocol codecs', () => {
  it('decodes listener readiness independently from the business message protocols', () => {
    const request = {
      schemaVersion: 1,
      data: {
        source: 'daoyuan-workshop-tavern-frame',
        type: 'request-connection',
      },
    };
    const decoded = workshopTavernConnectionRequestCodec.decode(request);
    expect(workshopTavernConnectionRequestCodec.encode(decoded.data)).toEqual(request);
    expect(workshopTavernFrameMessageCodec.safeDecode(request).success).toBe(false);
    expect(workshopTavernHostMessageCodec.safeDecode(request).success).toBe(false);
    for (const invalid of [
      request.data,
      { ...request, schemaVersion: 2 },
      { ...request, data: { ...request.data, source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE } },
      { ...request, data: { ...request.data, type: 'handshake' } },
    ]) {
      expect(workshopTavernConnectionRequestCodec.safeDecode(invalid).success).toBe(false);
    }
  });

  it('normalizes component ID sets identically in state, captured records and both plan sides', () => {
    const input = { ...emptyComponentSelection, selectedComponentIds: ['daoyuan.b', 'daoyuan.a', 'daoyuan.b'] };
    const before = JSON.stringify(input);
    const expected = ['daoyuan.a', 'daoyuan.b'];
    const state = workshopTavernComponentSelectionStateSchemaV1.parse(input);
    const captured = workshopTavernCapturedComponentSelectionSchemaV1.parse({ ...input,
      kind: 'component-selection', installationId: '123e4567-e89b-42d3-a456-426614174000', revision: 1,
      planHash: 'a'.repeat(64),
    });
    const plan = workshopTavernApplyPlanSchemaV1.parse({ ...emptySourceTargetPlan,
      source: { ...emptySourceTargetPlan.source, componentSelection: input },
      target: { ...emptySourceTargetPlan.target, componentSelection: input },
    });
    expect(state.selectedComponentIds).toEqual(expected);
    expect(captured.selectedComponentIds).toEqual(expected);
    expect(plan.source.componentSelection).toEqual(state);
    expect(plan.target.componentSelection).toEqual(state);
    expect(workshopTavernComponentSelectionStateSchemaV1.parse(state)).toEqual(state);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('checks component ID validity and input limits before set normalization', () => {
    for (const selectedComponentIds of [['invalid'], Array(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages + 1).fill('daoyuan.a')]) {
      expect(workshopTavernComponentSelectionStateSchemaV1.safeParse({ ...emptyComponentSelection, selectedComponentIds }).success).toBe(false);
    }
  });

  it('round-trips current declarative messages', () => {
    const encoded = workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'capture-snapshot',
      actionId: 'action_0123456789',
    });

    // Shipped wire contract: the frame message envelope version.
    expect(WORKSHOP_TAVERN_PROTOCOL_SCHEMA_VERSION).toBe(1);
    expect(encoded.schemaVersion).toBe(1);
    expect(workshopTavernFrameMessageCodec.decode(encoded).data).toEqual(encoded.data);
  });

  it('preserves V1 while versioning group-aware Worldbook and snapshot writes', () => {
    const v2Entry = {
      ...baseWorldbookEntry,
      group: '欧阳灵',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true as const,
      outletName: '剧情出口',
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'automation-1',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'continue'] as const,
      ignoreBudget: true,
    };

    expect(workshopTavernWorldbookEntrySchemaV1.safeParse(v2Entry).success)
      .toBe(false);
    expect(workshopTavernWorldbookEntrySchemaV2.parse(v2Entry)).toEqual(v2Entry);
    expect(workshopTavernObservedWorldbookEntrySchemaV2.parse(v2Entry))
      .toEqual(v2Entry);

    // Frozen canonical bytes: the shipped raw V1 writer plus the envelope
    // writers this reader must keep accepting (schema-evolution.md §7.2).
    const frozenRawV1SnapshotBytes = `{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v1_0123456789","worldbookEntries":[{"entry":{"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"name":"Managed entry","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"uid":1},"managed":null,"source":"managed-additional","sourceId":"source_v1_0123456789"}]}`;
    const frozenSnapshotEnvelopeV2Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"Managed entry","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":null,"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":2}`;
    const frozenSnapshotEnvelopeV3Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"[MOD][包名][1.0.0][条目名]","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":{"artifactSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","entryId":"entry_01890d57-02d8-7cc1-98a1-123456789abc","kind":"worldbook","packageId":"mod:pub_v1_11111111111111111111111111111111.package","version":"1.0.0"},"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":3}`;
    const frozenSnapshotEnvelopeV4Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[{"code":"ownership-ambiguous","ownership":{"candidates":[{"bindingCount":2,"bound":true,"characterMatches":null,"expectedNameMatches":null,"installationMatches":null,"ledgerCount":0,"nameTruncated":false,"reasons":["binding-count","ledger-count","invalid-binding"],"validBindingCount":0,"validLedgerCount":0,"worldbookName":"测试世界书"}],"omittedCandidateCount":0}}],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"Managed entry","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":null,"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":4}`;
    const frozenSnapshotEnvelopeV5Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"extensions":true,"globalRegexes":false,"managedWorldbooks":true,"presetRegexes":false,"primaryWorldbook":true,"regexExecution":true,"runtime":true},"diagnostics":[{"code":"ownership-ambiguous","ownership":{"candidates":[{"bindingCount":2,"bound":true,"characterMatches":null,"expectedNameMatches":null,"installationMatches":null,"ledgerCount":0,"nameTruncated":false,"reasons":["binding-count","ledger-count","invalid-binding"],"validBindingCount":0,"validLedgerCount":0,"worldbookName":"测试世界书"}],"omittedCandidateCount":0}}],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"}},"externalRegexes":[],"installation":null,"regexes":[],"snapshotId":"snapshot_v2_0123456789","worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"Managed entry","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":null,"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":5}`;
    const v1Bytes = new TextEncoder().encode(frozenRawV1SnapshotBytes);
    expect(decodeWorkshopTavernSnapshotBytes(v1Bytes).worldbookEntries[0]?.entry)
      .toMatchObject({
        group: '',
        groupOverride: false,
        groupWeight: 100,
        useGroupScoring: 'same_as_global',
      });

    const v2Bytes = new TextEncoder().encode(frozenSnapshotEnvelopeV2Bytes);
    expect(JSON.parse(new TextDecoder().decode(v2Bytes))).toMatchObject({
      schemaVersion: 2,
    });
    expect(decodeWorkshopTavernSnapshotBytes(v2Bytes).worldbookEntries[0]?.entry)
      .toEqual(v2Entry);
    const v3Bytes = new TextEncoder().encode(frozenSnapshotEnvelopeV3Bytes);
    expect(decodeWorkshopTavernSnapshotBytes(v3Bytes).worldbookEntries[0])
      .toMatchObject({
        managed: {
          packageId: 'mod:pub_v1_11111111111111111111111111111111.package',
          version: '1.0.0',
          artifactSha256: 'a'.repeat(64),
          entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
          kind: 'worldbook',
        },
        entry: { name: '[MOD][包名][1.0.0][条目名]', group: '欧阳灵', outletName: '剧情出口' },
      });
    const ownership = { candidates: [{
      worldbookName: '测试世界书', nameTruncated: false, bound: true,
      bindingCount: 2, ledgerCount: 0, validBindingCount: 0, validLedgerCount: 0,
      characterMatches: null, installationMatches: null, expectedNameMatches: null,
      reasons: ['binding-count', 'ledger-count', 'invalid-binding'],
    }], omittedCandidateCount: 0 };
    const v4Bytes = new TextEncoder().encode(frozenSnapshotEnvelopeV4Bytes);
    expect(JSON.parse(new TextDecoder().decode(v4Bytes)).schemaVersion).toBe(4);
    expect(decodeWorkshopTavernSnapshotBytes(v4Bytes).diagnostics[0]?.ownership)
      .toEqual(ownership);
    const withEvidence = {
      ...JSON.parse(new TextDecoder().decode(v2Bytes)).data,
      diagnostics: [{ code: 'ownership-ambiguous', ownership }],
    };
    for (const encode of [encodeWorkshopTavernSnapshotBytesV2, encodeWorkshopTavernSnapshotBytesV3]) {
      expect(zodIssuesThrownBy(() => encode(withEvidence)))
        .toContainEqual(zodIssue(['diagnostics', 0], 'unrecognized_keys', { keys: ['ownership'] }));
    }
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytesV4({ ...withEvidence,
      diagnostics: [{ code: 'ownership-ambiguous', ownership: { ...ownership,
        candidates: Array.from({ length: 17 }, () => ownership.candidates[0]) } }] })))
      .toContainEqual(zodIssue(['diagnostics', 0, 'ownership', 'candidates'], 'too_big'));
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytesV4({ ...withEvidence,
      diagnostics: [{ code: 'ownership-ambiguous', ownership: { ...ownership,
        candidates: [{ ...ownership.candidates[0], body: 'private' }] } }] })))
      .toContainEqual(zodIssue(['diagnostics', 0, 'ownership', 'candidates', 0], 'unrecognized_keys', { keys: ['body'] }));
    // A host that wrote Envelope v1-v5 never read character scripts: unknown, not empty.
    const withoutScriptCoverage = {
      ...withEvidence,
      scripts: [],
      unusableItems: [],
      coverage: { ...withEvidence.coverage, characterScripts: false, scriptExecution: false },
      environment: { ...withEvidence.environment, scriptExecution: null },
    };
    const v5Bytes = new TextEncoder().encode(frozenSnapshotEnvelopeV5Bytes);
    expect(new TextDecoder().decode(encodeWorkshopTavernSnapshotBytesV5(withEvidence)))
      .toBe(frozenSnapshotEnvelopeV5Bytes);
    // The current snapshot carries no component selection: a captured one is dropped unread.
    expect(decodeWorkshopTavernSnapshotBytes(v5Bytes)).toEqual(withoutComponentSelection(withoutScriptCoverage));
    expect(decodeWorkshopTavernSnapshotBytes(v4Bytes).scripts).toEqual([]);
    expect(decodeWorkshopTavernSnapshotBytes(v1Bytes).coverage.characterScripts).toBe(false);
    // Shipped wire contract: the snapshot envelope version hosts write.
    expect(WORKSHOP_TAVERN_SNAPSHOT_SCHEMA_VERSION).toBe(7);
    const current = withoutComponentSelection(withoutScriptCoverage);
    const v6Bytes = encodeWorkshopTavernSnapshotBytes(current);
    // Without an installation the snapshot is written down-level as v6.
    expect(JSON.parse(new TextDecoder().decode(v6Bytes)).schemaVersion).toBe(6);
    expect(decodeWorkshopTavernSnapshotBytes(v6Bytes)).toEqual(current);
    // A host that reads character scripts needs v6 even with none installed:
    // v5 reads its coverage as unknown. Current Helper always offers the
    // collection, so snapshot v6 (and host message v9) have no lower down-level.
    const withScriptCoverage = {
      ...current,
      coverage: { ...current.coverage, characterScripts: true, scriptExecution: true },
      environment: { ...current.environment, scriptExecution: { characterEnabled: true } },
    };
    expect(decodeWorkshopTavernSnapshotBytes(encodeWorkshopTavernSnapshotBytes(withScriptCoverage)))
      .toEqual(withScriptCoverage);
    expect(decodeWorkshopTavernSnapshotBytes(v5Bytes)).not.toEqual(withScriptCoverage);
    // The shipped v5 reader cannot see script coverage, so v6 data never reads as v5.
    expect(zodIssuesThrownBy(() => decodeWorkshopTavernSnapshotBytes(new TextEncoder().encode(
      JSON.stringify({ schemaVersion: 5, data: withoutScriptCoverage }),
    )))).toContainEqual(zodIssue(['data', 'coverage'], 'unrecognized_keys', { keys: ['characterScripts', 'scriptExecution'] }));
    expect(zodIssuesThrownBy(() => decodeWorkshopTavernSnapshotBytes(new TextEncoder().encode(
      JSON.stringify({ schemaVersion: 8, data: current }),
    )))).toContainEqual(zodIssue(['schemaVersion'], 'invalid_union', { discriminator: 'schemaVersion' }));
    // Whitespace preserves the decoded shape but fails canonical comparison.
    expect(() => decodeWorkshopTavernSnapshotBytes(new TextEncoder().encode(
      ` ${new TextDecoder().decode(v3Bytes)}`,
    ))).toThrow(TypeError);
  });

  it('names global and preset Regexes by locator, never by body, and reads frozen v6 bodies as locators', () => {
    // Production Scripts writes v6 with each captured external body, around
    // the positions its collection's unusable items occupy.
    const frozenSnapshotEnvelopeV6Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"characterScripts":false,"extensions":true,"globalRegexes":true,"managedWorldbooks":true,"presetRegexes":true,"primaryWorldbook":true,"regexExecution":true,"runtime":true,"scriptExecution":false},"diagnostics":[],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"},"scriptExecution":null},"externalRegexes":[{"regex":{"destination":{"display":true,"prompt":true},"enabled":true,"findRegex":"/foo/g","id":"global-a","maxDepth":null,"minDepth":null,"replaceString":"global-a body","runOnEdit":false,"scriptName":"Global A","source":{"aiOutput":false,"reasoning":false,"slashCommand":false,"userInput":true,"worldInfo":false},"substituteRegex":0,"trimStrings":[]},"scope":"global"},{"regex":{"destination":{"display":true,"prompt":true},"enabled":false,"findRegex":"/foo/g","id":"global-b","maxDepth":null,"minDepth":null,"replaceString":"global-b body","runOnEdit":false,"scriptName":"正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正正\\u0007名字","source":{"aiOutput":false,"reasoning":false,"slashCommand":false,"userInput":true,"worldInfo":false},"substituteRegex":0,"trimStrings":[]},"scope":"global"},{"regex":{"destination":{"display":true,"prompt":true},"enabled":true,"findRegex":"/foo/g","id":"preset-a","maxDepth":null,"minDepth":null,"replaceString":"preset-a body","runOnEdit":false,"scriptName":"Preset A","source":{"aiOutput":false,"reasoning":false,"slashCommand":false,"userInput":true,"worldInfo":false},"substituteRegex":0,"trimStrings":[]},"scope":"preset"}],"installation":null,"regexes":[],"scripts":[],"snapshotId":"snapshot_v6_0123456789","unusableItems":[{"enabled":true,"id":"broken-global","name":"Broken","position":2,"scope":"globalRegexes"},{"enabled":null,"id":null,"name":null,"position":1,"scope":"presetRegexes"}],"worldbookEntries":[]},"schemaVersion":6}`;
    const unusableItems = [
      { scope: 'globalRegexes', position: 2, id: 'broken-global', name: 'Broken', enabled: true },
      { scope: 'presetRegexes', position: 1, id: null, name: null, enabled: null },
    ];
    // Its reader keeps only locators, at the positions the unusable items leave free.
    const locators = [
      { scope: 'global', position: 1, id: 'global-a', name: 'Global A', enabled: true },
      { scope: 'global', position: 3, id: 'global-b', name: `${'正'.repeat(79)} `, enabled: false },
      { scope: 'preset', position: 2, id: 'preset-a', name: 'Preset A', enabled: true },
    ];
    const current = {
      snapshotId: 'snapshot_v6_0123456789', cardName: 'Character', installation: null,
      worldbookEntries: [], regexes: [], scripts: [], diagnostics: [],
      ...withoutComponentSelection(completeSnapshotEnvironment),
      coverage: { ...completeSnapshotEnvironment.coverage, globalRegexes: true, presetRegexes: true,
        characterScripts: false, scriptExecution: false },
      environment: { ...completeSnapshotEnvironment.environment, scriptExecution: null },
      unusableItems,
      externalRegexes: locators,
    };
    expect(decodeWorkshopTavernSnapshotBytes(new TextEncoder().encode(frozenSnapshotEnvelopeV6Bytes))).toEqual(current);

    // Locators need v7: no earlier reader represents them.
    const v7Bytes = encodeWorkshopTavernSnapshotBytes(current);
    const v7 = new TextDecoder().decode(v7Bytes);
    expect(JSON.parse(v7).schemaVersion).toBe(7);
    expect(v7).not.toContain('body');
    expect(decodeWorkshopTavernSnapshotBytes(v7Bytes)).toEqual(current);
    // Without external Regexes the same data is v6 exactly, so an earlier page still reads it.
    const withoutLocators = { ...current, externalRegexes: [] };
    expect(JSON.parse(new TextDecoder().decode(encodeWorkshopTavernSnapshotBytes(withoutLocators))).schemaVersion).toBe(6);

    // A locator names one position of its collection, apart from unusable items.
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytes({
      ...current, externalRegexes: [...locators, { ...locators[0]!, position: 2 }],
    }))).toContainEqual(zodIssue(['externalRegexes', 3], 'custom'));
  });

  it('reads frozen v6 bytes, keeping unusable items, notices and fields a reader does not know', () => {
    // Every collection's unusable items, a known notice, a later writer's
    // notice and a later locator fact (`reason`), as v6 writes them.
    const frozenSnapshotEnvelopeV6Bytes = `{"data":{"cardName":"Character","componentSelection":null,"coverage":{"characterRegexes":true,"characterScripts":false,"extensions":true,"globalRegexes":true,"managedWorldbooks":true,"presetRegexes":true,"primaryWorldbook":true,"regexExecution":true,"runtime":true,"scriptExecution":false},"diagnostics":[{"code":"ownership-ambiguous","ownership":{"candidates":[{"bindingCount":2,"bound":true,"characterMatches":null,"expectedNameMatches":null,"installationMatches":null,"ledgerCount":0,"nameTruncated":false,"reasons":["binding-count","ledger-count","invalid-binding"],"validBindingCount":0,"validLedgerCount":0,"worldbookName":"测试世界书"}],"omittedCandidateCount":0}},{"code":"primary-worldbook-missing"},{"code":"future-host-notice","detail":{"kept":true}}],"environment":{"extensions":[],"regexExecution":{"activePreset":null,"characterAllowed":false,"extensionEnabled":false},"runtime":{"sillyTavernVersion":"1.18.0","tavernHelperVersion":"4.8.19"},"scriptExecution":null},"externalRegexes":[],"installation":null,"regexes":[],"scripts":[],"snapshotId":"snapshot_v6_0123456789","unusableItems":[{"enabled":true,"id":356,"name":"Third-party entry","position":2,"scope":"primaryWorldbook"},{"enabled":false,"id":null,"name":null,"position":1,"scope":"characterRegexes"},{"enabled":true,"id":"third-party-regex","name":"Third-party Regex","position":3,"scope":"globalRegexes"},{"enabled":true,"id":"preset-regex","name":"预设正则","position":1,"reason":"placement","scope":"presetRegexes"}],"worldbookEntries":[{"entry":{"automationId":"automation-1","caseSensitive":false,"content":"body","effect":{"cooldown":null,"delay":null,"sticky":null},"enabled":true,"group":"欧阳灵","groupOverride":true,"groupWeight":250,"ignoreBudget":true,"matchCharacterDepthPrompt":true,"matchCharacterDescription":true,"matchCharacterPersonality":true,"matchCreatorNotes":true,"matchPersonaDescription":true,"matchScenario":true,"matchWholeWords":true,"name":"Managed entry","outletName":"剧情出口","position":{"depth":4,"order":100,"role":"system","type":"at_depth"},"probability":100,"recursion":{"delayUntil":null,"preventIncoming":false,"preventOutgoing":false},"strategy":{"keys":["alpha"],"keysSecondary":{"keys":[],"logic":"and_any"},"scanDepth":"same_as_global","type":"selective"},"triggers":["normal","continue"],"uid":1,"useGroupScoring":true},"managed":null,"source":"managed-additional","sourceId":"source_v2_0123456789"}]},"schemaVersion":6}`;
    const bytes = new TextEncoder().encode(frozenSnapshotEnvelopeV6Bytes);
    const snapshot = decodeWorkshopTavernSnapshotBytes(bytes);

    expect(snapshot.unusableItems.map(({ scope, position, id }) => [scope, position, id])).toEqual([
      ['primaryWorldbook', 2, 356],
      ['characterRegexes', 1, null],
      ['globalRegexes', 3, 'third-party-regex'],
      ['presetRegexes', 1, 'preset-regex'],
    ]);
    expect(snapshot.unusableItems[3]).toMatchObject({ reason: 'placement' });
    expect(snapshot.diagnostics.map(({ code }) => code))
      .toEqual(['ownership-ambiguous', 'primary-worldbook-missing', 'future-host-notice']);
    expect(snapshot.diagnostics[2]).toMatchObject({ detail: { kept: true } });
    // Nothing a reader does not know is dropped, so the canonical identity holds.
    expect(new TextDecoder().decode(encodeWorkshopTavernSnapshotBytes(snapshot)))
      .toBe(frozenSnapshotEnvelopeV6Bytes);

    const withScriptNotice = { ...snapshot, diagnostics: [...snapshot.diagnostics, {
      code: 'third-party-scripts-unreadable', position: 2, id: 'broken-script', name: 'Broken tool', enabled: true,
    }] };
    expect(decodeWorkshopTavernSnapshotBytes(encodeWorkshopTavernSnapshotBytes(withScriptNotice)))
      .toEqual(withScriptNotice);

    // An unusable item is one position of a collection the snapshot accounts for.
    const item = snapshot.unusableItems[2]!;
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytes({
      ...snapshot, coverage: { ...snapshot.coverage, globalRegexes: false },
    }))).toContainEqual(zodIssue(['unusableItems', 2], 'custom'));
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytes({
      ...snapshot, unusableItems: [...snapshot.unusableItems, item],
    }))).toContainEqual(zodIssue(['unusableItems', 4], 'custom'));
    // Each collection keeps its own identity type.
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytes({
      ...snapshot, unusableItems: [{ ...item, scope: 'primaryWorldbook' }],
    }))).toContainEqual(zodIssue(['unusableItems', 0, 'id'], 'invalid_type'));
    expect(zodIssuesThrownBy(() => encodeWorkshopTavernSnapshotBytes({
      ...snapshot, diagnostics: [{ code: 'Not a notice code' }],
    }))).toContainEqual(zodIssue(['diagnostics', 0, 'code'], 'invalid_format'));
  });

  it('writes host messages down to V9 while reading the V1-V13 envelopes', () => {
    const data = {
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'theme' as const,
      actionId: 'connect_0123456789',
      theme: 'light' as const,
    };
    // Down to v9 only: pages that read only v8 also reject the v6 snapshots
    // the host sends (see the snapshot test), so they reload either way.
    const current = workshopTavernHostMessageCodec.encode(data);

    // Wire contract: the host message envelope version.
    expect(WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION).toBe(13);
    // A message without a v10-v13 reason or section stays readable by shipped v9 pages.
    expect(current.schemaVersion).toBe(9);
    for (const schemaVersion of [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13]) {
      expect(workshopTavernHostMessageCodec.decode({
        schemaVersion,
        data,
      }).data).toEqual(data);
    }
    expect(workshopTavernHostMessageCodec.safeDecode({
      schemaVersion: 14,
      data,
    }).success).toBe(false);
  });

  it('uses host V13 for reset gaps and unreachable originals while complete resets stay at V12', () => {
    const base = { source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce, actionId: 'action_0123456789' };
    const reset = {
      ...base,
      type: 'reset-prepared' as const,
      inspectionId: 'inspection_0123456789',
      previewId: 'preview_0123456789',
      planHash: 'a'.repeat(64),
      summary: {
        worldbooks: 1, worldbookNames: ['Book'], coreWorldbookEntries: 0, coreRegexes: 0, coreScripts: 0,
        exclusiveRegexes: 0, exclusiveScripts: 0, coreRestoreAvailable: false,
      },
    };
    const incomplete = { ...reset, summary: { ...reset.summary, gaps: ['originals-unavailable' as const] } };
    const failure = {
      ...base,
      type: 'failure' as const,
      code: 'host-incompatible' as const,
      partial: false,
      diagnostic: { stage: 'target-materialization' as const, reason: 'replacement-original-unreachable' as const },
      evidence: {},
    };
    for (const data of [incomplete, failure]) {
      const encoded = workshopTavernHostMessageCodec.encode(data);
      expect(encoded.schemaVersion).toBe(13);
      expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual(data);
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 12, data }).success).toBe(false);
    }
    // A complete plan keeps the wire format shipped pages read.
    expect(workshopTavernHostMessageCodec.encode(reset).schemaVersion).toBe(12);
  });

  it('reads the shipped v1 failure diagnostic through the current host vocabulary', () => {
    // Frozen bytes of the shipped v1-v5 host writer: the failure member and
    // its diagnostic are shared with the current schema, so this pins the
    // shipped diagnostic shape through the current V2 re-validation.
    const shippedV1FailureMessage = `{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-host","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"failure","actionId":"action_0123456789","code":"write-failed","partial":true,"diagnostic":{"stage":"apply-write"}}}`;
    expect(decodeFrozenBytes(workshopTavernHostMessageCodec, shippedV1FailureMessage))
      .toMatchObject({
        schemaVersion: WORKSHOP_TAVERN_HOST_MESSAGE_SCHEMA_VERSION,
        data: {
          type: 'failure',
          code: 'write-failed',
          partial: true,
          diagnostic: { stage: 'apply-write' },
          // A shipped host could not send evidence: unavailable, not empty.
          evidence: null,
        },
      });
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

  it('fails closed on old or unknown versions and arbitrary RPC fields', () => {
    expect(workshopTavernFrameMessageCodec.safeDecode({
      schemaVersion: 11,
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

  it('admits declared and transferred artifact closures up to the aggregate budget', () => {
    const MiB = 1_024 * 1_024;
    const aggregate = WORKSHOP_TAVERN_PROTOCOL_LIMITS.artifactAggregateBytes;
    const largest = WORKSHOP_DYMOD_LIMITS.artifactBytes;
    // The installation holds eight maximal artifacts, as it did at 16 MiB / 128 MiB.
    expect(aggregate).toBe(8 * largest);
    const release = (index: number, byteLength: number) => ({
      packageId: `mod:publisher.example-${index}`,
      version: '1.0.0',
      artifact: {
        sha256: (index + 1).toString(16).padStart(64, '0'),
        byteLength,
        mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
      },
      releaseDocumentSha256: (index + 4_096).toString(16).padStart(64, '0'),
    });
    // Validation reads sizes only, so one buffer per distinct length is enough.
    const buffers = new Map<number, Uint8Array>();
    const bytesOf = (byteLength: number) => {
      const cached = buffers.get(byteLength);
      if (cached) return cached;
      const created = new Uint8Array(byteLength);
      buffers.set(byteLength, created);
      return created;
    };
    const admits = (sizes: readonly number[]) => {
      const releases = sizes.map((size, index) => release(index, size));
      const plan = workshopTavernApplyPlanSchemaV1.safeParse({
        ...emptySourceTargetPlan,
        evidence: releases,
        source: {
          ...emptySourceTargetPlan.source,
          packages: releases.map((selected, index) => ({
            release: planReleaseOf(selected),
            entries: [{ entryId: `entry-${index}`, kind: 'regex' as const, enabled: true }],
          })),
        },
      }).success;
      const transfers = workshopTavernArtifactTransfersSchemaV1.safeParse(
        releases.map((selected) => ({
          release: selected,
          releaseDocumentBytes: new Uint8Array([1]),
          artifactBytes: bytesOf(selected.artifact.byteLength),
        })),
      ).success;
      return { plan, transfers };
    };
    const closure = (count: number, size: number) => Array.from({ length: count }, () => size);

    // The shipped 128 MiB budget (eight 16 MiB artifacts) is still admitted.
    expect(admits(closure(8, 16 * MiB))).toEqual({ plan: true, transfers: true });
    // The former rejection point, nine 16 MiB artifacts, is inside the new budget.
    expect(admits(closure(9, 16 * MiB))).toEqual({ plan: true, transfers: true });
    // A closure of several maximal packages reaches the budget exactly.
    expect(admits(closure(8, largest))).toEqual({ plan: true, transfers: true });
    // One byte or one more package over the budget is rejected, declared and transferred.
    expect(admits([...closure(8, largest), 1])).toEqual({ plan: false, transfers: false });
    expect(admits(closure(9, largest))).toEqual({ plan: false, transfers: false });
    // A single artifact above the whole budget is not transferable.
    expect(admits([aggregate + 1])).toEqual({ plan: false, transfers: false });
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
      plan: workshopTavernApplyPlanSchemaV3.parse(emptyPlanV3),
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

  it('expresses package removal as a source package absent from target', () => {
    const removalPlan = {
      ...emptySourceTargetPlan,
      source: {
        ...emptySourceTargetPlan.source,
        packages: [{
          release: {
            packageId: 'mod:publisher.example',
            version: '1.0.0',
            artifactSha256: 'b'.repeat(64),
            releaseDocumentSha256: 'c'.repeat(64),
          },
          entries: [{ entryId: 'regex-entry', kind: 'regex', enabled: true }],
        }],
      },
    } as const;

    expect(workshopTavernApplyPlanSchemaV1.parse(removalPlan))
      .toEqual(removalPlan);
  });

  it('carries script entries only in plan V2 and reads its frame v2 as plan V3', () => {
    const release = {
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifactSha256: 'b'.repeat(64),
      releaseDocumentSha256: 'c'.repeat(64),
    };
    const scriptPlan = {
      ...emptySourceTargetPlan,
      evidence: [{
        packageId: release.packageId,
        version: release.version,
        artifact: {
          sha256: release.artifactSha256,
          byteLength: 10,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
        releaseDocumentSha256: release.releaseDocumentSha256,
      }],
      target: {
        ...emptySourceTargetPlan.target,
        packages: [{
          release,
          installationOwnership: 'manual',
          contentVersion: 2,
          entries: [
            { entryId: 'regex-entry', kind: 'regex', enabled: true, body: { mode: 'restore-signed' } },
            { entryId: 'script-entry', kind: 'script', enabled: false, body: { mode: 'restore-signed' } },
          ],
        }],
      },
    } as const;
    const plan = workshopTavernApplyPlanSchemaV2.parse(scriptPlan);
    expect(workshopTavernApplyPlanSchemaV1.safeParse(scriptPlan).success).toBe(false);
    // A package's kinds are those of its entry-content version.
    expect(workshopTavernApplyPlanSchemaV2.safeParse({
      ...scriptPlan,
      target: { ...scriptPlan.target, packages: [{ ...scriptPlan.target.packages[0], contentVersion: 1 }] },
    }).success).toBe(false);

    const message = {
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'prepare-apply' as const,
      actionId: 'action_0123456789',
      registrySnapshot: {
        descriptorBytes: new Uint8Array([1]),
        indexBytes: new Uint8Array([2]),
      },
      artifacts: [],
    };
    // A page released with plan V2 wrote this frame v2; it reads as the plan V3
    // that means the same, without the component selection.
    const scriptFrame = { schemaVersion: 2, data: { ...message, plan } };
    expect(workshopTavernFrameMessageCodec.decode(scriptFrame).data).toEqual({
      ...message,
      plan: {
        ...emptyPlanV3,
        evidence: plan.evidence,
        target: {
          ...emptyPlanV3.target,
          packages: plan.target.packages,
        },
      },
    });
    // A host released before script support reads only Envelope v1 and rejects this one.
    expect(workshopTavernFrameMessageDataSchemaV1.safeParse(scriptFrame.data).success).toBe(false);
  });

  it('writes the shipped frame v1 bytes for every other message and reads the shipped v1 plan', () => {
    // Golden messages from the shipped frame v1 writer at bd3063dbe, before
    // script support. Typed bytes are written as {"$bytes":[...]}.
    const shippedFrames = [
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"handshake","actionId":"connect_0123456789","capabilities":{"pageOwnedChrome":true}}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"capture-snapshot","actionId":"action_0123456789"}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"apply-prepared","actionId":"action_0123456789","previewId":"preview_0123456789"}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"terminal-ack","actionId":"action_0123456789"}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"cancel","actionId":"action_0123456789"}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"dismiss-modal","actionId":"connect_0123456789"}}',
      '{"schemaVersion":1,"data":{"source":"daoyuan-workshop-tavern-frame","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"prepare-apply","actionId":"action_0123456789","plan":{"kind":"source-target","snapshotId":"snapshot_0123456789","registry":{"trustDomain":"preview","generation":"1","indexSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"evidence":[{"packageId":"mod:publisher.example","version":"1.0.0","artifact":{"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","byteLength":10,"mediaType":"application/vnd.daoyuan.dymod+zip"},"releaseDocumentSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}],"source":{"componentSelection":null,"packages":[{"release":{"packageId":"mod:publisher.example","version":"1.0.0","artifactSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","releaseDocumentSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"entries":[{"entryId":"worldbook-entry","kind":"worldbook","enabled":true},{"entryId":"regex-entry","kind":"regex","enabled":false}]}],"cardRegexes":[],"primaryWorldbooks":[{"sourceId":"primary_0123456789","enabled":true}]},"target":{"componentSelection":{"coreVersion":"5.3.0","cardManifestHash":"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","selectedComponentIds":["daoyuan.a","daoyuan.b"]},"packages":[{"release":{"packageId":"mod:publisher.example","version":"1.0.0","artifactSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","releaseDocumentSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"installationOwnership":"manual","entries":[{"entryId":"worldbook-entry","kind":"worldbook","enabled":true,"body":{"mode":"preserve-current"}},{"entryId":"character-entry","kind":"character","enabled":true,"body":{"mode":"restore-signed"}},{"entryId":"regex-entry","kind":"regex","enabled":true,"body":{"mode":"restore-signed"}}]}],"cardRegexes":[],"primaryWorldbooks":[{"sourceId":"primary_0123456789","enabled":false}]}},"registrySnapshot":{"descriptorBytes":{"$bytes":[1,2]},"indexBytes":{"$bytes":[3]}},"artifacts":[{"release":{"packageId":"mod:publisher.example","version":"1.0.0","artifact":{"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","byteLength":10,"mediaType":"application/vnd.daoyuan.dymod+zip"},"releaseDocumentSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"releaseDocumentBytes":{"$bytes":[4]},"artifactBytes":{"$bytes":[5,6]}}]}}',
    ];
    const frameJson = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => (
      item instanceof Uint8Array ? { $bytes: [...item] } : item
    ));
    const base = { source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE, channelId, sessionNonce };
    const release = {
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifactSha256: 'b'.repeat(64),
      releaseDocumentSha256: 'c'.repeat(64),
    };
    const evidence = {
      packageId: release.packageId,
      version: release.version,
      artifact: { sha256: release.artifactSha256, byteLength: 10, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      releaseDocumentSha256: release.releaseDocumentSha256,
    };
    const messages = [
      { ...base, type: 'handshake', actionId: 'connect_0123456789', capabilities: { pageOwnedChrome: true } },
      { ...base, type: 'capture-snapshot', actionId: 'action_0123456789' },
      { ...base, type: 'apply-prepared', actionId: 'action_0123456789', previewId: 'preview_0123456789' },
      { ...base, type: 'terminal-ack', actionId: 'action_0123456789' },
      { ...base, type: 'cancel', actionId: 'action_0123456789' },
      { ...base, type: 'dismiss-modal', actionId: 'connect_0123456789' },
    ].map((message) => workshopTavernFrameMessageDataSchemaV3.parse(message));
    const otherFrames = shippedFrames.slice(0, messages.length);

    expect(messages.map((message) => frameJson(workshopTavernFrameMessageCodec.encode(message))))
      .toEqual(otherFrames);
    expect(messages.map((message) => frameJson(workshopTavernFrameMessageCodec.encodeAt(1, message))))
      .toEqual(otherFrames);
    for (const message of messages) {
      expect(workshopTavernFrameMessageCodec.decode(workshopTavernFrameMessageCodec.encode(message)).data)
        .toEqual(message);
    }

    // The shipped plan reads as the plan V3 that means the same: packages of
    // entry-content 1 that patch nothing, and no component selection.
    const shippedPlanFrame = JSON.parse(shippedFrames.at(-1)!, (_key, item: unknown) => (
      typeof item === 'object' && item !== null && '$bytes' in item
        ? new Uint8Array((item as { $bytes: number[] }).$bytes)
        : item
    )) as unknown;
    const prepareApply = {
      ...base,
      type: 'prepare-apply',
      actionId: 'action_0123456789',
      plan: {
        ...emptyPlanV3,
        evidence: [evidence],
        source: {
          ...emptyPlanV3.source,
          packages: [{
            release,
            contentVersion: 1,
            entries: [
              { entryId: 'worldbook-entry', kind: 'worldbook', enabled: true },
              { entryId: 'regex-entry', kind: 'regex', enabled: false },
            ],
          }],
          primaryWorldbooks: [{ sourceId: 'primary_0123456789', enabled: true }],
        },
        target: {
          ...emptyPlanV3.target,
          packages: [{
            release,
            installationOwnership: 'manual',
            contentVersion: 1,
            entries: [
              { entryId: 'worldbook-entry', kind: 'worldbook', enabled: true, body: { mode: 'preserve-current' } },
              { entryId: 'character-entry', kind: 'character', enabled: true, body: { mode: 'restore-signed' } },
              { entryId: 'regex-entry', kind: 'regex', enabled: true, body: { mode: 'restore-signed' } },
            ],
          }],
          primaryWorldbooks: [{ sourceId: 'primary_0123456789', enabled: false }],
        },
      },
      registrySnapshot: { descriptorBytes: new Uint8Array([1, 2]), indexBytes: new Uint8Array([3]) },
      artifacts: [{ release: evidence, releaseDocumentBytes: new Uint8Array([4]), artifactBytes: new Uint8Array([5, 6]) }],
    };
    const decoded = workshopTavernFrameMessageCodec.decode(shippedPlanFrame).data;
    expect(decoded).toEqual(prepareApply);
    // A plan V3 has no earlier form: it is always written as frame v3.
    expect(workshopTavernFrameMessageCodec.encode(decoded).schemaVersion).toBe(3);
    expect(() => workshopTavernFrameMessageCodec.encodeAt(1, decoded)).toThrow(TypeError);
    expect(() => workshopTavernFrameMessageCodec.encodeAt(2, decoded)).toThrow(TypeError);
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
      schemaVersion: 4,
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
    for (const schemaVersion of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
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
      evidence: {},
    });

    // Written down-level, read back as the current version.
    expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual(encoded.data);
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
      schemaVersion: 5,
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

  it('keeps shipped diagnostics unchanged and carries granular diagnostics only in host V6', () => {
    const data = {
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce,
      type: 'failure' as const, actionId: 'action_0123456789',
      code: 'host-incompatible' as const, partial: false,
      diagnostic: { stage: 'ownership-scan' as const, field: 'worldbook-bindings' as const },
    };
    for (const schemaVersion of [1, 2, 3, 4, 5]) {
      expect(workshopTavernHostMessageCodec.decode({ schemaVersion, data }).data).toEqual({ ...data, evidence: null });
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion,
        data: { ...data, diagnostic: { ...data.diagnostic, reason: 'worldbook-binding-missing' } },
      }).success).toBe(false);
    }
    for (const diagnostic of [
      { ...data.diagnostic, reason: 'worldbook-binding-missing' as const },
      { ...data.diagnostic, reason: 'host-http-error' as const, providerStatus: 503 },
      { stage: 'snapshot-encoding' as const, field: 'snapshot' as const, reason: 'size-limit-exceeded' as const },
    ]) {
      expect(workshopTavernHostMessageCodec.decode({ schemaVersion: 6, data: { ...data, diagnostic } }).data)
        .toEqual({ ...data, diagnostic, evidence: null });
      expect(workshopTavernHostMessageCodec.decode({ schemaVersion: 7, data: { ...data, diagnostic } }).data)
        .toEqual({ ...data, diagnostic, evidence: null });
      const encoded = workshopTavernHostMessageCodec.encode({ ...data, diagnostic, evidence: {} });
      expect(encoded.schemaVersion).toBe(9);
      expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual({ ...data, diagnostic, evidence: {} });
    }
    for (const diagnostic of [
      { ...data.diagnostic, reason: 'private arbitrary error' },
      { ...data.diagnostic, providerStatus: 999 },
      { ...data.diagnostic, message: 'private worldbook content' },
    ]) {
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 6, data: { ...data, diagnostic } }).success).toBe(false);
    }
  });

  it('carries concrete materialization and readback rejections only in host V7', () => {
    const data = {
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce,
      type: 'failure' as const, actionId: 'action_0123456789',
      code: 'verification-failed' as const, partial: false,
    };
    for (const diagnostic of [
      {
        stage: 'target-materialization' as const,
        field: 'regexes' as const,
        reason: 'preserved-regex-unavailable' as const,
        packageId: 'dlc:publisher.package',
        entryId: 'entry_018f0000-0000-7000-8000-000000000001',
      },
      {
        stage: 'apply-final-verification' as const,
        field: 'primary-worldbooks' as const,
        reason: 'readback-mismatch' as const,
      },
      { stage: 'apply-final-verification' as const, field: 'snapshot' as const, reason: 'session-closed' as const },
    ]) {
      expect(workshopTavernHostMessageCodec.decode({ schemaVersion: 7, data: { ...data, diagnostic } }).data)
        .toEqual({ ...data, diagnostic, evidence: null });
      const encoded = workshopTavernHostMessageCodec.encode({ ...data, diagnostic, evidence: {} });
      expect(encoded.schemaVersion).toBe(9);
      expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual({ ...data, diagnostic, evidence: {} });
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 6, data: { ...data, diagnostic } }).success)
        .toBe(false);
    }
    expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 7, data: { ...data, diagnostic: {
      stage: 'target-materialization', field: 'regexes', reason: 'preserved-regex-unavailable', entryId: '',
    } } }).success).toBe(false);
  });

  describe('host V8 failure evidence', () => {
    const failure = {
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE, channelId, sessionNonce,
      type: 'failure' as const, actionId: 'action_0123456789',
      code: 'partial-apply' as const, partial: true,
      diagnostic: { stage: 'apply-write' as const, field: 'worldbook' as const },
    };
    const evidence = {
      ledger: {
        status: 'read' as const,
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 2,
        packageCount: 1,
        entryCount: 3,
      },
      persistence: {
        status: 'recorded' as const,
        completion: 'partial-confirmed' as const,
        confirmedWriteCount: 1,
        writes: [
          { target: 'character-regexes' as const, outcome: 'confirmed' as const, elapsedMs: 4 },
          { target: 'managed-worldbook' as const, outcome: 'conflict-not-applied' as const, elapsedMs: 2 },
        ],
        omittedWriteCount: 0,
      },
      verification: { status: 'not-reached' as const },
      hostRead: {
        status: 'settled-with-error' as const,
        operation: 'getWorldbook',
        elapsedMs: 40,
        deadlineMs: 30_000,
        requests: [{ endpoint: 'worldbook' as const, phase: 'failed' as const, elapsedMs: 40, responseMs: 12 }],
        omittedRequestCount: 0,
      },
    };

    it('reads literal shipped v7 failure bytes as evidence unavailable', () => {
      const shippedV7 = `{"schemaVersion":7,"data":{"source":"daoyuan-workshop-tavern-host","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"failure","actionId":"action_0123456789","code":"partial-apply","partial":true,"diagnostic":{"stage":"apply-write","field":"worldbook"}}}`;
      expect(decodeFrozenBytes(workshopTavernHostMessageCodec, shippedV7).data)
        .toEqual({ ...failure, evidence: null });
    });

    it('reads literal shipped v8 failure bytes with their evidence', () => {
      const shippedV8 = `{"schemaVersion":8,"data":{"source":"daoyuan-workshop-tavern-host","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"failure","actionId":"action_0123456789","code":"partial-apply","partial":true,"diagnostic":{"stage":"apply-write","field":"worldbook"},"evidence":{"ledger":{"status":"read","installationId":"123e4567-e89b-42d3-a456-426614174000","revision":2,"packageCount":1,"entryCount":3},"persistence":{"status":"recorded","completion":"partial-confirmed","confirmedWriteCount":1,"writes":[{"target":"character-regexes","outcome":"confirmed","elapsedMs":4},{"target":"managed-worldbook","outcome":"conflict-not-applied","elapsedMs":2}],"omittedWriteCount":0},"verification":{"status":"not-reached"},"hostRead":{"status":"settled-with-error","operation":"getWorldbook","elapsedMs":40,"deadlineMs":30000,"requests":[{"endpoint":"worldbook","phase":"failed","elapsedMs":40,"responseMs":12}],"omittedRequestCount":0}}}}`;
      expect(decodeFrozenBytes(workshopTavernHostMessageCodec, shippedV8).data)
        .toEqual({ ...failure, evidence });
    });

    it('names character script writes, readbacks and rejections only in host V9', () => {
      const scriptFailure = {
        ...failure,
        diagnostic: {
          stage: 'apply-write' as const,
          field: 'character-scripts' as const,
          reason: 'character-scripts-unsynchronized' as const,
        },
        evidence: {
          persistence: {
            ...evidence.persistence,
            writes: [{ target: 'character-scripts' as const, outcome: 'unknown' as const, elapsedMs: 4 }],
          },
          verification: { status: 'mismatch' as const, slot: 'workshop-scripts' as const },
        },
      };
      const encoded = workshopTavernHostMessageCodec.encode(scriptFailure);
      expect(encoded.schemaVersion).toBe(9);
      expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data)
        .toEqual(scriptFailure);
      // A shipped v8 reader would misread these facts, so they never decode as v8.
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: scriptFailure }).success)
        .toBe(false);
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: {
        ...scriptFailure, diagnostic: failure.diagnostic,
      } }).success).toBe(false);
    });

    describe('a write an owner refused before submission', () => {
      const refusal = {
        ...failure,
        code: 'stale' as const,
        partial: false,
        diagnostic: { stage: 'apply-write' as const, field: 'worldbook' as const, reason: 'conflict-cache-diverged' as const },
        evidence: {
          persistence: {
            status: 'recorded' as const,
            completion: 'not-submitted' as const,
            confirmedWriteCount: 0,
            writes: [{ target: 'managed-worldbook' as const, outcome: 'conflict-not-applied' as const, elapsedMs: 2 }],
            omittedWriteCount: 0,
          },
        },
      };

      it('names the refusing comparison only in host V10', () => {
        const encoded = workshopTavernHostMessageCodec.encode(refusal);
        expect(encoded.schemaVersion).toBe(10);
        expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data).toEqual(refusal);
        // A shipped v9 reader would reject the reason, so it never travels as v9.
        expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 9, data: refusal }).success).toBe(false);
      });

      it('reads literal shipped v9 refusal bytes that name no comparison', () => {
        const shippedV9 = `{"schemaVersion":9,"data":{"source":"daoyuan-workshop-tavern-host","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"failure","actionId":"action_0123456789","code":"stale","partial":false,"diagnostic":{"stage":"apply-write","field":"worldbook","reason":"unexpected-error"},"evidence":{"persistence":{"status":"recorded","confirmedWriteCount":0,"completion":"not-submitted","writes":[{"target":"managed-worldbook","outcome":"conflict-not-applied","elapsedMs":2}],"omittedWriteCount":0}}}}`;
        expect(decodeFrozenBytes(workshopTavernHostMessageCodec, shippedV9).data).toEqual({
          ...refusal,
          diagnostic: { ...refusal.diagnostic, reason: 'unexpected-error' },
        });
      });
    });

    it('names a script namesake only in host V11', () => {
      const namesake = {
        ...failure,
        code: 'verification-failed' as const,
        partial: false,
        diagnostic: {
          stage: 'target-materialization' as const,
          field: 'character-scripts' as const,
          reason: 'character-scripts-namesake' as const,
        },
        evidence: {},
      };
      const encoded = workshopTavernHostMessageCodec.encode(namesake);
      expect(encoded.schemaVersion).toBe(11);
      expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data).toEqual(namesake);
      // Shipped v9 and v10 readers would reject the reason, so it never travels as either.
      for (const schemaVersion of [9, 10]) {
        expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion, data: namesake }).success).toBe(false);
      }
    });

    it('carries bounded cache-conflict differences only in host V11', () => {
      const conflictWithEvidence = {
        ...failure,
        code: 'stale' as const,
        partial: false,
        diagnostic: {
          stage: 'apply-preflight' as const,
          field: 'worldbook' as const,
          reason: 'conflict-cache-diverged' as const,
        },
        evidence: {
          persistence: {
            status: 'recorded' as const,
            completion: 'not-submitted' as const,
            confirmedWriteCount: 0,
            writes: [],
            omittedWriteCount: 0,
          },
          cacheConflict: {
            status: 'recorded' as const,
            entryCounts: { cached: 101, expected: 102 },
            baseline: 'superseded' as const,
            differences: [
              { scope: 'book' as const, change: 'shape-mismatch' as const },
              { scope: 'book' as const, change: 'changed' as const, field: 'extensions' },
              { scope: 'entry' as const, change: 'cached-only' as const, uid: 101 },
              { scope: 'entry' as const, change: 'expected-only' as const, uid: 102 },
              { scope: 'entry' as const, change: 'changed' as const, uid: 5, field: 'content' },
              { scope: 'entry' as const, change: 'cached-only' as const, uid: 5, field: null },
            ],
            truncated: false,
          },
        },
      };
      const encoded = workshopTavernHostMessageCodec.encode(conflictWithEvidence);
      expect(encoded.schemaVersion).toBe(11);
      expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data)
        .toEqual(conflictWithEvidence);
      // Shipped v9 and v10 evidence schemas are strict and reject cacheConflict.
      for (const schemaVersion of [9, 10]) {
        expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion, data: { ...failure, evidence: conflictWithEvidence.evidence } }).success).toBe(false);
      }
      // Rejects unbounded lists, private values and non-identifier field names.
      const tooMany = Array.from(
        { length: WORKSHOP_TAVERN_CACHE_CONFLICT_DIFFERENCE_LIMIT + 1 },
        (_, uid) => ({ scope: 'entry' as const, change: 'cached-only' as const, uid }),
      );
      for (const invalid of [
        { status: 'recorded', differences: [], truncated: false },
        { status: 'recorded', differences: tooMany, truncated: true },
        { ...conflictWithEvidence.evidence.cacheConflict, entryCounts: { cached: 101 } },
        { ...conflictWithEvidence.evidence.cacheConflict, entryCounts: { expected: 102 } },
        { ...conflictWithEvidence.evidence.cacheConflict, differences: [{ scope: 'entry', change: 'changed', uid: 1 }] },
        { ...conflictWithEvidence.evidence.cacheConflict, differences: [{ scope: 'book', change: 'shape-mismatch', field: null }] },
        { status: 'recorded', differences: [{ scope: 'entry', change: 'changed', uid: 1, field: 'bad key!' }], truncated: false },
        { status: 'recorded', differences: [{ scope: 'entry', change: 'changed', uid: -1, field: 'content' }], truncated: false },
        { status: 'recorded', differences: [{ scope: 'entry', change: 'changed', uid: 1, field: 'content', value: 'secret' }], truncated: false },
      ]) {
        expect(workshopTavernHostMessageCodec.safeDecode({
          schemaVersion: 11,
          data: { ...conflictWithEvidence, evidence: { cacheConflict: invalid } },
        }).success).toBe(false);
      }
    });

    it('admits bounded identifier field names in cache-conflict reports', () => {
      for (const name of ['_field-1', 'a'.repeat(64)]) {
        expect(workshopTavernCacheConflictFieldNameSchemaV1.safeParse(name).success).toBe(true);
      }
      for (const name of ['1field', 'nested.value', 'a'.repeat(65)]) {
        expect(workshopTavernCacheConflictFieldNameSchemaV1.safeParse(name).success).toBe(false);
      }
    });

    it('round-trips v9 evidence and refuses content or unknown facts', () => {
      const encoded = workshopTavernHostMessageCodec.encode({ ...failure, evidence });
      expect(encoded.schemaVersion).toBe(9);
      expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data)
        .toEqual({ ...failure, evidence });
      expect(workshopTavernHostMessageCodec.decode(
        workshopTavernHostMessageCodec.encode({ ...failure, evidence: {} }),
      ).data.type).toBe('failure');
      for (const invalid of [
        { ...evidence, persistence: { ...evidence.persistence, completion: 'mostly' } },
        { ...evidence, hostRead: { ...evidence.hostRead, operation: 'read Private Book' } },
        { ...evidence, ledger: { ...evidence.ledger, worldbookName: 'Private Book' } },
        { ...evidence, content: 'private' },
      ]) {
        expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 9, data: { ...failure, evidence: invalid } }).success)
          .toBe(false);
      }
      // v8 and v9 require the key: their writers state evidence or that they have none.
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 8, data: failure }).success).toBe(false);
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 9, data: failure }).success).toBe(false);
    });

    describe('a refusal whose owner named its guard', () => {
      // The #1287 binding refusal: the binding write was refused after two
      // earlier writes, the last of which Tavern never confirmed.
      const bindingRefusal = {
        ...failure,
        diagnostic: {
          stage: 'apply-write' as const,
          field: 'worldbook-bindings' as const,
          reason: 'conflict-target-changed' as const,
        },
        evidence: {
          persistence: {
            status: 'recorded' as const,
            completion: 'partial-unknown' as const,
            confirmedWriteCount: 1,
            writes: [
              { target: 'character-regexes' as const, outcome: 'confirmed' as const, elapsedMs: 6935 },
              { target: 'managed-worldbook' as const, outcome: 'unknown' as const, elapsedMs: 11826 },
              { target: 'character-binding' as const, outcome: 'conflict-not-applied' as const, elapsedMs: 7114 },
            ],
            omittedWriteCount: 0,
          },
          verification: { status: 'not-reached' as const },
          hostRead: {
            status: 'settled-with-error' as const,
            operation: 'checkSettingsWrites',
            elapsedMs: 1,
            deadlineMs: 30_000,
            requests: null,
            omittedRequestCount: 0,
          },
        },
      };
      const conflict = {
        status: 'recorded' as const,
        origin: 'settings-save-indeterminate' as const,
        checkpoint: 'settings-admission' as const,
      };

      it('names the guard and checkpoint only in host V13', () => {
        const attributed = { ...bindingRefusal, evidence: { ...bindingRefusal.evidence, conflict } };
        const encoded = workshopTavernHostMessageCodec.encode(attributed);
        expect(encoded.schemaVersion).toBe(13);
        expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data).toEqual(attributed);
        // Shipped v10-v12 evidence schemas are strict and would reject the section.
        for (const schemaVersion of [10, 11, 12]) {
          expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion, data: attributed }).success).toBe(false);
        }
        // An unattributed refusal still reaches the pages that read it today.
        expect(workshopTavernHostMessageCodec.encode(bindingRefusal).schemaVersion).toBe(10);
      });

      it('reads literal shipped refusal bytes that name no guard', () => {
        const shippedV10 = `{"schemaVersion":10,"data":{"source":"daoyuan-workshop-tavern-host","channelId":"channel_0123456789","sessionNonce":"session_0123456789","type":"failure","actionId":"action_0123456789","code":"partial-apply","partial":true,"diagnostic":{"stage":"apply-write","field":"worldbook-bindings","reason":"conflict-target-changed"},"evidence":{"persistence":{"status":"recorded","confirmedWriteCount":1,"completion":"partial-unknown","writes":[{"target":"character-regexes","outcome":"confirmed","elapsedMs":6935},{"target":"managed-worldbook","outcome":"unknown","elapsedMs":11826},{"target":"character-binding","outcome":"conflict-not-applied","elapsedMs":7114}],"omittedWriteCount":0},"verification":{"status":"not-reached"},"hostRead":{"status":"settled-with-error","operation":"checkSettingsWrites","elapsedMs":1,"deadlineMs":30000,"requests":null,"omittedRequestCount":0}}}}`;
        const decoded = decodeFrozenBytes(workshopTavernHostMessageCodec, shippedV10).data;
        expect(decoded).toEqual(bindingRefusal);
        // No origin is invented for an older host: readers report it unavailable.
        expect(decoded).not.toHaveProperty('evidence.conflict');
        expect(workshopTavernHostMessageCodec.decode({ schemaVersion: 12, data: bindingRefusal }).data)
          .not.toHaveProperty('evidence.conflict');
      });

      it('refuses Tavern content in place of an origin or checkpoint', () => {
        for (const invalid of [
          { ...conflict, origin: 'Private Character' },
          { ...conflict, checkpoint: 'Private Worldbook' },
          { ...conflict, characterName: 'Private Character' },
          { status: 'recorded', origin: conflict.origin },
        ]) {
          expect(workshopTavernHostMessageCodec.safeDecode({
            schemaVersion: 13,
            data: { ...bindingRefusal, evidence: { conflict: invalid } },
          }).success).toBe(false);
        }
        const bounded = boundWorkshopTavernFailureEvidenceV4({
          ...bindingRefusal.evidence,
          conflict: { ...conflict, origin: 'Private Character' },
        });
        expect(bounded).toEqual({
          ...bindingRefusal.evidence,
          conflict: { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
        });
        expect(JSON.stringify(workshopTavernHostMessageCodec.encode({ ...bindingRefusal, evidence: bounded })))
          .not.toContain('Private');
      });
    });

    describe('a final readback that did not confirm the target', () => {
      // #1402: every write was confirmed, then ownership of the saved Worldbooks was ambiguous.
      const blockedReadback = {
        ...failure,
        diagnostic: {
          stage: 'apply-final-verification' as const,
          field: 'snapshot-blocked' as const,
          reason: 'readback-mismatch' as const,
        },
        evidence: { verification: { status: 'mismatch' as const, slot: 'blocked' as const } },
      };
      const readback = {
        status: 'recorded' as const,
        blocked: { reasons: ['ownership-ambiguous'], omittedReasonCount: 0 },
        firstRead: {
          stage: 'apply-final-verification' as const,
          field: 'snapshot' as const,
          reason: 'host-operation-timeout' as const,
        },
      };

      it('names the blocking notices and the first read only in host V13', () => {
        const explained = { ...blockedReadback, evidence: { ...blockedReadback.evidence, readback } };
        const encoded = workshopTavernHostMessageCodec.encode(explained);
        expect(encoded.schemaVersion).toBe(13);
        expect(workshopTavernHostMessageCodec.decode(JSON.parse(JSON.stringify(encoded))).data).toEqual(explained);
        expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 12, data: explained }).success).toBe(false);
        // Without them the failure keeps the wire format shipped pages read.
        expect(workshopTavernHostMessageCodec.encode(blockedReadback).schemaVersion).toBe(9);
      });

      it('omits free text in place of a notice code without withholding the failure', () => {
        const bounded = boundWorkshopTavernFailureEvidenceV4({
          ...blockedReadback.evidence,
          readback: { ...readback, blocked: { reasons: ['Private Worldbook'], omittedReasonCount: 0 } },
        });
        expect(bounded).toEqual({
          ...blockedReadback.evidence,
          readback: { status: 'omitted', reason: 'schema-invalid', issueCount: expect.any(Number) },
        });
      });
    });

    it.each([
      ['not-submitted', 'not_submitted', 'unknown'],
      ['confirmed', 'committed', 'committed'],
      ['partial-confirmed', 'partial', 'unknown'],
      ['partial-unknown', 'unknown', 'unknown'],
      ['unknown', 'unknown', 'unknown'],
    ] as const)('reads a %s completion as %s, or %s when refused after submission', (completion, outcome, afterSubmission) => {
      expect(workshopTavernWriteOutcome(completion)).toBe(outcome);
      const conflict = { status: 'recorded', origin: 'settings-save-indeterminate' } as const;
      expect(workshopTavernWriteOutcome(completion, { conflict: { ...conflict, checkpoint: 'settings-admission' } })).toBe(outcome);
      expect(workshopTavernWriteOutcome(completion, { conflict: { ...conflict, checkpoint: 'settings-receipt' } })).toBe(afterSubmission);
    });

    it('never calls confirmed writes committed when the readback is not the target', () => {
      expect(workshopTavernWriteOutcome('confirmed', { targetMissed: true })).toBe('partial');
      expect(workshopTavernWriteOutcome('partial-unknown', { targetMissed: true })).toBe('unknown');
    });

    it.each([
      { hostRequest: {
        status: 'recorded', method: 'POST', pathname: '/api/settings/get', elapsedMs: 2,
        response: { status: 200, bodyKind: 'null', reader: 'text', ownText: true, failure: 'markup', first: 'angle' },
      } },
      { changes: { status: 'recorded', kind: 'maintenance', bind: 1, unbind: 0, detach: 1, delete: 0 } },
      { hostCheck: { status: 'recorded', operation: 'refreshCharacterEditor', checkpoint: 'card-json' } },
      { verification: { status: 'mismatch', slot: 'replacement-targets' } },
      { verification: { status: 'mismatch', slot: 'card-scripts' } },
      { readback: { status: 'recorded', firstDifference: { path: '$.entries[3].content', observed: 'string', target: 'string' } } },
      { persistence: {
        status: 'recorded', confirmedWriteCount: 0, completion: 'unknown', omittedWriteCount: 0,
        writes: [{ target: 'global-reset', outcome: 'unknown', elapsedMs: 23 }],
      } },
      { hostRead: {
        ...evidence.hostRead,
        requests: [{ endpoint: 'character', phase: 'downloading-body', elapsedMs: 23, receivedBytes: 15 }],
      } },
    ] as const)('keeps new failure evidence in host V13 without widening V12 (%#)', (section) => {
      const data = { ...failure, evidence: boundWorkshopTavernFailureEvidenceV4(section) };
      expect(data.evidence).toEqual(section);
      const encoded = workshopTavernHostMessageCodec.encode(data);
      expect(encoded.schemaVersion).toBe(13);
      expect(workshopTavernHostMessageCodec.decode(encoded).data).toEqual(data);
      expect(workshopTavernHostMessageCodec.safeDecode({ schemaVersion: 12, data }).success).toBe(false);
    });

    it('drops extras on a failed check and invalid paths without losing the write outcome', () => {
      const bounded = boundWorkshopTavernFailureEvidenceV4({
        persistence: evidence.persistence,
        hostRequest: {
          status: 'recorded', method: 'POST', pathname: '/api/settings/get', elapsedMs: 3,
          response: { status: 200, bodyKind: 'null', reader: 'text', failure: 'markup', text: 'private' },
        },
        hostCheck: {
          status: 'recorded', checkpoint: 'script-comparison',
          comparison: { loaded: 'missing', storedItemCount: 1, name: 'private script' },
        },
        readback: {
          status: 'recorded', firstDifference: { path: '$.private new line', observed: 'string', target: 'string' },
        },
      });
      expect(bounded).toEqual({
        persistence: evidence.persistence,
        hostRequest: { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
        hostCheck: { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
        readback: { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
      });
    });

    it('marks a section outside its schema as omitted and keeps the others', () => {
      const bounded = boundWorkshopTavernFailureEvidenceV4({
        ledger: evidence.ledger,
        persistence: { ...evidence.persistence, writes: [{ target: 'private', outcome: 'confirmed', elapsedMs: -1 }] },
        hostRead: { ...evidence.hostRead, operation: 'not an operation' },
        cacheConflict: { status: 'recorded', differences: [], truncated: false },
      });
      expect(bounded).toEqual({
        ledger: evidence.ledger,
        persistence: { status: 'omitted', reason: 'schema-invalid', issueCount: expect.any(Number) },
        hostRead: { status: 'omitted', reason: 'schema-invalid', issueCount: 1 },
        cacheConflict: { status: 'omitted', reason: 'schema-invalid', issueCount: expect.any(Number) },
      });
      const encoded = workshopTavernHostMessageCodec.encode({ ...failure, evidence: bounded });
      expect(encoded.schemaVersion).toBe(11);
      expect(workshopTavernHostMessageCodec.decode(encoded).data).toMatchObject({ evidence: bounded });
    });
  });

  it.each([
    ['selective', ['blue']],
    ['vectorized', ['blue']],
    ['constant', []],
  ] as const)('retains the secondary keywords used by a %s entry', (strategy, expected) => {
    expect(observableWorkshopTavernWorldbookSecondaryKeys(strategy, ['blue'])).toEqual(expected);
  });

  it('defines built-in identity from Tavern-observable behavior only', () => {
    const worldbook = {
      ...baseWorldbookEntry,
      name: 'Source locator',
      content: 'observable body',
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

    const currentDefaults = {
      outletName: '',
      matchWholeWords: null,
      caseSensitive: null,
      automationId: '',
      matchPersonaDescription: false,
      matchCharacterDescription: false,
      matchCharacterPersonality: false,
      matchCharacterDepthPrompt: false,
      matchScenario: false,
      matchCreatorNotes: false,
      triggers: [] as Array<'normal'>,
      ignoreBudget: false,
    };
    const currentBaseline = projectWorkshopTavernWorldbookObservableV2({
      ...worldbook,
      ...currentDefaults,
      group: '',
      groupOverride: false,
      groupWeight: 100,
      useGroupScoring: 'same_as_global',
    });
    const currentGrouped = projectWorkshopTavernWorldbookObservableV2({
      ...worldbook,
      ...currentDefaults,
      group: '欧阳灵',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      matchScenario: true,
    });
    expect(currentGrouped).not.toEqual(currentBaseline);
    expect(projectWorkshopTavernObservableV2ToV1(currentGrouped)).toEqual(
      projectWorkshopTavernObservableV2ToV1(currentBaseline),
    );

    const regex = {
      ...baseRegexContent,
      id: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
      scriptName: 'Source locator',
      enabled: true,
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
      ...baseRegexContent,
      id: 'legacy-imported-id',
      scriptName: 'Imported Regex',
      enabled: true,
      destination: { display: true, prompt: false },
      substituteRegex: 2,
      minDepth: 1.5,
      maxDepth: null,
    };
    const observedWorldbook = {
      ...baseWorldbookEntry,
      name: 'Imported Worldbook entry',
      strategy: {
        ...baseWorldbookEntry.strategy,
        keys: [],
        scanDepth: 2.5,
      },
      position: {
        ...baseWorldbookEntry.position,
        depth: -3.5,
        order: 10.5,
      },
      probability: 125.5,
      recursion: {
        ...baseWorldbookEntry.recursion,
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
      ...baseRegexContent,
      replaceString,
    });
    const sourceCardRegexes = Array.from({ length: 8 }, (_, index) => ({
      sourceId: `source_${String(index).padStart(8, '0')}`,
      entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
        .members[index].sourceEntryId,
      componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
      sourceIdentity: {
        id: `123e4567-e89b-42d3-a456-42661417400${index}`,
        scriptName: `Random pool ${index}`,
      },
      enabled: index % 2 === 0,
      content: content(`legacy-${index}`),
    }));
    const targetCardRegexes = sourceCardRegexes.map((source, index) => ({
      ...source,
      entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
        .members[index].generatedEntryId,
      componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
      content: content(`workshop-${index}`),
    }));
    const plan = {
      ...emptySourceTargetPlan,
      source: {
        ...emptySourceTargetPlan.source,
        cardRegexes: sourceCardRegexes,
      },
      target: {
        ...emptySourceTargetPlan.target,
        cardRegexes: targetCardRegexes,
      },
    };

    expect(workshopTavernApplyPlanSchemaV1.safeParse(plan).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      worldbookEntries: [],
      regexes: [],
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      target: {
        ...plan.target,
        cardRegexes: targetCardRegexes.map((state, index) => (
          index === 1
            ? { ...state, sourceIdentity: sourceCardRegexes[0].sourceIdentity }
            : state
        )),
      },
    }).success).toBe(false);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      target: {
        ...plan.target,
        cardRegexes: targetCardRegexes.slice(0, 7),
      },
    }).success).toBe(false);

    const ordinarySource = {
      ...sourceCardRegexes[0],
      entryId: 'daoyuan.regex.ordinary',
      componentId: null,
      enabled: true,
    };
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      source: { ...plan.source, cardRegexes: [ordinarySource] },
      target: {
        ...plan.target,
        cardRegexes: [{ ...ordinarySource, enabled: false }],
      },
    }).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      source: { ...plan.source, cardRegexes: [ordinarySource] },
      target: {
        ...plan.target,
        cardRegexes: [{
          ...ordinarySource,
          enabled: false,
          content: content('forged'),
        }],
      },
    }).success).toBe(false);
  });

  it('admits a reviewed in-place character-pool upgrade only in plan V2, which has no V3 form', () => {
    const [coreVersion, otherCoreVersion] = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions;
    const slotIndex = 2;
    const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slotIndex];
    // The earlier generated body: the card's own expression and the unguarded Runtime read.
    const installed = {
      ...baseRegexContent,
      trimStrings: [] as string[],
      findRegex: `/\\[${member.slot}\\]/`,
      replaceString: workshopCharacterPoolSupersededReplaceStrings(coreVersion, slotIndex)[0]!,
    };
    const current = {
      ...installed,
      findRegex: workshopCharacterPoolFindRegex(member.slot),
      replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
    };
    const state = {
      sourceId: 'source_00000002',
      entryId: member.generatedEntryId as string,
      componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop as string,
      sourceIdentity: {
        id: '123e4567-e89b-42d3-a456-426614174002',
        scriptName: 'Random pool 2',
      },
      enabled: true,
      content: installed,
    };
    const upgradePlan = (
      target: Partial<typeof state> = {},
      source: Partial<typeof state> = {},
    ) => ({
      ...emptySourceTargetPlan,
      source: {
        ...emptySourceTargetPlan.source,
        cardRegexes: [{ ...state, ...source }],
      },
      target: {
        ...emptySourceTargetPlan.target,
        cardRegexes: [{ ...state, ...source, content: current, ...target }],
      },
    });

    expect(workshopTavernApplyPlanSchemaV2.safeParse(upgradePlan()).success).toBe(true);
    expect(workshopTavernApplyPlanSchemaV2.safeParse(upgradePlan({ enabled: false })).success)
      .toBe(true);
    // Shipped V1 requires every content change to switch the implementation.
    expect(workshopTavernApplyPlanSchemaV1.safeParse(upgradePlan()).success).toBe(false);
    for (const forged of [
      { content: { ...current, trimStrings: ['edited'] } },
      { content: { ...current, findRegex: installed.findRegex } },
      {
        content: {
          ...current,
          replaceString: workshopCharacterPoolReplaceString(otherCoreVersion, slotIndex),
        },
      },
      {
        content: {
          ...current,
          replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex + 1),
        },
      },
      { entryId: member.sourceEntryId },
      { componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy },
    ]) {
      expect(workshopTavernApplyPlanSchemaV2.safeParse(upgradePlan(forged)).success).toBe(false);
    }
    // An edited body, a current body and the Legacy carrier have nothing to upgrade.
    for (const source of [
      { content: { ...installed, replaceString: 'edited' } },
      { content: current },
      {
        entryId: member.sourceEntryId,
        componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.legacy,
      },
    ]) {
      expect(workshopTavernApplyPlanSchemaV2.safeParse(upgradePlan({}, source)).success)
        .toBe(false);
    }

    const message = {
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId,
      sessionNonce,
      type: 'prepare-apply' as const,
      actionId: 'action_0123456789',
      registrySnapshot: {
        descriptorBytes: new Uint8Array([1]),
        indexBytes: new Uint8Array([2]),
      },
      artifacts: [],
    };
    const plan = workshopTavernApplyPlanSchemaV2.parse(upgradePlan());
    const frame = { schemaVersion: 2, data: { ...message, plan } };
    // A shipped v1 host rejects the upgrade before mutation.
    expect(workshopTavernFrameMessageDataSchemaV1.safeParse(frame.data).success).toBe(false);
    // Only the character-pool DLC changes these bodies now: the plan has no V3
    // form, so the page that built it must reload.
    expect(() => workshopTavernFrameMessageCodec.decode(frame)).toThrow(WorkshopTavernUnsupportedPlanError);
  });

  describe('V1 apply plans and installation summaries', () => {
    const release = {
      packageId: 'mod:publisher.example',
      version: '1.0.0',
      artifact: { sha256: 'a'.repeat(64), byteLength: 1, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      releaseDocumentSha256: 'b'.repeat(64),
    } as const;
    const character = { entryId: 'character-entry', kind: 'character', enabled: true };
    const worldbook = { entryId: 'worldbook-entry', kind: 'worldbook', enabled: true };
    const targetCharacter = { ...character, body: { mode: 'preserve-current' } };
    const targetWorldbook = { ...worldbook, body: { mode: 'restore-signed' } };
    const sourcePackage = { release: planReleaseOf(release), entries: [character, worldbook] };
    const targetPackage = {
      release: sourcePackage.release,
      installationOwnership: 'manual',
      entries: [targetCharacter, targetWorldbook],
    };
    const plan = {
      ...emptySourceTargetPlan,
      evidence: [release],
      source: { ...emptySourceTargetPlan.source, packages: [sourcePackage] },
      target: { ...emptySourceTargetPlan.target, packages: [targetPackage] },
    };
    const previousRelease = {
      ...release,
      version: '0.9.0',
      artifact: { ...release.artifact, sha256: 'c'.repeat(64) },
      releaseDocumentSha256: 'd'.repeat(64),
    };
    const recoveryPackages = [
      { release: planReleaseOf(previousRelease), entries: [character] },
      { ...sourcePackage, entries: [worldbook] },
    ];
    const recoveryPlan = {
      ...plan,
      evidence: [previousRelease, release],
      source: { ...plan.source, packages: recoveryPackages },
      target: {
        ...plan.target,
        packages: [{
          ...targetPackage,
          entries: [character, worldbook].map((entry) => ({ ...entry, body: { mode: 'restore-signed' } })),
        }],
      },
    };

    it('preserves complete source and target inventories and their body intent', () => {
      expect(workshopTavernPlanSourcePackageSchemaV1.parse(sourcePackage)).toEqual(sourcePackage);
      expect(workshopTavernPlanTargetPackageSchemaV1.parse(targetPackage)).toEqual(targetPackage);
      expect(workshopTavernApplyPlanSchemaV1.safeParse(plan).success).toBe(true);
    });

    it('recovers entries from two source releases with signed target bodies', () => {
      expect(workshopTavernApplyPlanSchemaV1.safeParse(recoveryPlan).success).toBe(true);
    });

    const duplicateEntryPackage = {
      ...targetPackage,
      entries: [targetCharacter, { ...targetWorldbook, entryId: character.entryId }],
    };
    it.each([
      ['source release', {
        ...recoveryPlan,
        source: { ...recoveryPlan.source, packages: [...recoveryPackages, recoveryPackages[1]] },
      }],
      ['target entry ID', { ...plan, target: { ...plan.target, packages: [duplicateEntryPackage] } }],
      ['target package', { ...plan, target: { ...plan.target, packages: [targetPackage, targetPackage] } }],
    ] as const)('rejects a duplicate %s in the apply plan', (_name, input) => {
      expect(workshopTavernApplyPlanSchemaV1.safeParse(input).success).toBe(false);
    });

    it.each([
      ['display name', { displayName: 'Forged Character' }],
      ['images', { images: [] }],
    ] as const)('rejects %s in a source entry', (_name, extra) => {
      expect(workshopTavernPlanSourcePackageSchemaV1.safeParse({
        ...sourcePackage, entries: [{ ...character, ...extra }],
      }).success).toBe(false);
    });

    const imageUrl = 'https://images.example/portrait.webp';
    it.each([
      ['missing ownership', { release: targetPackage.release, entries: targetPackage.entries }],
      ['release document body', {
        ...targetPackage, entries: [{ ...targetCharacter, body: { mode: 'release-document' } }],
      }],
      ['raw body field', {
        ...targetPackage, entries: [{ ...targetCharacter, body: { ...targetCharacter.body, raw: {} } }],
      }],
      ['raw entry', { ...targetPackage, entries: [{ ...targetCharacter, raw: {} }] }],
      ['image assets', { ...targetPackage, imageAssets: { 'asset_018f0f24-7b6c-7a11-8bc4-121212121212': imageUrl } }],
    ] as const)('rejects a target package with %s', (_name, input) => {
      expect(workshopTavernPlanTargetPackageSchemaV1.safeParse(input).success).toBe(false);
    });

    const ledgerCharacter = {
      entryId: character.entryId, kind: character.kind, displayName: '林雪\n别名',
      images: [{ url: imageUrl, theme: 'default', tags: ['portrait'], comment: '默认立绘' }],
    };
    const ledgerPackage = {
      ...sourcePackage.release,
      displayName: 'Snow Pack',
      installationOwnership: 'automatic',
      entries: [ledgerCharacter, {
        entryId: worldbook.entryId, kind: worldbook.kind, displayName: '玄门设定',
        images: [{ url: 'https://images.example/sect.webp', theme: 'map', tags: ['lore', 'location'] }],
      }],
    };
    const installation = {
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      revision: 1,
      registry: registryIdentity,
      planHash: 'c'.repeat(64),
      packages: [ledgerPackage],
    };

    it('preserves current installation ownership and entity presentation', () => {
      expect(workshopTavernInstallationSummarySchemaV1.parse(installation)).toEqual(installation);
    });

    const { installationOwnership: _ownership, ...withoutOwnership } = ledgerPackage;
    const { displayName: _displayName, ...withoutName } = ledgerPackage;
    it.each([
      ['missing ownership', withoutOwnership],
      ['missing display name', withoutName],
      ['package image assets', { ...ledgerPackage, imageAssets: null }],
      ['unknown entry display name', { ...ledgerPackage, entries: [{ ...ledgerCharacter, displayName: null }] }],
      ['unknown entry images', { ...ledgerPackage, entries: [{ ...ledgerCharacter, images: null }] }],
    ] as const)('rejects %s in a current installation', (_name, pkg) => {
      expect(workshopTavernInstallationSummarySchemaV1.safeParse({ ...installation, packages: [pkg] }).success).toBe(false);
    });

    it('accepts unknown historical presentation in a captured installation and its snapshot', () => {
      const capture = {
        ...installation,
        packages: [{
          ...ledgerPackage,
          entries: ledgerPackage.entries.map((entry) => ({ ...entry, displayName: null, images: null })),
        }],
      };
      expect(workshopTavernCapturedInstallationSummarySchemaV1.parse(capture)).toEqual(capture);
      expect(workshopTavernSnapshotSchemaV1.safeParse({
        snapshotId: 'snapshot_0123456789', cardName: 'Character', installation: capture,
        worldbookEntries: [], regexes: [], ...completeSnapshotEnvironment, diagnostics: [],
      }).success).toBe(true);
    });
  });

  it('caps source and target releases as one evidence closure budget', () => {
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
    const sourcePackages = Array.from({ length: targetCount }, (_, index) => ({
      release: planReleaseOf(release(index)),
      entries: [{
        entryId: `source-entry-${index}`,
        kind: 'regex' as const,
        enabled: true,
      }],
    }));
    const targetPackages = Array.from(
      { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages - targetCount },
      (_, index) => ({
        release: planReleaseOf(release(targetCount + index)),
        installationOwnership: 'automatic' as const,
        entries: [{
          entryId: `target-entry-${index}`,
          kind: 'regex' as const,
          enabled: true,
          body: { mode: 'restore-signed' as const },
        }],
      }),
    );
    const plan = {
      ...emptySourceTargetPlan,
      evidence: targetPackages.map((_, index) => release(targetCount + index)),
      source: {
        ...emptySourceTargetPlan.source,
        packages: sourcePackages,
      },
      target: {
        ...emptySourceTargetPlan.target,
        packages: targetPackages,
      },
    };

    expect(workshopTavernApplyPlanSchemaV1.safeParse(plan).success).toBe(true);
    const overLimitIndex = WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages;
    expect(workshopTavernApplyPlanSchemaV1.safeParse({
      ...plan,
      evidence: [...plan.evidence, release(overLimitIndex)],
      target: {
        ...plan.target,
        packages: [...targetPackages, {
          release: planReleaseOf(release(overLimitIndex)),
          installationOwnership: 'automatic' as const,
          entries: [{
            entryId: 'target-entry-over-limit',
            kind: 'regex' as const,
            enabled: true,
            body: { mode: 'restore-signed' as const },
          }],
        }],
      },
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
      ...completeSnapshotEnvironment,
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
    const decoded = decodeWorkshopTavernSnapshotBytes(bytes);
    // Preserve the historical UTF-8 BOM handling even for a view into a larger buffer.
    const framed = Uint8Array.of(0, 0xef, 0xbb, 0xbf, ...bytes, 0);
    expect(decodeWorkshopTavernSnapshotBytes(framed.subarray(1, -1))).toEqual(decoded);
    // Whitespace preserves the decoded shape but fails canonical comparison.
    expect(() => decodeWorkshopTavernSnapshotBytes(
      new TextEncoder().encode(` ${new TextDecoder().decode(bytes)}`),
    )).toThrow(TypeError);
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
          ...baseWorldbookEntry,
          uid: index,
          name: `entry-${index}`,
          strategy: {
            ...baseWorldbookEntry.strategy,
            type: 'constant',
            keys: [],
          },
          position: {
            ...baseWorldbookEntry.position,
            order: index,
          },
          content,
        },
      })),
      regexes: [],
      ...completeSnapshotEnvironment,
      diagnostics: [],
    })).toThrow(WorkshopTavernSnapshotLimitError);
  });
});

describe('Workshop Tavern shared apply rules', () => {
  const release = {
    packageId: 'mod:publisher.shared',
    version: '1.0.0',
    artifactSha256: 'a'.repeat(64),
    releaseDocumentSha256: 'b'.repeat(64),
  } as const;
  const worldbook = { entryId: 'entry_worldbook', kind: 'worldbook' } as const;
  const character = { entryId: 'entry_character', kind: 'character' } as const;
  const regex = { entryId: 'entry_regex', kind: 'regex' } as const;

  it('keys one coordinate apart from its exact release identity', () => {
    const rebuilt = { ...release, artifactSha256: 'c'.repeat(64) };

    expect(workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version))
      .toBe(workshopTavernReleaseCoordinateKeyV1(rebuilt.packageId, rebuilt.version));
    expect(workshopTavernPlanReleaseKeyV1(release))
      .not.toBe(workshopTavernPlanReleaseKeyV1(rebuilt));
  });

  it('treats an installed package as the plan release only on all four fields', () => {
    const installed = { ...release, displayName: 'Installed', entries: [] };

    expect(isWorkshopTavernPlanReleaseExactV1(installed, release)).toBe(true);
    expect(isWorkshopTavernPlanReleaseExactV1(undefined, release)).toBe(false);
    for (const field of [
      'packageId',
      'version',
      'artifactSha256',
      'releaseDocumentSha256',
    ] as const) {
      expect(isWorkshopTavernPlanReleaseExactV1(
        { ...installed, [field]: field.endsWith('Sha256') ? 'd'.repeat(64) : 'other' },
        release,
      )).toBe(false);
    }
  });

  it('requires a complete inventory to keep entries, kinds and order', () => {
    const expected = [worldbook, character, regex];

    expect(isWorkshopTavernEntryInventoryExactV1([worldbook, character, regex], expected))
      .toBe(true);
    expect(isWorkshopTavernEntryInventoryExactV1([character, worldbook, regex], expected))
      .toBe(false);
    expect(isWorkshopTavernEntryInventoryExactV1([worldbook, character], expected))
      .toBe(false);
    expect(isWorkshopTavernEntryInventoryExactV1(
      [worldbook, { ...character, kind: 'worldbook' }, regex],
      expected,
    )).toBe(false);
  });

  it('accepts a captured subset only with matching kinds and a unique inventory', () => {
    const inventory = [worldbook, character, regex];

    expect(isWorkshopTavernEntryInventoryContainedV1([regex, worldbook], inventory))
      .toBe(true);
    expect(isWorkshopTavernEntryInventoryContainedV1([], inventory)).toBe(true);
    expect(isWorkshopTavernEntryInventoryContainedV1(
      [{ ...regex, kind: 'worldbook' }],
      inventory,
    )).toBe(false);
    expect(isWorkshopTavernEntryInventoryContainedV1(
      [{ entryId: 'entry_unknown', kind: 'worldbook' }],
      inventory,
    )).toBe(false);
    expect(isWorkshopTavernEntryInventoryContainedV1(
      [worldbook],
      [...inventory, { ...worldbook, kind: 'character' }],
    )).toBe(false);
  });
});

describe('Workshop Tavern plan entry kinds', () => {
  it('names only the installable kinds of each entry-content version in plan v2', () => {
    for (const schema of [workshopTavernPlanSourcePackageSchemaV2, workshopTavernPlanTargetPackageSchemaV2]) {
      for (const member of schema.options) {
        const version = member.shape.contentVersion.value;
        expect(member.shape.entries.element.shape.kind.options).toEqual(installableWorkshopEntryKindsAt(version));
      }
      expect(schema.options.map((member) => member.shape.contentVersion.value))
        .toEqual(WORKSHOP_ENTRY_CONTENT_VERSIONS);
    }
  });

  it('keeps the frozen plan v1 kinds', () => {
    for (const schema of [workshopTavernPlanSourcePackageSchemaV1, workshopTavernPlanTargetPackageSchemaV1]) {
      expect(schema.shape.entries.element.shape.kind.options).toEqual(['worldbook', 'character', 'regex']);
    }
  });
});
