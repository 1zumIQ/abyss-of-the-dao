import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  projectWorkshopTavernRegexObservableV1,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernInstallationSummaryV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import type {
  CardManifestDataV2,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  createLocalPreviewActualStateV1,
  deepFreezeLocalPreviewValue,
  createLocalPreviewProposalStateV1,
  createLocalSnapshotFromWorkshopTavern,
  executeLocalPreviewProposalActionV1,
  evaluateLocalPreviewVerdictV1,
  type LocalCardManifestBindingV1,
  type HydratedReleaseDocumentClosureV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewResolutionRequestV2,
  type LocalRegexImplementationGroupBindingV1,
} from '@/modules/local-preview/domain';
import {
  encodeRegistryCanonicalJson,
  releaseDocumentWireSchemaV2,
} from '@/modules/registry/domain';
import { createWorkshopTavernApplyPlanDraft } from './tavern-apply-plan';

const SOURCE_COMPONENT_ID =
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
const TARGET_COMPONENT_ID =
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;

function regex(index: number, replaceString: string): WorkshopTavernRegexV1 {
  return {
    id: `01890d57-02d8-4cc1-98a1-${String(index + 1).padStart(12, '0')}`,
    scriptName: `Character pool ${index + 1}`,
    enabled: index % 2 === 0,
    findRegex: `CHARACTER_POOL_${index + 1}`,
    replaceString,
    trimStrings: [],
    source: {
      userInput: true,
      aiOutput: false,
      slashCommand: false,
      worldInfo: false,
      reasoning: false,
    },
    destination: { display: false, prompt: true },
    runOnEdit: false,
    minDepth: null,
    maxDepth: null,
  };
}

function regexContent(value: WorkshopTavernRegexV1) {
  const observable = projectWorkshopTavernRegexObservableV1(value);
  if (observable.kind !== 'regex') {
    throw new TypeError('Expected Regex observable fixture');
  }
  return observable.content;
}

function completeClosure(): HydratedReleaseDocumentClosureV1 {
  return {
    status: 'complete',
    registryIndexIdentity: {
      sha256: 'a'.repeat(64),
      byteLength: 1,
    },
    releases: [],
    withdrawn: [],
    usage: {
      releases: 0,
      releaseDocumentBytes: 0,
      entries: 0,
    },
  };
}

const CHARACTER_PACKAGE_ID = 'dlc:daoyuan.character_name_fixture';
const CHARACTER_VERSION = '1.0.0';
const CHARACTER_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000101';
const CHARACTER_ARTIFACT_HASH = 'd'.repeat(64);
const CHARACTER_DOCUMENT_HASH = 'e'.repeat(64);
const CHARACTER_DISPLAY_NAME = 'Reviewed Character';
const CHARACTER_PORTRAIT_ASSET_ID =
  'asset_018f0000-0000-7000-8000-000000000201';
const CHARACTER_VARIANT_ASSET_ID =
  'asset_018f0000-0000-7000-8000-000000000202';
const CHARACTER_PORTRAIT_HASH = '1'.repeat(64);
const CHARACTER_VARIANT_HASH = '2'.repeat(64);
const CHARACTER_CONTENT_BASE_URL = 'https://workshop-content.example/';
const CHARACTER_PORTRAIT_PATHNAME =
  `packages/018f0000-0000-7000-8000-000000000401/releases/1.0.0/assets/${CHARACTER_PORTRAIT_HASH}.webp`;
const CHARACTER_VARIANT_PATHNAME =
  `packages/018f0000-0000-7000-8000-000000000401/releases/1.0.0/assets/${CHARACTER_VARIANT_HASH}.webp`;

function characterWorldbookSource() {
  return {
    id: 12,
    keys: ['DaoYuan'],
    secondary_keys: [],
    comment: 'Character fixture',
    content: 'Character fixture body',
    constant: false,
    selective: true,
    insertion_order: 100,
    enabled: true,
    position: 'before_char',
    use_regex: true,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function entityReleaseFixture(kind: 'worldbook' | 'character') {
  const images = [{
    url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_PORTRAIT_PATHNAME}`,
    theme: 'default',
    tags: ['portrait'],
  }, {
    url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_VARIANT_PATHNAME}`,
    theme: 'winter',
    tags: ['portrait', 'winter'],
    comment: 'Winter portrait',
  }];
  const document = releaseDocumentWireSchemaV2.parse({
    schemaVersion: 2,
    package: {
      type: 'dlc',
      id: CHARACTER_PACKAGE_ID,
      name: 'daoyuan.character_name_fixture',
      version: CHARACTER_VERSION,
      displayName: 'Character name fixture',
    },
    summary: 'Character name transfer fixture',
    artifact: {
      sha256: CHARACTER_ARTIFACT_HASH,
      byteLength: 1_024,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [CHARACTER_ENTRY_ID]: {
        type: kind,
        defaultEnabled: true,
        content: {
          displayName: CHARACTER_DISPLAY_NAME,
          worldbook: characterWorldbookSource(),
          images,
        },
      },
    },
    ordering: {
      worldbookOrder: [CHARACTER_ENTRY_ID],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {
      [CHARACTER_PORTRAIT_ASSET_ID]: {
        label: 'Default portrait',
        path: 'assets/characters/default.webp',
        pathname: CHARACTER_PORTRAIT_PATHNAME,
        normalizerVersion: 'static-lossless-webp-v3',
        blobId: `sha256:${CHARACTER_PORTRAIT_HASH}`,
        sha256: CHARACTER_PORTRAIT_HASH,
        byteLength: 1_024,
        mediaType: 'image/webp',
        width: 1_024,
        height: 1_536,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
      [CHARACTER_VARIANT_ASSET_ID]: {
        label: 'Winter portrait',
        path: 'assets/characters/winter.webp',
        pathname: CHARACTER_VARIANT_PATHNAME,
        normalizerVersion: 'static-lossless-webp-v3',
        blobId: `sha256:${CHARACTER_VARIANT_HASH}`,
        sha256: CHARACTER_VARIANT_HASH,
        byteLength: 1_024,
        mediaType: 'image/webp',
        width: 1_024,
        height: 1_536,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    },
  });
  const encoded = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV2, document);
  const exactRelease = {
    packageId: CHARACTER_PACKAGE_ID,
    packageType: 'dlc' as const,
    version: CHARACTER_VERSION,
    artifactSha256: CHARACTER_ARTIFACT_HASH,
    entries: [{
      entryId: CHARACTER_ENTRY_ID,
      kind,
      defaultEnabled: true,
    }],
  };
  const indexPackage = {
    packageId: CHARACTER_PACKAGE_ID,
    type: 'dlc' as const,
    availability: 'available' as const,
    publisher: null,
    releases: [{
      version: CHARACTER_VERSION,
      availability: 'available' as const,
      displayName: 'Character name fixture',
      summary: 'Character name transfer fixture',
      publishedAt: '2026-08-17T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: kind === 'worldbook' ? 1 : 0,
        characterEntries: kind === 'character' ? 1 : 0,
        regexEntries: 0,
        styles: 0,
        assets: 2,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      thumbnail: null,
      artifact: document.artifact,
      releaseDocument: {
        pathname: 'packages/character-name-fixture/release-document.json',
        sha256: CHARACTER_DOCUMENT_HASH,
        byteLength: encoded.byteLength,
        mediaType: 'application/json' as const,
      },
    }],
  };
  const hydrated = {
    packageId: CHARACTER_PACKAGE_ID,
    version: CHARACTER_VERSION,
    availability: 'available' as const,
    document,
    canonicalBytes: encoded.bytes,
  };
  return { exactRelease, hydrated, indexPackage };
}

function installationWithEntityName(
  kind: 'worldbook' | 'character',
  displayName: string,
): WorkshopTavernInstallationSummaryV1 {
  return {
    installationId: '01890d57-02d8-4cc1-98a1-123456789999',
    revision: 1,
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256: 'a'.repeat(64),
    },
    planHash: 'f'.repeat(64),
    packages: [{
      packageId: CHARACTER_PACKAGE_ID,
      version: CHARACTER_VERSION,
      artifactSha256: CHARACTER_ARTIFACT_HASH,
      releaseDocumentSha256: CHARACTER_DOCUMENT_HASH,
      entries: [{
        entryId: CHARACTER_ENTRY_ID,
        kind,
        displayName,
        images: [{
          url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_PORTRAIT_PATHNAME}`,
          theme: 'default',
          tags: ['portrait'],
        }, {
          url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_VARIANT_PATHNAME}`,
          theme: 'winter',
          tags: ['portrait', 'winter'],
          comment: 'Winter portrait',
        }],
      }],
    }],
  };
}

function installationWithUnknownEntityMetadata(
  kind: 'worldbook' | 'character',
): WorkshopTavernCapturedInstallationSummaryV1 {
  const installation = installationWithEntityName(kind, CHARACTER_DISPLAY_NAME);
  return {
    ...installation,
    packages: installation.packages.map((pkg) => ({
      ...pkg,
      entries: pkg.entries.map((entry) => entry.kind === 'regex'
        ? entry
        : { ...entry, displayName: null, images: null }),
    })),
  };
}

function fixture(
  applicable = true,
  installation: WorkshopTavernCapturedInstallationSummaryV1 | null = null,
  selection: 'custom' | 'source' | 'generated' = 'custom',
) {
  const sourceRegexes = Array.from({ length: 8 }, (_, index) => (
    regex(index, `legacy-${index}`)
  ));
  const targetRegexes = Array.from({ length: 8 }, (_, index) => (
    regex(index, `workshop-${index}`)
  ));
  const currentRegexes = selection === 'source'
    ? sourceRegexes
    : selection === 'generated'
      ? targetRegexes
      : sourceRegexes.map((source, index) => index === 0
        ? regex(index, 'custom-0')
        : source);
  const sourceEntryIds = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
    ({ sourceEntryId }) => sourceEntryId,
  );
  const targetEntryIds = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
    ({ generatedEntryId }) => generatedEntryId,
  );
  const sourceEntries = sourceRegexes.map((tavernRegex, index) => ({
    entryId: sourceEntryIds[index]!,
    kind: 'regex' as const,
    provenance: 'source-backed' as const,
    defaultEnabled: false,
    sourceBinding: {
      sourceType: 'regex' as const,
      sourceId: tavernRegex.id,
      sourceName: tavernRegex.scriptName,
      contentHash: `sha256:${String(index + 1).repeat(64)}`,
    },
    tavernRegex,
  }));
  const targetEntries = targetRegexes.map((tavernRegex, index) => ({
    entryId: targetEntryIds[index]!,
    kind: 'regex' as const,
    provenance: 'build-generated' as const,
    defaultEnabled: false,
    derivedFromEntryId: sourceEntryIds[index]!,
    tavernRegex,
  }));
  const manifest = {
    coreVersion: '5.2.0',
    source: {
      catalogVersion: 'v52',
      formalName: 'Pool plan fixture',
      aliases: [],
      contentHash: `sha256:${'b'.repeat(64)}`,
    },
    components: [{
      id: SOURCE_COMPONENT_ID,
      displayName: 'Legacy character pools',
      description: '',
      required: false,
      memberEntryIds: sourceEntryIds,
      dependencies: {},
      conflicts: { [TARGET_COMPONENT_ID]: '^5.2.0' },
    }, {
      id: TARGET_COMPONENT_ID,
      displayName: 'Workshop character pools',
      description: '',
      required: false,
      memberEntryIds: targetEntryIds,
      dependencies: {},
      conflicts: { [SOURCE_COMPONENT_ID]: '^5.2.0' },
    }],
    entries: [...sourceEntries, ...targetEntries],
  } as CardManifestDataV2;
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: 'snapshot_pool_apply_plan',
    cardName: manifest.source.formalName,
    installation,
    worldbookEntries: [],
    regexes: currentRegexes.map((current, index) => ({
      sourceId: `regex-source-${index + 1}`,
      managed: null,
      regex: current,
    })),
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
  const members: LocalRegexImplementationGroupBindingV1['members'] =
    sourceEntryIds.map((sourceEntryId, index) => ({
      sourceEntryId,
      generatedEntryId: targetEntryIds[index]!,
      sourceIndex: applicable || index > 0 ? index : null,
      enabled: applicable || index > 0 ? currentRegexes[index]!.enabled : null,
      currentContent: applicable || index > 0
        ? regexContent(currentRegexes[index]!)
        : null,
      contentMatch: !applicable && index === 0
        ? 'unavailable'
        : selection === 'custom'
          ? index === 0 ? 'modified' : 'source'
          : selection,
    }));
  const group: LocalRegexImplementationGroupBindingV1 = {
    sourceComponentId: SOURCE_COMPONENT_ID,
    generatedComponentId: TARGET_COMPONENT_ID,
    observation: !applicable
      ? { kind: 'unavailable' }
      : selection === 'custom'
        ? { kind: 'custom' }
        : {
            kind: 'reviewed',
            componentId: selection === 'source'
              ? SOURCE_COMPONENT_ID
              : TARGET_COMPONENT_ID,
          },
    members,
  };
  const entries = sourceEntryIds.flatMap((sourceEntryId, index) => {
    const sourceIndex = members[index]!.sourceIndex;
    const base = sourceIndex === null
      ? {
          status: 'unmatched' as const,
          sourceIndex: null,
          enabled: null,
        }
      : {
          status: members[index]!.contentMatch === 'source'
            ? 'exact' as const
            : members[index]!.contentMatch === 'generated'
              ? 'alternative' as const
              : members[index]!.contentMatch === 'modified'
                ? 'modified' as const
                : 'unverified' as const,
          sourceIndex,
          enabled: currentRegexes[index]!.enabled,
        };
    const diagnostics = members[index]!.contentMatch === 'modified'
      ? [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const }]
      : [];
    return [{
      ...base,
      entryId: sourceEntryId,
      kind: 'regex' as const,
      implementation: {
        sourceComponentId: SOURCE_COMPONENT_ID,
        generatedComponentId: TARGET_COMPONENT_ID,
        role: 'source' as const,
        peerEntryId: targetEntryIds[index]!,
      },
      diagnostics,
    }, {
      ...base,
      status: sourceIndex === null
        ? 'unmatched' as const
        : members[index]!.contentMatch === 'generated'
          ? 'exact' as const
          : members[index]!.contentMatch === 'source'
            ? 'alternative' as const
            : members[index]!.contentMatch === 'modified'
              ? 'modified' as const
              : 'unverified' as const,
      entryId: targetEntryIds[index]!,
      kind: 'regex' as const,
      implementation: {
        sourceComponentId: SOURCE_COMPONENT_ID,
        generatedComponentId: TARGET_COMPONENT_ID,
        role: 'generated' as const,
        peerEntryId: sourceEntryId,
      },
      diagnostics,
    }];
  });
  const binding = {
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: manifest.coreVersion,
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    matchedNameKind: 'formal',
    manifest,
    entries,
    regexImplementationGroups: [group],
    diagnostics: [],
  } as LocalCardManifestBindingV1;
  const recognition = { markerCount: 0, releases: [] } as const;
  const closure = completeClosure();
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  return {
    binding,
    closure,
    currentRegexes,
    manifest,
    recognition,
    snapshot,
    targetRegexes,
    actual,
  };
}

function actionPorts() {
  return {
    resolver: {
      resolve: async (request: LocalPreviewResolutionRequestV2) => ({
        status: 'resolved' as const,
        components: request.components.flatMap((component) => (
          component.mode === 'implementation-choice' && component.selected
            ? [{
                componentId: component.componentId,
                version: component.version,
              }]
            : []
        )),
        packages: [],
        diagnosticCodes: [],
      }),
    },
    releaseDefaults: {
      hydrate: async () => ({
        status: 'complete' as const,
        releases: [],
      }),
    },
  };
}

function planInput(
  input: ReturnType<typeof fixture>,
  proposal: LocalPreviewProposalStateV1,
) {
  return {
    requestId: 'request_pool_apply_plan',
    snapshotId: input.snapshot.tavern!.snapshotId,
    sessionRevision: 1,
    descriptor: {
      schemaVersion: 1 as const,
      trustDomain: 'preview' as const,
      generation: '1',
      createdAt: '2026-08-17T00:00:00.000Z',
      expiresAt: '2026-08-18T00:00:00.000Z',
      contentBaseUrl: CHARACTER_CONTENT_BASE_URL,
      indexPath: 'workshop-static/registry/v1/index.json',
      indexSha256: 'a'.repeat(64),
      indexByteLength: 1,
      signature: {
        algorithm: 'Ed25519' as const,
        keyId: 'workshop-preview-v1',
        value: 'A'.repeat(86),
      },
    },
    index: {
      schemaVersion: 3 as const,
      cardManifests: [input.manifest],
      packages: [],
    },
    binding: input.binding,
    snapshot: input.snapshot,
    recognition: input.recognition,
    proposal,
    closure: input.closure,
  };
}

describe('Workshop Tavern built-in Regex replacement plan', () => {
  it('turns an explicit repair of uniquely located custom pools into a null-source intent', async () => {
    const input = fixture();
    const baseline = createLocalPreviewProposalStateV1(input.actual);

    expect(evaluateLocalPreviewVerdictV1({
      state: baseline,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({
      status: 'verdict',
      verdict: 'valid-with-warnings',
      diagnosticCodes: ['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'],
    });

    const proposal = await executeLocalPreviewProposalActionV1(baseline, {
      actionId: 'select-workshop-character-pools',
      action: {
        kind: 'set-node-enabled',
        target: { kind: 'component', id: TARGET_COMPONENT_ID },
        enabled: true,
      },
      ...actionPorts(),
    });

    expect(proposal.resolution.status).toBe('resolved');
    expect(evaluateLocalPreviewVerdictV1({
      state: proposal,
      phase: 'complete',
      closureComplete: true,
    })).toEqual({
      status: 'verdict',
      verdict: 'valid-with-warnings',
      reason: null,
      diagnosticCodes: ['CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'],
    });

    const result = createWorkshopTavernApplyPlanDraft(planInput(input, proposal));

    expect(result.plan).toMatchObject({
      packages: [],
      regexes: [],
      primarySwitches: [],
      builtinRegexChanges: Array.from({ length: 8 }, () => ({
        implementation: {
          sourceComponentId: null,
          targetComponentId: TARGET_COMPONENT_ID,
        },
      })),
    });
    const changes = result.plan.builtinRegexChanges;
    expect(changes.map(({ sourceEntryId, targetEntryId }) => ({
      sourceEntryId,
      targetEntryId,
    }))).toEqual(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map((member) => ({
      sourceEntryId: member.sourceEntryId,
      targetEntryId: member.generatedEntryId,
    })));
    expect(changes.map(({ sourceId }) => sourceId)).toEqual(
      Array.from({ length: 8 }, (_, index) => `regex-source-${index + 1}`),
    );
    expect(changes.map(({ initial }) => initial.content)).toEqual(
      input.currentRegexes.map(regexContent),
    );
    expect(changes.map(({ target }) => target.content)).toEqual(
      input.targetRegexes.map(regexContent),
    );
  });

  it('emits one content-preserving enabled-only change for a custom member', async () => {
    const input = fixture();
    const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0]!;
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'disable-custom-pool-member',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: SOURCE_COMPONENT_ID },
          entryId: member.sourceEntryId,
          enabled: false,
        },
        ...actionPorts(),
      },
    );

    const changes = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan.builtinRegexChanges;

    expect(changes).toEqual([expect.objectContaining({
      sourceEntryId: member.sourceEntryId,
      targetEntryId: member.sourceEntryId,
      initial: {
        enabled: true,
        content: regexContent(input.currentRegexes[0]!),
      },
      target: {
        enabled: false,
        content: regexContent(input.currentRegexes[0]!),
      },
      implementation: null,
    })]);
  });

  it('keeps all reviewed members in a custom-to-source intent without rejecting no-op peers', async () => {
    const input = fixture();
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'restore-custom-pools-to-source',
        action: {
          kind: 'set-node-enabled',
          target: { kind: 'component', id: SOURCE_COMPONENT_ID },
          enabled: true,
        },
        ...actionPorts(),
      },
    );

    const changes = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan.builtinRegexChanges;

    expect(changes).toHaveLength(8);
    expect(changes.every((change) => (
      change.implementation?.sourceComponentId === null
      && change.implementation.targetComponentId === SOURCE_COMPONENT_ID
    ))).toBe(true);
    for (const change of changes.slice(1)) {
      expect(change.target.content).toEqual(change.initial.content);
    }
  });

  it('carries an explicit custom member switch into a reviewed replacement target', async () => {
    const input = fixture();
    const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0]!;
    const switched = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'disable-before-workshop-replacement',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: SOURCE_COMPONENT_ID },
          entryId: member.sourceEntryId,
          enabled: false,
        },
        ...actionPorts(),
      },
    );
    const proposal = await executeLocalPreviewProposalActionV1(switched, {
      actionId: 'replace-disabled-custom-pools-with-workshop',
      action: {
        kind: 'set-node-enabled',
        target: { kind: 'component', id: TARGET_COMPONENT_ID },
        enabled: true,
      },
      ...actionPorts(),
    });

    const change = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan.builtinRegexChanges.find(({ sourceEntryId }) => (
      sourceEntryId === member.sourceEntryId
    ));
    expect(change).toMatchObject({
      initial: { enabled: true },
      target: { enabled: false },
      implementation: {
        sourceComponentId: null,
        targetComponentId: TARGET_COMPONENT_ID,
      },
    });
  });

  it.each([
    ['source', TARGET_COMPONENT_ID, SOURCE_COMPONENT_ID],
    ['generated', SOURCE_COMPONENT_ID, TARGET_COMPONENT_ID],
  ] as const)(
    'plans the reviewed %s implementation switch in the opposite direction',
    async (selection, targetComponentId, sourceComponentId) => {
      const input = fixture(true, null, selection);
      const proposal = await executeLocalPreviewProposalActionV1(
        createLocalPreviewProposalStateV1(input.actual),
        {
          actionId: `switch-reviewed-${selection}-implementation`,
          action: {
            kind: 'set-node-enabled',
            target: { kind: 'component', id: targetComponentId },
            enabled: true,
          },
          ...actionPorts(),
        },
      );

      const changes = createWorkshopTavernApplyPlanDraft(
        planInput(input, proposal),
      ).plan.builtinRegexChanges;

      expect(changes).toHaveLength(8);
      expect(changes.every((change) => (
        change.implementation?.sourceComponentId === sourceComponentId
        && change.implementation.targetComponentId === targetComponentId
        && change.initial.enabled === change.target.enabled
      ))).toBe(true);
    },
  );

  it('does not allow a missing or ambiguous locator group to become a target', async () => {
    const input = fixture(false);

    await expect(executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'reject-unlocated-character-pools',
        action: {
          kind: 'set-node-enabled',
          target: { kind: 'component', id: TARGET_COMPONENT_ID },
          enabled: true,
        },
        ...actionPorts(),
      },
    )).rejects.toMatchObject({ code: 'NODE_NOT_EDITABLE' });
  });

  it('rejects a forged implementation group at the plan boundary', async () => {
    const input = fixture();
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'select-workshop-before-forged-plan',
        action: {
          kind: 'set-node-enabled',
          target: { kind: 'component', id: TARGET_COMPONENT_ID },
          enabled: true,
        },
        ...actionPorts(),
      },
    );
    if (input.binding.status !== 'exact') throw new TypeError('Expected exact fixture');
    const reviewedGroup = input.binding.regexImplementationGroups[0]!;
    const forgedBinding: LocalCardManifestBindingV1 = {
      ...input.binding,
      regexImplementationGroups: [{
        ...reviewedGroup,
        sourceComponentId: 'daoyuan.regex.alternate_legacy',
      }],
    };

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...planInput(input, proposal),
      binding: forgedBinding,
    })).toThrow(expect.objectContaining({
      reason: 'builtin-regex-change-invalid',
    }));
  });

  it.each([
    {
      label: 'Character is not installed',
      kind: 'character',
      installation: null,
      expectedTransfers: 1,
    },
    {
      label: 'Character metadata is historical',
      kind: 'character',
      installation: installationWithUnknownEntityMetadata('character'),
      expectedTransfers: 1,
    },
    {
      label: 'Character name changed',
      kind: 'character',
      installation: installationWithEntityName('character', 'Stale Character'),
      expectedTransfers: 1,
    },
    {
      label: 'Character metadata is exact',
      kind: 'character',
      installation: installationWithEntityName(
        'character',
        CHARACTER_DISPLAY_NAME,
      ),
      expectedTransfers: 0,
    },
    {
      label: 'Worldbook is not installed',
      kind: 'worldbook',
      installation: null,
      expectedTransfers: 1,
    },
    {
      label: 'Worldbook metadata is historical',
      kind: 'worldbook',
      installation: installationWithUnknownEntityMetadata('worldbook'),
      expectedTransfers: 1,
    },
    {
      label: 'Worldbook name changed',
      kind: 'worldbook',
      installation: installationWithEntityName('worldbook', 'Stale Worldbook'),
      expectedTransfers: 1,
    },
    {
      label: 'Worldbook metadata is exact',
      kind: 'worldbook',
      installation: installationWithEntityName(
        'worldbook',
        CHARACTER_DISPLAY_NAME,
      ),
      expectedTransfers: 0,
    },
  ] as const)(
    'requires a verified transfer when $label',
    async ({ kind, installation, expectedTransfers }) => {
      const release = entityReleaseFixture(kind);
      const input = fixture(true, installation);
      const withTarget = await executeLocalPreviewProposalActionV1(
        createLocalPreviewProposalStateV1(input.actual),
        {
          actionId: 'select-workshop-for-character-name',
          action: {
            kind: 'set-node-enabled',
            target: { kind: 'component', id: TARGET_COMPONENT_ID },
            enabled: true,
          },
          ...actionPorts(),
        },
      );
      const proposal = await executeLocalPreviewProposalActionV1(withTarget, {
        actionId: 'select-character-name-release',
        action: { kind: 'select-exact-release', release: release.exactRelease },
        resolver: {
          resolve: async () => ({
            status: 'resolved' as const,
            components: [],
            packages: [{
              packageId: CHARACTER_PACKAGE_ID,
              packageType: 'dlc' as const,
              version: CHARACTER_VERSION,
              artifactSha256: CHARACTER_ARTIFACT_HASH,
            }],
            diagnosticCodes: [],
          }),
        },
        releaseDefaults: {
          hydrate: async () => ({
            status: 'complete' as const,
            releases: [release.exactRelease],
          }),
        },
      });
      const closure: HydratedReleaseDocumentClosureV1 = {
        ...completeClosure(),
        releases: [release.hydrated],
        usage: {
          releases: 1,
          releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
          entries: 1,
        },
      };
      const basePlanInput = planInput(input, proposal);
      const result = createWorkshopTavernApplyPlanDraft({
        ...basePlanInput,
        index: {
          ...basePlanInput.index,
          packages: [release.indexPackage],
        },
        closure,
      });

      expect(result.plan.packages[0]?.entries).toEqual([{
        entryId: CHARACTER_ENTRY_ID,
        kind,
        enabled: true,
        displayName: CHARACTER_DISPLAY_NAME,
        images: [{
          url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_PORTRAIT_PATHNAME}`,
          theme: 'default',
          tags: ['portrait'],
        }, {
          url: `${CHARACTER_CONTENT_BASE_URL}${CHARACTER_VARIANT_PATHNAME}`,
          theme: 'winter',
          tags: ['portrait', 'winter'],
          comment: 'Winter portrait',
        }],
      }]);
      expect(result.plan.packages[0]).not.toHaveProperty('imageAssets');
      expect(result.releaseDocuments).toHaveLength(expectedTransfers);
    },
  );
});
const CORE_ID = 'daoyuan.core';
const REGEX_COMPONENT_ID = 'daoyuan.regex.core';
const PEACH_COMPONENT_ID = 'daoyuan.桃花灼灼';
const PEACH_ENTRY_ID = 'daoyuan.character.桃幽';
const REGEX_ENTRY_ID = 'daoyuan.regex.开局创造人物2';
const SNAPSHOT_ID = 'snapshot_0123456789';
const SOURCE_ID = 'primary_0123456789';
const REGEX_SOURCE_ID = 'regex_0123456789';
const REGEX_ID = '525b64bd-cb0c-4bc4-886d-fdd8d0a1c428';

function structuralCoreWorldbookEntry(enabled: boolean) {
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

function structuralCoreRegex(enabled: boolean): WorkshopTavernRegexV1 {
  return {
    id: REGEX_ID,
    scriptName: '开局创造人物2',
    enabled,
    findRegex: '/fixture/u',
    replaceString: 'fixture',
    trimStrings: [],
    source: {
      userInput: false,
      aiOutput: true,
      slashCommand: false,
      worldInfo: false,
      reasoning: false,
    },
    destination: { display: true, prompt: false },
    runOnEdit: false,
    minDepth: null,
    maxDepth: null,
  };
}

function structuralCoreProposal(
  peachEnabled: boolean,
  regexEnabled: boolean,
  resolutionStatus: 'unchecked' | 'resolved' = 'resolved',
): LocalPreviewProposalStateV1 {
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
    }, {
      kind: 'component',
      id: REGEX_COMPONENT_ID,
      version: '5.3.0',
      required: false,
      enabled: regexEnabled,
      entries: [{
        entryId: REGEX_ENTRY_ID,
        kind: 'regex',
        enabled: regexEnabled,
        defaultEnabled: true,
        editable: true,
        source: 'actual',
      }],
    }],
    packages: [],
    hardPins: [],
    hardExclusions: [],
    resolution: {
      status: resolutionStatus,
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: 1,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function structuralCorePlan(
  peachEnabled: boolean,
  regexEnabled: boolean,
  resolutionStatus: 'unchecked' | 'resolved' = 'resolved',
) {
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: SNAPSHOT_ID,
    cardName: '《道渊》v5.3',
    installation: null,
    worldbookEntries: [{
      sourceId: SOURCE_ID,
      source: 'primary',
      managed: null,
      entry: structuralCoreWorldbookEntry(true),
    }],
    regexes: [{
      sourceId: REGEX_SOURCE_ID,
      managed: null,
      regex: structuralCoreRegex(true),
    }],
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
      id: REGEX_COMPONENT_ID,
      displayName: '基础正则',
      description: '',
      required: false,
      memberEntryIds: [REGEX_ENTRY_ID],
      dependencies: { [CORE_ID]: '>=4.9.0 <6.0.0' },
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
    }, {
      entryId: REGEX_ENTRY_ID,
      kind: 'regex',
      provenance: 'source-backed',
      defaultEnabled: true,
      sourceBinding: {
        sourceType: 'regex',
        sourceId: REGEX_ID,
        sourceName: '开局创造人物2',
        contentHash: `sha256:${'d'.repeat(64)}`,
        tavernObservableHash: `sha256:${'c'.repeat(64)}`,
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
      }, {
        entryId: REGEX_ENTRY_ID,
        kind: 'regex',
        status: 'exact',
        sourceIndex: 0,
        enabled: true,
        diagnostics: [],
      }],
      regexImplementationGroups: [],
      diagnostics: [],
    },
    snapshot,
    recognition: { markerCount: 0, releases: [] },
    proposal: structuralCoreProposal(
      peachEnabled,
      regexEnabled,
      resolutionStatus,
    ),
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

describe('Workshop Tavern structural-component apply plan', () => {
  it('creates no built-in writes for an unchanged v5.3-shaped card', () => {
    const plan = structuralCorePlan(true, true, 'unchecked');

    expect(plan.primarySwitches).toEqual([]);
    expect(plan.builtinRegexChanges).toEqual([]);
  });

  it('writes only the changed 桃幽 switch', () => {
    const plan = structuralCorePlan(false, true);

    expect(plan.primarySwitches).toEqual([{
      sourceId: SOURCE_ID,
      enabled: false,
    }]);
    expect(plan.builtinRegexChanges).toEqual([]);
  });

  it('writes only the changed ordinary built-in Regex switch', () => {
    const plan = structuralCorePlan(true, false);

    expect(plan.primarySwitches).toEqual([]);
    expect(plan.builtinRegexChanges).toEqual([expect.objectContaining({
      sourceId: REGEX_SOURCE_ID,
      sourceEntryId: REGEX_ENTRY_ID,
      targetEntryId: REGEX_ENTRY_ID,
      sourceIdentity: { id: REGEX_ID, scriptName: '开局创造人物2' },
      implementation: null,
      initial: expect.objectContaining({ enabled: true }),
      target: expect.objectContaining({ enabled: false }),
    })]);
  });

  it('keeps 桃幽 and ordinary Regex changes as two exact operations', () => {
    const plan = structuralCorePlan(false, false);

    expect(plan.primarySwitches).toEqual([{
      sourceId: SOURCE_ID,
      enabled: false,
    }]);
    expect(plan.builtinRegexChanges).toHaveLength(1);
  });
});
