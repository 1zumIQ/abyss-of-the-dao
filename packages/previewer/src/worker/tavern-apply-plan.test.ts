import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/rules/tavern-projection';

import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  formatWorkshopManagedEntryMarkerV1,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernFrameMessageCodec,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernInstallationSummaryV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/domain/tavern';
import {
  workshopCharacterPoolFindRegex,
  workshopCharacterPoolReplaceString,
  workshopCharacterPoolSupersededReplaceStrings,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  workshopTavernMarkerSourceVectorsV1,
  workshopTavernPreservedLedgerRegexVectorsV1,
  workshopTavernRegistryReleaseVectorsV1,
  workshopTavernUnrecordedLedgerRegexVectorsV1,
} from '@daoyuan/rules/tavern-apply/vectors';
import type {
  CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  createLocalPreviewActualStateV1,
  deepFreezeLocalPreviewValue,
} from '@daoyuan/previewer/domain/actual-state';
import {
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  executeLocalPreviewProposalActionV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  applyLocalPreviewPackageContentOperationV1,
  createLocalPreviewPackageContentStateV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  createLocalSnapshotFromWorkshopTavern,
} from '@daoyuan/previewer/domain/tavern-local-snapshot';
import { evaluateLocalPreviewVerdictV1 } from '@daoyuan/previewer/domain/verdict';
import {
  type LocalCardManifestBindingV1,
  type LocalRegexImplementationGroupBindingV1,
} from '@daoyuan/previewer/domain/card-manifest-binding';
import {
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import {
  type InstalledPackageRecognitionV1,
} from '@daoyuan/previewer/domain/installed-package-recognition';
import { type LocalSnapshotV1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  encodeRegistryCanonicalJson,
  RegistryIndexSchemaVersion,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { releaseDocumentWireSchemaV3 } from '@daoyuan/domain/registry/release-document';
import {
  createWorkshopTavernApplyPlanDraft as createLogicalPlan,
  createWorkshopTavernApplyPlanResponse,
  createSourcePackages,
  WorkshopTavernApplyPlanFailure,
  workshopTavernApplyPlanRejectionV1,
} from '@daoyuan/previewer/worker/tavern-apply-plan';

import {
  respondToTavernApplyRequest,
  WorkshopTavernApplyPreflight,
  workshopTavernApplyPlanErrorResponse,
} from '@daoyuan/previewer/worker/runtime-tavern-apply';
import {
  decodeWorkshopTavernApplyWorkerResponse,
  encodeWorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';

function sourceRejection(input: Parameters<typeof createSourcePackages>[0]) {
  try {
    createSourcePackages(input, new Set());
    return null;
  } catch (error) {
    return workshopTavernApplyPlanRejectionV1(error);
  }
}

function createWorkshopTavernApplyPlanDraft(
  input: Parameters<typeof createLogicalPlan>[0]
    & Parameters<typeof createWorkshopTavernApplyPlanResponse>[0],
) {
  return createWorkshopTavernApplyPlanResponse(input, createLogicalPlan(input));
}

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
const CHARACTER_SCRIPT_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000102';
const CHARACTER_SCRIPT = {
  name: 'Status panel',
  enabled: false,
  content: 'globalThis.statusPanel = 1;',
  info: '',
  button: { enabled: true, buttons: [] },
  data: { round: 1 },
  export_with: { data: true, button: true },
};
const CHARACTER_ARTIFACT_HASH = 'd'.repeat(64);
const CHARACTER_DOCUMENT_HASH = 'e'.repeat(64);
const CHARACTER_PACKAGE_DISPLAY_NAME = 'Character name fixture';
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
const BODY_PACKAGE_ID = 'dlc:daoyuan.body_intent_fixture';
const BODY_VERSION = '1.0.0';
const BODY_WORLDBOOK_ENTRY_ID =
  'entry_018f0000-0000-7000-8000-000000000301';
const BODY_REGEX_ENTRY_ID =
  'entry_018f0000-0000-7000-8000-000000000302';
const BODY_REGEX_ID = '01890d57-02d8-4cc1-98a1-123456789302';
const BODY_ARTIFACT_HASH = '3'.repeat(64);
const BODY_DOCUMENT_HASH = '4'.repeat(64);

function characterWorldbookSource() {
  return {
    ...createDymodTestWorldbook(),
    id: 12,
    keys: ['DaoYuan'],
    comment: 'Character fixture',
    content: 'Character fixture body',
    selective: true,
  };
}

function entityReleaseFixture(kind: 'worldbook' | 'character', withScript = false) {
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
  const document = releaseDocumentWireSchemaV3.parse({
    schemaVersion: 3,
    contentVersion: 2,
    openingPresets: {},
    package: {
      type: 'dlc',
      id: CHARACTER_PACKAGE_ID,
      name: 'daoyuan.character_name_fixture',
      version: CHARACTER_VERSION,
      displayName: CHARACTER_PACKAGE_DISPLAY_NAME,
    },
    summary: 'Character name transfer fixture',
    tags: ['character'],
    artifact: {
      sha256: CHARACTER_ARTIFACT_HASH,
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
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
      ...(withScript
        ? {
            [CHARACTER_SCRIPT_ENTRY_ID]: {
              type: 'script',
              defaultEnabled: CHARACTER_SCRIPT.enabled,
              content: CHARACTER_SCRIPT,
            },
          }
        : {}),
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [CHARACTER_ENTRY_ID],
      regexOrder: [],
      styleOrder: [],
      scriptOrder: withScript ? [CHARACTER_SCRIPT_ENTRY_ID] : [],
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
  const encoded = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV3, document);
  const exactRelease = {
    packageId: CHARACTER_PACKAGE_ID,
    packageType: 'dlc' as const,
    version: CHARACTER_VERSION,
    artifactSha256: CHARACTER_ARTIFACT_HASH,
    entries: [{
      entryId: CHARACTER_ENTRY_ID,
      kind,
      defaultEnabled: true,
    }, ...(withScript
      ? [{
          entryId: CHARACTER_SCRIPT_ENTRY_ID,
          kind: 'script' as const,
          defaultEnabled: CHARACTER_SCRIPT.enabled,
        }]
      : [])],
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
      tags: ['character'],
      publishedAt: '2026-08-17T00:00:00.000Z',
      contentVersion: withScript ? 2 : 1,
      counts: {
        openingPresets: 0,
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: kind === 'worldbook' ? 1 : 0,
        characterEntries: kind === 'character' ? 1 : 0,
        regexEntries: 0,
        scriptEntries: withScript ? 1 : 0,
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
    canonicalByteLength: encoded.byteLength,
    canonicalBytes: encoded.bytes,
  };
  return { exactRelease, hydrated, indexPackage };
}

function bodyReleaseFixture() {
  const worldbook = characterWorldbookSource();
  const regexEntry = {
    id: BODY_REGEX_ID,
    scriptName: 'Body intent Regex',
    disabled: false,
    runOnEdit: false,
    findRegex: 'BODY_INTENT',
    trimStrings: [],
    replaceString: 'Signed Regex body',
    placement: [1],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
  };
  const document = releaseDocumentWireSchemaV3.parse({
    schemaVersion: 3,
    contentVersion: 2,
    openingPresets: {},
    package: {
      type: 'dlc',
      id: BODY_PACKAGE_ID,
      name: 'daoyuan.body_intent_fixture',
      version: BODY_VERSION,
      displayName: 'Body intent fixture',
    },
    summary: 'Preserve and restore body fixture',
    tags: ['gameplay'],
    artifact: {
      sha256: BODY_ARTIFACT_HASH,
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [BODY_WORLDBOOK_ENTRY_ID]: {
        type: 'worldbook',
        defaultEnabled: true,
        content: {
          displayName: 'Body intent Worldbook',
          worldbook,
          images: [],
        },
      },
      [BODY_REGEX_ENTRY_ID]: {
        type: 'regex',
        defaultEnabled: true,
        content: regexEntry,
      },
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [BODY_WORLDBOOK_ENTRY_ID],
      regexOrder: [BODY_REGEX_ENTRY_ID],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  const encoded = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV3, document);
  const exactRelease = {
    packageId: BODY_PACKAGE_ID,
    packageType: 'dlc' as const,
    version: BODY_VERSION,
    artifactSha256: BODY_ARTIFACT_HASH,
    entries: [{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      kind: 'worldbook' as const,
      defaultEnabled: true,
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      kind: 'regex' as const,
      defaultEnabled: true,
    }],
  };
  const indexPackage = {
    packageId: BODY_PACKAGE_ID,
    type: 'dlc' as const,
    availability: 'available' as const,
    publisher: null,
    releases: [{
      version: BODY_VERSION,
      availability: 'available' as const,
      displayName: 'Body intent fixture',
      summary: 'Preserve and restore body fixture',
      tags: ['gameplay'],
      publishedAt: '2026-08-24T00:00:00.000Z',
      contentVersion: 1,
      counts: {
        openingPresets: 0,
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 1,
        characterEntries: 0,
        regexEntries: 1,
        scriptEntries: 0,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      thumbnail: null,
      artifact: document.artifact,
      releaseDocument: {
        pathname: 'packages/body-intent-fixture/release-document.json',
        sha256: BODY_DOCUMENT_HASH,
        byteLength: encoded.byteLength,
        mediaType: 'application/json' as const,
      },
    }],
  };
  return {
    exactRelease,
    hydrated: {
      packageId: BODY_PACKAGE_ID,
      version: BODY_VERSION,
      availability: 'available' as const,
      document,
      canonicalByteLength: encoded.byteLength,
      canonicalBytes: encoded.bytes,
    },
    indexPackage,
  };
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
      displayName: CHARACTER_PACKAGE_DISPLAY_NAME,
      installationOwnership: 'manual',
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

function entityPackageContentState(
  release: ReturnType<typeof entityReleaseFixture>,
  content = 'Character fixture body',
): LocalPreviewPackageContentStateV1 {
  const definition = release.hydrated.document.entries[CHARACTER_ENTRY_ID];
  if (definition?.type !== 'worldbook' && definition?.type !== 'character') {
    throw new TypeError('Expected an entity ReleaseDocument entry');
  }
  const source = { ...definition.content.worldbook, content };
  return createLocalPreviewPackageContentStateV1({
    snapshot: {
      format: 'sillytavern-character-card-json',
      coverage: 'partial',
      raw: {
        data: {
          name: 'Package body fixture',
          character_book: { entries: [source] },
          extensions: { regex_scripts: [] },
        },
      },
      projection: {
        cardName: 'Package body fixture',
        worldbooks: [{
          kind: 'worldbook',
          sourceIndex: 0,
          locator: { sourceId: source.id, sourceName: source.comment },
          enabled: source.enabled,
          diagnostics: [],
        }],
        regexes: [],
      },
      resourceUsage: {
        utf8Bytes: 1,
        jsonDepth: 1,
        jsonNodes: 1,
        maxStringUtf8Bytes: 1,
        worldbookEntries: 1,
        regexEntries: 0,
        localEntries: 1,
      },
    } as unknown as Parameters<
      typeof createLocalPreviewPackageContentStateV1
    >[0]['snapshot'],
    recognition: {
      packageId: CHARACTER_PACKAGE_ID,
      version: CHARACTER_VERSION,
      artifactSha256Prefix: CHARACTER_ARTIFACT_HASH.slice(0, 16),
      artifactSha256: CHARACTER_ARTIFACT_HASH,
      status: 'available',
      analysisMode: 'full',
      entryVerification: 'release-document-required',
      entries: [{
        entryId: CHARACTER_ENTRY_ID,
        sources: [{ kind: 'worldbook', sourceIndex: 0 }],
      }],
      diagnostics: [],
    },
    release: release.hydrated,
  });
}

function fixture(
  addressable = true,
  installation: WorkshopTavernCapturedInstallationSummaryV1 | null = null,
  observation:
    | 'custom'
    | 'custom-generated'
    | 'mixed'
    | 'source'
    | 'generated'
    | 'outdated'
    | 'outdated-edited'
    | 'outdated-upgraded' = 'custom',
  entityRelease: ReturnType<typeof entityReleaseFixture> | null = null,
) {
  const sourceRegexes = Array.from({ length: 8 }, (_, index) => (
    regex(index, `legacy-${index}`)
  ));
  // An outdated card installed the generated form of an earlier Manifest; the
  // current Manifest generates the reviewed form.
  const outdated = observation === 'outdated' || observation === 'outdated-edited';
  const targetRegexes = outdated || observation === 'outdated-upgraded'
    ? sourceRegexes.map((source, index) => ({
        ...source,
        findRegex: workshopCharacterPoolFindRegex(
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[index].slot,
        ),
        replaceString: workshopCharacterPoolReplaceString('5.2.0', index),
      }))
    : Array.from({ length: 8 }, (_, index) => (
        regex(index, `workshop-${index}`)
      ));
  const currentRegexes = outdated
    ? sourceRegexes.map((source, index) => ({
        ...source,
        ...(observation === 'outdated-edited' && index === 0
          ? { trimStrings: ['edited'] }
          : {}),
        replaceString: workshopCharacterPoolSupersededReplaceStrings('5.2.0', index)[0]!,
      }))
    : observation === 'source'
    ? sourceRegexes
    : observation === 'generated' || observation === 'outdated-upgraded'
      ? targetRegexes
      : observation === 'custom-generated'
        ? targetRegexes.map((target, index) => (
            index === 0 ? { ...target, replaceString: 'custom-0' } : target
          ))
      : observation === 'mixed'
        ? sourceRegexes.map((source, index) => (
            index % 2 === 0 ? source : targetRegexes[index]!
          ))
        : sourceRegexes.map((source, index) => (
            index === 0 ? { ...source, replaceString: 'custom-0' } : source
          ));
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
  } as CardManifestDataV1;
  const installedEntityPackage = entityRelease === null
    ? undefined
    : installation?.packages.find(
        ({ packageId }) => packageId === entityRelease.exactRelease.packageId,
      );
  const installedEntityEntry = installedEntityPackage?.entries[0];
  const entityDefinition = entityRelease?.hydrated.document.entries[
    CHARACTER_ENTRY_ID
  ];
  if (
    entityRelease !== null
    && installation !== null
    && (
      installedEntityPackage === undefined
      || installedEntityEntry?.kind === 'regex'
      || entityDefinition === undefined
      || entityDefinition.type === 'regex'
    )
  ) {
    throw new TypeError('Expected an installed entity fixture');
  }
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: 'snapshot_pool_apply_plan',
    cardName: manifest.source.formalName,
    installation,
    componentSelection: null,
    worldbookEntries: installedEntityPackage === undefined
      || installedEntityEntry === undefined
      || (installedEntityEntry.kind !== 'worldbook' && installedEntityEntry.kind !== 'character')
      || (entityDefinition?.type !== 'worldbook' && entityDefinition?.type !== 'character')
      ? []
      : [{
          sourceId: 'managed_entity_name_fixture',
          source: 'managed-additional',
          managed: {
            packageId: installedEntityPackage.packageId,
            version: installedEntityPackage.version,
            artifactSha256: installedEntityPackage.artifactSha256,
            entryId: installedEntityEntry.entryId,
            kind: installedEntityEntry.kind,
          },
          entry: {
            uid: 12,
            ...projectWorkshopDymodWorldbookToTavernV1(
              entityDefinition.content.worldbook,
              formatWorkshopManagedEntryMarkerV1({
                title: entityDefinition.content.displayName,
                packageType: 'dlc',
                packageId: installedEntityPackage.packageId,
                version: installedEntityPackage.version,
                artifactSha256Prefix:
                  installedEntityPackage.artifactSha256.slice(0, 16),
                entryId: installedEntityEntry.entryId,
              }),
              true,
            ),
          },
        }],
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
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const members = sourceEntryIds.map((sourceEntryId, index) => ({
    sourceEntryId,
    generatedEntryId: targetEntryIds[index]!,
    sourceIndex: addressable || index > 0 ? index : null,
    enabled: addressable || index > 0 ? currentRegexes[index]!.enabled : null,
    currentContent: addressable || index > 0
      ? regexContent(currentRegexes[index]!)
      : null,
    contentMatch: !addressable && index === 0
      ? 'unavailable' as const
      : outdated
        ? observation === 'outdated-edited' && index === 0
          ? 'modified' as const
          : 'superseded' as const
      : observation === 'source'
        ? 'source' as const
        : observation === 'generated' || observation === 'outdated-upgraded'
          ? 'generated' as const
          : observation === 'custom-generated'
            ? index === 0 ? 'modified' as const : 'generated' as const
          : observation === 'mixed'
            ? index % 2 === 0 ? 'source' as const : 'generated' as const
            : index === 0 ? 'modified' as const : 'source' as const,
  })) as LocalRegexImplementationGroupBindingV1['members'];
  const group: LocalRegexImplementationGroupBindingV1 = {
    sourceComponentId: SOURCE_COMPONENT_ID,
    generatedComponentId: TARGET_COMPONENT_ID,
    observation: !addressable
      ? { kind: 'unavailable' }
      : observation === 'source'
          ? { kind: 'reviewed', componentId: SOURCE_COMPONENT_ID }
        : observation === 'generated'
          || observation === 'outdated'
          || observation === 'outdated-upgraded'
          ? { kind: 'reviewed', componentId: TARGET_COMPONENT_ID }
          : {
              kind: 'custom',
              componentId: observation === 'custom-generated'
                || observation === 'outdated-edited'
                ? TARGET_COMPONENT_ID
                : SOURCE_COMPONENT_ID,
            },
    members,
  };
  const installedRole = !addressable
    ? null
    : observation === 'generated'
      || observation === 'custom-generated'
      || observation === 'outdated-upgraded'
      || outdated
      ? 'generated' as const
      : 'source' as const;
  const entries = installedRole === null
    ? []
    : sourceEntryIds.map((sourceEntryId, index) => ({
        entryId: installedRole === 'source' ? sourceEntryId : targetEntryIds[index]!,
        kind: 'regex' as const,
        status: members[index]!.contentMatch === 'superseded'
          ? 'outdated' as const
          : members[index]!.contentMatch !== installedRole
            ? 'modified' as const
            : 'exact' as const,
        sourceIndex: members[index]!.sourceIndex!,
        enabled: currentRegexes[index]!.enabled,
        implementation: {
          sourceComponentId: SOURCE_COMPONENT_ID,
          generatedComponentId: TARGET_COMPONENT_ID,
          role: installedRole,
          peerEntryId: installedRole === 'source'
            ? targetEntryIds[index]!
            : sourceEntryId,
        },
        diagnostics: members[index]!.contentMatch !== installedRole
          && members[index]!.contentMatch !== 'superseded'
          ? [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const }]
          : [],
      }));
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
  const recognition: InstalledPackageRecognitionV1 =
    installedEntityPackage === undefined || installedEntityEntry === undefined
      ? { markerCount: 0, releases: [] }
      : {
          markerCount: 1,
          releases: [{
            packageId: installedEntityPackage.packageId,
            version: installedEntityPackage.version,
            artifactSha256Prefix:
              installedEntityPackage.artifactSha256.slice(0, 16),
            artifactSha256: installedEntityPackage.artifactSha256,
            status: 'available',
            analysisMode: 'full',
            entryVerification: 'release-document-required',
            entries: [{
              entryId: installedEntityEntry.entryId,
              sources: [{ kind: 'worldbook', sourceIndex: 0 }],
            }],
            diagnostics: [],
          }],
        };
  const closure: HydratedReleaseDocumentClosureV1 = entityRelease === null
    ? completeClosure()
    : {
        ...completeClosure(),
        releases: [entityRelease.hydrated],
        usage: {
          releases: 1,
          releaseDocumentBytes: entityRelease.hydrated.canonicalBytes.byteLength,
          entries: 1,
        },
      };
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

function actionPorts(targetComponentId: string = TARGET_COMPONENT_ID) {
  return {
    resolver: {
      resolve: async () => ({
        status: 'resolved' as const,
        components: [{
          componentId: targetComponentId,
          version: '5.2.0',
        }],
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
  input: Readonly<{
    snapshot: LocalSnapshotV1;
    manifest: CardManifestDataV1;
    binding: LocalCardManifestBindingV1;
    recognition: InstalledPackageRecognitionV1;
    closure: HydratedReleaseDocumentClosureV1;
  }>,
  proposal: LocalPreviewProposalStateV1,
) {
  return {
    mode: 'proposal' as const,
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
      schemaVersion: RegistryIndexSchemaVersion,
      openingDirectory: null,
      cardManifests: [input.manifest],
      packages: [],
    },
    binding: input.binding,
    snapshot: input.snapshot,
    recognition: input.recognition,
    proposal,
    evidenceClosure: input.closure,
    packageContent: new Map<string, LocalPreviewPackageContentStateV1>(),
  };
}

async function entityPlanInput(
  kind: 'worldbook' | 'character',
  installation: WorkshopTavernCapturedInstallationSummaryV1 | null,
  withScript = false,
) {
  const release = entityReleaseFixture(kind, withScript);
  const input = fixture(true, installation, 'source', release);
  const withTarget = await executeLocalPreviewProposalActionV1(
    createLocalPreviewProposalStateV1(input.actual),
    {
      actionId: 'select-workshop-for-entity-package',
      action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
      resolver: {
        resolve: async () => ({
          status: 'resolved' as const,
          components: [{
            componentId: TARGET_COMPONENT_ID,
            version: '5.2.0',
          }],
          packages: installation === null ? [] : [{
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
          releases: installation === null ? [] : [release.exactRelease],
        }),
      },
    },
  );
  const proposal = installation === null
    ? await executeLocalPreviewProposalActionV1(withTarget, {
        actionId: 'select-entity-release',
        action: { kind: 'select-exact-release', release: release.exactRelease },
        resolver: {
          resolve: async () => ({
            status: 'resolved' as const,
            components: [{
              componentId: TARGET_COMPONENT_ID,
              version: '5.2.0',
            }],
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
      })
    : withTarget;
  const closure: HydratedReleaseDocumentClosureV1 = {
    ...completeClosure(),
    releases: [release.hydrated],
    usage: {
      releases: 1,
      releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
      entries: 1,
    },
  };
  const base = planInput(input, proposal);
  const draftInput: Parameters<typeof createWorkshopTavernApplyPlanDraft>[0] = {
    ...base,
    index: {
      ...base.index,
      packages: [release.indexPackage],
    } as RegistryIndex,
    evidenceClosure: closure,
  };
  return {
    release,
    input: draftInput,
  };
}

function bodyEntryMarker(entryId: string): string {
  return formatWorkshopManagedEntryMarkerV1({
    title: 'Body intent fixture',
    packageType: 'dlc',
    packageId: BODY_PACKAGE_ID,
    version: BODY_VERSION,
    artifactSha256Prefix: BODY_ARTIFACT_HASH.slice(0, 16),
    entryId,
  });
}

function bodyPlanScenario(
  missingEntries: readonly string[] = [],
  // Splits the Regex entry: the Ledger records this absent ID while the
  // physical Regex keeps its marker, with a signed or locally edited body,
  // optionally under another name or recorded by another Ledger package.
  unrecordedRegex: Readonly<{
    ledgerRegexId: string;
    signedBody: boolean;
    scriptName?: string;
    ownedByAnotherPackage?: boolean;
  }> | null = null,
  ledgerReleaseDocumentSha256 = BODY_DOCUMENT_HASH,
) {
  const release = bodyReleaseFixture();
  const base = fixture(true, null, 'source');
  const worldbookDefinition = release.hydrated.document.entries[
    BODY_WORLDBOOK_ENTRY_ID
  ];
  const regexDefinition = release.hydrated.document.entries[BODY_REGEX_ENTRY_ID];
  if (
    worldbookDefinition?.type !== 'worldbook'
    || regexDefinition?.type !== 'regex'
  ) {
    throw new TypeError('Expected Worldbook and Regex body fixtures');
  }
  const currentWorldbook = {
    ...worldbookDefinition.content.worldbook,
    content: 'Locally modified Worldbook body',
  };
  const currentRegex = unrecordedRegex?.signedBody
    ? regexDefinition.content
    : { ...regexDefinition.content, replaceString: 'Locally modified Regex body' };
  const captured = {
    snapshotId: 'snapshot_body_intent_plan',
    cardName: base.manifest.source.formalName,
    installation: {
      installationId: '01890d57-02d8-4cc1-98a1-123456789399',
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      planHash: '5'.repeat(64),
      packages: [{
        packageId: BODY_PACKAGE_ID,
        displayName: release.hydrated.document.package.displayName,
        installationOwnership: 'manual',
        version: BODY_VERSION,
        artifactSha256: BODY_ARTIFACT_HASH,
        releaseDocumentSha256: ledgerReleaseDocumentSha256,
        entries: [{
          entryId: BODY_WORLDBOOK_ENTRY_ID,
          kind: 'worldbook',
          displayName: worldbookDefinition.content.displayName,
          images: [],
        }, {
          entryId: BODY_REGEX_ENTRY_ID,
          kind: 'regex',
          regexId: unrecordedRegex?.ledgerRegexId ?? BODY_REGEX_ID,
        }],
      }, ...(unrecordedRegex?.ownedByAnotherPackage
        ? [{
            packageId: 'dlc:daoyuan.regex_owner_fixture',
            displayName: 'Regex owner fixture',
            installationOwnership: 'manual',
            version: '1.0.0',
            artifactSha256: '6'.repeat(64),
            releaseDocumentSha256: '8'.repeat(64),
            entries: [{
              entryId: BODY_REGEX_ENTRY_ID,
              kind: 'regex',
              regexId: BODY_REGEX_ID,
            }],
          }]
        : [])],
    },
    componentSelection: null,
    worldbookEntries: [{
      sourceId: 'managed_worldbook_body_intent',
      source: 'managed-additional',
      managed: {
        packageId: BODY_PACKAGE_ID,
        version: BODY_VERSION,
        artifactSha256: BODY_ARTIFACT_HASH,
        entryId: BODY_WORLDBOOK_ENTRY_ID,
        kind: 'worldbook',
      },
      entry: {
        uid: 73,
        ...projectWorkshopDymodWorldbookToTavernV1(
          currentWorldbook,
          bodyEntryMarker(BODY_WORLDBOOK_ENTRY_ID),
          true,
        ),
      },
    }],
    regexes: [...base.currentRegexes.map((current, index) => ({
      sourceId: `regex-source-${index + 1}`,
      managed: null,
      regex: current,
    })), {
      sourceId: 'managed_regex_body_intent',
      managed: unrecordedRegex !== null ? null : {
        packageId: BODY_PACKAGE_ID,
        version: BODY_VERSION,
        artifactSha256: BODY_ARTIFACT_HASH,
        entryId: BODY_REGEX_ENTRY_ID,
        kind: 'regex',
        regexId: BODY_REGEX_ID,
      },
      regex: projectWorkshopDymodRegexToTavernV1(
        currentRegex,
        unrecordedRegex?.scriptName ?? bodyEntryMarker(BODY_REGEX_ENTRY_ID),
        BODY_REGEX_ID,
        true,
      ),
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
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  } as const;
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    ...captured,
    worldbookEntries: captured.worldbookEntries.filter(({ managed }) => (
      managed === null || !missingEntries.includes(managed.entryId)
    )),
    regexes: captured.regexes.filter(({ managed }) => (
      managed === null || !missingEntries.includes(managed.entryId)
    )),
    diagnostics: missingEntries.length > 0 || unrecordedRegex !== null
      ? [{ code: 'installation-recovery-required' }]
      : [],
  });
  const recognitionRelease = {
    packageId: BODY_PACKAGE_ID,
    version: BODY_VERSION,
    artifactSha256Prefix: BODY_ARTIFACT_HASH.slice(0, 16),
    artifactSha256: BODY_ARTIFACT_HASH,
    status: 'available',
    analysisMode: 'full',
    entryVerification: 'release-document-required',
    entries: [{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      sources: [{ kind: 'worldbook', sourceIndex: 0 }],
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      sources: [{
        kind: 'regex',
        sourceIndex: base.currentRegexes.length,
      }],
    }],
    diagnostics: [],
  } as const;
  const physicalRelease = {
    ...recognitionRelease,
    entries: recognitionRelease.entries.filter(({ entryId }) => !missingEntries.includes(entryId)),
  };
  const recognition: InstalledPackageRecognitionV1 = {
    markerCount: physicalRelease.entries.length,
    releases: physicalRelease.entries.length === 0 ? [] : [physicalRelease],
  };
  const closure: HydratedReleaseDocumentClosureV1 = {
    ...completeClosure(),
    releases: [release.hydrated],
    usage: {
      releases: 1,
      releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
      entries: 2,
    },
  };
  const binding: LocalCardManifestBindingV1 = {
    ...base.binding,
    coverage: snapshot.coverage,
  };
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  const proposal = missingEntries.length > 0 || unrecordedRegex !== null
    ? createLocalPreviewProposalStateV1(actual)
    : applyLocalPreviewDirectSwitchActionV1(
    createLocalPreviewProposalStateV1(actual),
    {
      actionId: 'toggle-package-entry-with-modified-bodies',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: BODY_PACKAGE_ID },
        entryId: BODY_WORLDBOOK_ENTRY_ID,
        enabled: false,
      },
    },
  );
  const packageProposal = proposal.packages.find(({ id }) => id === BODY_PACKAGE_ID);
  if (packageProposal === undefined) {
    throw new TypeError('Expected installed body package proposal');
  }
  const packageContent = synchronizeLocalPreviewPackageContentSwitchesV1(
    createLocalPreviewPackageContentStateV1({
      snapshot,
      recognition: physicalRelease,
      release: release.hydrated,
    }),
    packageProposal.entries.map(({ entryId, enabled }) => ({ entryId, enabled })),
  );
  const input = planInput({
    snapshot,
    manifest: base.manifest,
    binding,
    recognition,
    closure,
  }, proposal);
  const draftInput: Parameters<typeof createWorkshopTavernApplyPlanDraft>[0] = {
    ...input,
    index: {
      ...input.index,
      packages: [release.indexPackage],
    } as RegistryIndex,
    evidenceClosure: closure,
  };
  return {
    release,
    packageContent,
    input: draftInput,
  };
}

// One Regex or Worldbook entry of the body fixture release sits under its
// marker in the captured Tavern while the Ledger records only another
// package, so the release is an unmanaged marker source.
function unmanagedMarkerSourceScenario(
  kind: 'regex' | 'worldbook',
  variant: 'exact' | 'edited' | 'retitled',
) {
  const release = bodyReleaseFixture();
  const base = fixture(true, null, 'source');
  const worldbookDefinition = release.hydrated.document.entries[
    BODY_WORLDBOOK_ENTRY_ID
  ];
  const regexDefinition = release.hydrated.document.entries[BODY_REGEX_ENTRY_ID];
  if (
    worldbookDefinition?.type !== 'worldbook'
    || regexDefinition?.type !== 'regex'
  ) {
    throw new TypeError('Expected Worldbook and Regex marker fixtures');
  }
  const entryId = kind === 'regex' ? BODY_REGEX_ENTRY_ID : BODY_WORLDBOOK_ENTRY_ID;
  const edited = variant === 'edited';
  const marker = variant === 'retitled'
    ? bodyEntryMarker(entryId).replace('[Body intent fixture]', '[Edited title]')
    : bodyEntryMarker(entryId);
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: `snapshot_unmanaged_marker_${kind}`,
    cardName: base.manifest.source.formalName,
    installation: {
      installationId: '01890d57-02d8-4cc1-98a1-123456789399',
      revision: 1,
      registry: {
        trustDomain: 'preview',
        generation: '1',
        indexSha256: 'a'.repeat(64),
      },
      planHash: '5'.repeat(64),
      packages: [{
        packageId: 'dlc:daoyuan.ledger_only_fixture',
        displayName: 'Ledger only fixture',
        installationOwnership: 'manual',
        version: '1.0.0',
        artifactSha256: '6'.repeat(64),
        releaseDocumentSha256: '8'.repeat(64),
        entries: [{
          entryId: 'entry_018f0000-0000-7000-8000-000000000399',
          kind: 'worldbook',
          displayName: 'Ledger only Worldbook',
          images: [],
        }],
      }],
    },
    componentSelection: null,
    worldbookEntries: kind === 'worldbook'
      ? [{
          sourceId: 'unmanaged_marker_worldbook',
          source: 'managed-additional',
          managed: null,
          entry: {
            uid: 73,
            ...projectWorkshopDymodWorldbookToTavernV1(
              edited
                ? {
                    ...worldbookDefinition.content.worldbook,
                    content: 'Locally modified Worldbook body',
                  }
                : worldbookDefinition.content.worldbook,
              marker,
              true,
            ),
          },
        }]
      : [],
    regexes: [...base.currentRegexes.map((current, index) => ({
      sourceId: `regex-source-${index + 1}`,
      managed: null,
      regex: current,
    })), ...(kind === 'regex'
      ? [{
          sourceId: 'unmanaged_marker_regex',
          managed: null,
          regex: projectWorkshopDymodRegexToTavernV1(
            edited
              ? { ...regexDefinition.content, replaceString: 'Locally modified Regex body' }
              : regexDefinition.content,
            marker,
            BODY_REGEX_ID,
            true,
          ),
        }]
      : [])],
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const recognition: InstalledPackageRecognitionV1 = {
    markerCount: 1,
    releases: [{
      packageId: BODY_PACKAGE_ID,
      version: BODY_VERSION,
      artifactSha256Prefix: BODY_ARTIFACT_HASH.slice(0, 16),
      artifactSha256: BODY_ARTIFACT_HASH,
      status: 'available',
      analysisMode: 'full',
      entryVerification: 'release-document-required',
      entries: [{
        entryId,
        sources: [{
          kind,
          sourceIndex: kind === 'regex' ? base.currentRegexes.length : 0,
        }],
      }],
      diagnostics: [],
    }],
  };
  return {
    entryId,
    input: {
      index: { packages: [release.indexPackage] } as unknown as RegistryIndex,
      snapshot,
      recognition,
      evidenceClosure: {
        ...completeClosure(),
        releases: [release.hydrated],
        usage: {
          releases: 1,
          releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
          entries: 2,
        },
      },
    },
  };
}

async function unmanagedRegexRemovalScenario() {
  const sourceRelease = bodyReleaseFixture();
  const regexDefinition = sourceRelease.hydrated.document.entries[
    BODY_REGEX_ENTRY_ID
  ];
  if (regexDefinition?.type !== 'regex') {
    throw new TypeError('Expected Regex removal fixture');
  }
  const document = releaseDocumentWireSchemaV3.parse({
    ...sourceRelease.hydrated.document,
    entries: { [BODY_REGEX_ENTRY_ID]: regexDefinition },
    ordering: {
      ...sourceRelease.hydrated.document.ordering,
      worldbookOrder: [],
      regexOrder: [BODY_REGEX_ENTRY_ID],
    },
  });
  const encoded = encodeRegistryCanonicalJson(
    releaseDocumentWireSchemaV3,
    document,
  );
  const release = {
    hydrated: {
      ...sourceRelease.hydrated,
      document,
      canonicalByteLength: encoded.byteLength,
      canonicalBytes: encoded.bytes,
    },
    indexPackage: {
      ...sourceRelease.indexPackage,
      releases: sourceRelease.indexPackage.releases.map((candidate) => ({
        ...candidate,
        counts: {
          ...candidate.counts,
          worldbookEntries: 0,
          regexEntries: 1,
        },
        releaseDocument: {
          ...candidate.releaseDocument,
          byteLength: encoded.byteLength,
        },
      })),
    },
  };
  const base = fixture(true, null, 'source');
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: 'snapshot_unmanaged_regex_removal',
    cardName: base.manifest.source.formalName,
    installation: null,
    componentSelection: null,
    worldbookEntries: [],
    regexes: [...base.currentRegexes.map((current, index) => ({
      sourceId: `regex-source-${index + 1}`,
      managed: null,
      regex: current,
    })), {
      sourceId: 'unmanaged_regex_body_intent',
      managed: null,
      regex: projectWorkshopDymodRegexToTavernV1(
        regexDefinition.content,
        bodyEntryMarker(BODY_REGEX_ENTRY_ID),
        BODY_REGEX_ID,
        true,
      ),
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
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const recognition: InstalledPackageRecognitionV1 = {
    markerCount: 1,
    releases: [{
      packageId: BODY_PACKAGE_ID,
      version: BODY_VERSION,
      artifactSha256Prefix: BODY_ARTIFACT_HASH.slice(0, 16),
      artifactSha256: BODY_ARTIFACT_HASH,
      status: 'available',
      analysisMode: 'full',
      entryVerification: 'release-document-required',
      entries: [{
        entryId: BODY_REGEX_ENTRY_ID,
        sources: [{
          kind: 'regex',
          sourceIndex: base.currentRegexes.length,
        }],
      }],
      diagnostics: [],
    }],
  };
  const closure: HydratedReleaseDocumentClosureV1 = {
    ...completeClosure(),
    releases: [release.hydrated],
    usage: {
      releases: 1,
      releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
      entries: 1,
    },
  };
  const binding: LocalCardManifestBindingV1 = {
    ...base.binding,
    coverage: snapshot.coverage,
  };
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  const proposal = await executeLocalPreviewProposalActionV1(
    createLocalPreviewProposalStateV1(actual),
    {
      actionId: 'remove-unmanaged-regex-package',
      action: { kind: 'remove-package', packageId: BODY_PACKAGE_ID },
      ...actionPorts(SOURCE_COMPONENT_ID),
    },
  );
  const input = planInput({
    snapshot,
    manifest: base.manifest,
    binding,
    recognition,
    closure,
  }, proposal);
  return {
    input: {
      ...input,
      index: {
        ...input.index,
        packages: [release.indexPackage],
      } as RegistryIndex,
      evidenceClosure: closure,
    },
  };
}

describe('Workshop Tavern built-in Regex replacement plan', () => {
  it('applies an unrelated package while leaving ambiguous optional entries and an unavailable Regex group untouched', async () => {
    const release = entityReleaseFixture('worldbook');
    const base = fixture(false, null, 'source', release);
    if (base.binding.status !== 'exact') throw new TypeError('Expected exact fixture');
    const componentId = 'daoyuan.optional_lore';
    const entryId = 'daoyuan.worldbook.optional_lore';
    const binding: LocalCardManifestBindingV1 = {
      ...base.binding,
      manifest: {
        ...base.manifest,
        components: [...base.manifest.components, {
          id: componentId,
          displayName: 'Optional lore',
          description: '',
          required: false,
          memberEntryIds: [entryId],
          dependencies: {},
          conflicts: {},
        }],
        entries: [...base.manifest.entries, {
          entryId,
          kind: 'worldbook',
          provenance: 'source-backed',
          defaultEnabled: false,
          sourceBinding: {
            sourceType: 'worldbook',
            sourceId: 42,
            sourceName: 'Optional lore',
            contentHash: `sha256:${'f'.repeat(64)}`,
          },
        }],
      },
      entries: [...base.binding.entries, {
        entryId,
        kind: 'worldbook',
        status: 'ambiguous',
        sourceIndex: null,
        enabled: null,
        diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' }],
      }],
    };
    const actual = createLocalPreviewActualStateV1({
      ...base,
      binding,
    });
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual),
      {
        actionId: 'install-with-unrelated-unavailable-builtins',
        action: { kind: 'select-exact-release', release: release.exactRelease },
        resolver: {
          resolve: async () => ({
            status: 'resolved',
            components: [],
            packages: [{
              packageId: CHARACTER_PACKAGE_ID,
              packageType: 'dlc',
              version: CHARACTER_VERSION,
              artifactSha256: CHARACTER_ARTIFACT_HASH,
            }],
            diagnosticCodes: [],
          }),
        },
        releaseDefaults: {
          hydrate: async () => ({ status: 'complete', releases: [release.exactRelease] }),
        },
      },
    );

    expect(evaluateLocalPreviewVerdictV1({
      state: proposal,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({ status: 'verdict', verdict: 'valid-with-warnings' });
    const input = planInput({ ...base, binding, manifest: binding.manifest }, proposal);
    const result = createWorkshopTavernApplyPlanDraft({
      ...input,
      index: { ...input.index, packages: [release.indexPackage] } as RegistryIndex,
      packageContent: new Map([[
        `${CHARACTER_PACKAGE_ID}\u0000${CHARACTER_VERSION}`,
        entityPackageContentState(release),
      ]]),
    });
    expect(result.plan.target.packages).toEqual([expect.objectContaining({
      release: expect.objectContaining({ packageId: CHARACTER_PACKAGE_ID }),
      entries: [expect.objectContaining({ entryId: CHARACTER_ENTRY_ID, enabled: true })],
    })]);
    expect(result.plan.source.cardRegexes).toEqual([]);
    expect(result.plan.target.cardRegexes).toEqual([]);
    expect(result.plan.source.primaryWorldbooks).toEqual([]);
    expect(result.plan.target.primaryWorldbooks).toEqual([]);

    for (const required of [false, true]) {
      const unavailableActual = createLocalPreviewActualStateV1({
        ...base,
        binding: {
          ...binding,
          manifest: {
            ...binding.manifest,
            components: binding.manifest.components.map((component) => (
              component.id === componentId ? { ...component, required } : component
            )),
          },
        },
        snapshot: {
          ...base.snapshot,
          tavern: {
            ...base.snapshot.tavern!,
            componentSelection: {
              kind: 'component-selection',
              installationId: '01890d57-02d8-4cc1-98a1-123456789998',
              revision: 1,
              planHash: 'e'.repeat(64),
              coreVersion: binding.coreVersion,
              cardManifestHash: binding.cardManifestHash,
              selectedComponentIds: required ? [] : [componentId],
            },
          },
        },
      });
      const retainedProposal = createLocalPreviewProposalStateV1(unavailableActual);
      expect(evaluateLocalPreviewVerdictV1({
        state: retainedProposal,
        phase: 'complete',
        closureComplete: true,
      })).toMatchObject({ status: 'verdict', verdict: 'invalid' });
      expect(() => createWorkshopTavernApplyPlanDraft({ ...input, proposal: retainedProposal }))
        .toThrow(expect.objectContaining({ reason: 'card-recognition-invalid' }));
      const omitted = { ...retainedProposal, components: retainedProposal.components.filter(({ id }) => id !== componentId) };
      expect(() => createWorkshopTavernApplyPlanDraft({ ...input, proposal: omitted }))
        .toThrow(expect.objectContaining({ reason: 'card-recognition-invalid' }));
    }
  });

  it('rejects omission of an available Regex implementation instead of leaving it active', () => {
    const input = fixture(true, null, 'source');
    const baseline = createLocalPreviewProposalStateV1(input.actual);
    expect(() => createWorkshopTavernApplyPlanDraft(planInput(input, {
      ...baseline,
      components: [],
    }))).toThrow(expect.objectContaining({ reason: 'builtin-regex-change-invalid' }));
  });

  it('keeps one locally modified source carrier until Workshop is selected', async () => {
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
    expect(baseline.components.filter(({ implementation }) => implementation != null))
      .toEqual([expect.objectContaining({
        id: SOURCE_COMPONENT_ID,
        implementation: expect.objectContaining({
          observation: { kind: 'custom', componentId: SOURCE_COMPONENT_ID },
        }),
      })]);
    const proposal = await executeLocalPreviewProposalActionV1(baseline, {
      actionId: 'replace-custom-character-pools',
      action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
      ...actionPorts(),
    });
    expect(proposal.components.filter(({ implementation }) => implementation != null))
      .toEqual([expect.objectContaining({ id: TARGET_COMPONENT_ID })]);

    const plan = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan;
    expect(plan.source.cardRegexes).toHaveLength(8);
    expect(plan.target.cardRegexes).toHaveLength(8);
    expect(plan.source.cardRegexes.every(({ componentId }) => (
      componentId === SOURCE_COMPONENT_ID
    ))).toBe(true);
    expect(plan.target.cardRegexes.every(({ componentId }) => (
      componentId === TARGET_COMPONENT_ID
    ))).toBe(true);
    expect(plan.source.cardRegexes.map(({ content }) => content)).toEqual(
      input.currentRegexes.map(regexContent),
    );
    expect(plan.target.cardRegexes.map(({ content }) => content)).toEqual(
      input.targetRegexes.map(regexContent),
    );
  });

  it.each([
    ['custom', SOURCE_COMPONENT_ID, 'sourceEntryId'],
    ['custom-generated', TARGET_COMPONENT_ID, 'generatedEntryId'],
  ] as const)(
    'preserves %s bodies for an enabled-only member change',
    (observation, componentId, entryIdKey) => {
      const input = fixture(true, null, observation);
      const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
      const entryId = member[entryIdKey];
      const initialEnabled = input.currentRegexes[0]!.enabled;
      const proposal = applyLocalPreviewDirectSwitchActionV1(
        createLocalPreviewProposalStateV1(input.actual),
        {
          actionId: 'toggle-custom-character-pool',
          action: {
            kind: 'set-entry-enabled',
            owner: { kind: 'component', id: componentId },
            entryId,
            enabled: !initialEnabled,
          },
        },
      );

      const plan = createWorkshopTavernApplyPlanDraft(
        planInput(input, proposal),
      ).plan;
      expect(plan.source.cardRegexes).toEqual([expect.objectContaining({
        entryId,
        enabled: initialEnabled,
        content: regexContent(input.currentRegexes[0]!),
        componentId: null,
      })]);
      expect(plan.target.cardRegexes).toEqual([expect.objectContaining({
        entryId,
        enabled: !initialEnabled,
        content: regexContent(input.currentRegexes[0]!),
        componentId: null,
      })]);
    },
  );

  it('keeps all mixed members in one reviewed replacement CAS', async () => {
    const input = fixture(true, null, 'mixed');
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'replace-mixed-character-pools',
        action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
        ...actionPorts(),
      },
    );

    const plan = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan;
    expect(plan.source.cardRegexes).toHaveLength(8);
    expect(plan.target.cardRegexes).toHaveLength(8);
    expect(plan.source.cardRegexes.filter((source) => (
      plan.target.cardRegexes.find(({ sourceId }) => sourceId === source.sourceId)
        ?.content.replaceString === source.content.replaceString
    ))).toHaveLength(4);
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
          action: { kind: 'select-component', componentId: targetComponentId },
          ...actionPorts(targetComponentId),
        },
      );

      const plan = createWorkshopTavernApplyPlanDraft(
        planInput(input, proposal),
      ).plan;
      const source = plan.source.cardRegexes;
      const target = plan.target.cardRegexes;

      expect(source).toHaveLength(8);
      expect(target).toHaveLength(8);
      expect(source.every((entry) => (
        entry.componentId === sourceComponentId
        && entry.enabled === target.find(
          ({ sourceId }) => sourceId === entry.sourceId,
        )?.enabled
      ))).toBe(true);
      expect(target.every(({ componentId }) => (
        componentId === targetComponentId
      ))).toBe(true);
      expect(source.map(({ enabled }) => enabled)).toEqual(
        input.currentRegexes.map(({ enabled }) => enabled),
      );
      expect(target.map(({ enabled }) => enabled)).toEqual(
        input.currentRegexes.map(({ enabled }) => enabled),
      );
      if (selection === 'source') {
        expect(source.map(({ entryId }, index) => ({
          sourceEntryId: entryId,
          targetEntryId: target[index]?.entryId,
        }))).toEqual(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
          ({ sourceEntryId, generatedEntryId }) => ({
            sourceEntryId,
            targetEntryId: generatedEntryId,
          }),
        ));
        expect(source.map(({ sourceId }) => sourceId)).toEqual(
          Array.from({ length: 8 }, (_, index) => `regex-source-${index + 1}`),
        );
        expect(source.map(({ content }) => content)).toEqual(
          input.currentRegexes.map(regexContent),
        );
        expect(target.map(({ content }) => content)).toEqual(
          input.targetRegexes.map(regexContent),
        );
      }
    },
  );

  it.each(['source', 'generated'] as const)(
    'plans a runtime switch for the selected %s implementation',
    (selection) => {
      const input = fixture(true, null, selection);
      const componentId = selection === 'source'
        ? SOURCE_COMPONENT_ID
        : TARGET_COMPONENT_ID;
      const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
      const entryId = selection === 'source'
        ? member.sourceEntryId
        : member.generatedEntryId;
      const initialEnabled = input.currentRegexes[0]!.enabled;
      const proposal = applyLocalPreviewDirectSwitchActionV1(
        createLocalPreviewProposalStateV1(input.actual),
        {
          actionId: `toggle-installed-${selection}-implementation`,
          action: {
            kind: 'set-entry-enabled',
            owner: { kind: 'component', id: componentId },
            entryId,
            enabled: !initialEnabled,
          },
        },
      );

      const plan = createWorkshopTavernApplyPlanDraft(
        planInput(input, proposal),
      ).plan;
      expect(plan.source.cardRegexes).toEqual([expect.objectContaining({
        entryId,
        enabled: initialEnabled,
        componentId: null,
      })]);
      expect(plan.target.cardRegexes).toEqual([expect.objectContaining({
        entryId,
        enabled: !initialEnabled,
        componentId: null,
      })]);
    },
  );

  it('combines an implementation replacement and proposed runtime switches', async () => {
    const input = fixture(true, null, 'source');
    const installed = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'install-workshop-before-runtime-switch',
        action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
        ...actionPorts(),
      },
    );
    const targetEntryId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT
      .members[0].generatedEntryId;
    const targetEnabled = !input.currentRegexes[0]!.enabled;
    const proposal = applyLocalPreviewDirectSwitchActionV1(installed, {
      actionId: 'toggle-replacement-runtime-switch',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: TARGET_COMPONENT_ID },
        entryId: targetEntryId,
        enabled: targetEnabled,
      },
    });

    const plan = createWorkshopTavernApplyPlanDraft(
      planInput(input, proposal),
    ).plan;

    expect(plan.source.cardRegexes).toHaveLength(8);
    expect(plan.target.cardRegexes).toHaveLength(8);
    expect(plan.source.cardRegexes[0]).toMatchObject({
      componentId: SOURCE_COMPONENT_ID,
    });
    expect(plan.target.cardRegexes[0]).toMatchObject({
      entryId: targetEntryId,
      enabled: targetEnabled,
      componentId: TARGET_COMPONENT_ID,
    });
  });

  it('upgrades outdated reviewed Workshop bodies on an apply that keeps Workshop', () => {
    const input = fixture(true, null, 'outdated');
    const plan = createWorkshopTavernApplyPlanDraft(
      planInput(input, createLocalPreviewProposalStateV1(input.actual)),
    ).plan;
    const generatedEntryIds = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
      ({ generatedEntryId }) => generatedEntryId,
    );

    expect(plan.source.cardRegexes.map(({ entryId, componentId, enabled, content }) => ({
      entryId, componentId, enabled, content,
    }))).toEqual(input.currentRegexes.map((current, index) => ({
      entryId: generatedEntryIds[index],
      componentId: TARGET_COMPONENT_ID,
      enabled: current.enabled,
      content: regexContent(current),
    })));
    expect(plan.target.cardRegexes.map(({ entryId, componentId, enabled, content }) => ({
      entryId, componentId, enabled, content,
    }))).toEqual(input.targetRegexes.map((target, index) => ({
      entryId: generatedEntryIds[index],
      componentId: TARGET_COMPONENT_ID,
      enabled: input.currentRegexes[index]!.enabled,
      content: regexContent(target),
    })));
    // Only the frame version that admits the upgrade carries it.
    expect(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId: 'channel_0123456789',
      sessionNonce: 'session_0123456789',
      actionId: 'action_prepare_upgrade',
      type: 'prepare-apply',
      plan,
      registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) },
      artifacts: [],
    }).schemaVersion).toBe(2);
  });

  it('carries a proposed switch together with the upgrade of the same member', () => {
    const input = fixture(true, null, 'outdated');
    const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0];
    const initialEnabled = input.currentRegexes[0]!.enabled;
    const proposal = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'toggle-outdated-character-pool',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: TARGET_COMPONENT_ID },
          entryId: member.generatedEntryId,
          enabled: !initialEnabled,
        },
      },
    );

    const plan = createWorkshopTavernApplyPlanDraft(planInput(input, proposal)).plan;
    expect(plan.target.cardRegexes).toHaveLength(8);
    expect(plan.target.cardRegexes[0]).toMatchObject({
      entryId: member.generatedEntryId,
      componentId: TARGET_COMPONENT_ID,
      enabled: !initialEnabled,
      content: regexContent(input.targetRegexes[0]!),
    });
  });

  it('leaves a user-edited body untouched while upgrading its outdated peers', () => {
    const input = fixture(true, null, 'outdated-edited');
    const plan = createWorkshopTavernApplyPlanDraft(
      planInput(input, createLocalPreviewProposalStateV1(input.actual)),
    ).plan;

    expect(plan.source.cardRegexes.map(({ sourceId }) => sourceId)).toEqual(
      Array.from({ length: 7 }, (_, index) => `regex-source-${index + 2}`),
    );
    expect(plan.target.cardRegexes.map(({ content }) => content)).toEqual(
      input.targetRegexes.slice(1).map(regexContent),
    );
  });

  it.each(['outdated-upgraded', 'source'] as const)(
    'plans no Regex write for %s bodies without a proposed change',
    (observation) => {
      const input = fixture(true, null, observation);
      const plan = createWorkshopTavernApplyPlanDraft(
        planInput(input, createLocalPreviewProposalStateV1(input.actual)),
      ).plan;

      expect(plan.source.cardRegexes).toEqual([]);
      expect(plan.target.cardRegexes).toEqual([]);
    },
  );

  it('switches outdated Workshop bodies to the authored Legacy bodies, never to an upgrade', async () => {
    const input = fixture(true, null, 'outdated');
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'switch-outdated-to-legacy',
        action: { kind: 'select-component', componentId: SOURCE_COMPONENT_ID },
        ...actionPorts(SOURCE_COMPONENT_ID),
      },
    );

    const plan = createWorkshopTavernApplyPlanDraft(planInput(input, proposal)).plan;
    expect(plan.target.cardRegexes.map(({ componentId, content }) => ({
      componentId, content,
    }))).toEqual(input.currentRegexes.map((_, index) => ({
      componentId: SOURCE_COMPONENT_ID,
      content: regexContent(regex(index, `legacy-${index}`)),
    })));
  });

  it('does not allow a missing or ambiguous locator group to become a target', async () => {
    const input = fixture(false);

    await expect(executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'reject-unlocated-character-pools',
        action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
        ...actionPorts(),
      },
    )).rejects.toMatchObject({ code: 'NODE_NOT_EDITABLE' });
  });

  it('preserves the original schema error when the final Worker reply is invalid', () => {
    const input = fixture(true, null, 'source');
    const proposal = createLocalPreviewProposalStateV1(input.actual);
    expect(() => createWorkshopTavernApplyPlanDraft({
      ...planInput(input, proposal), requestId: '',
    })).toThrow(expect.objectContaining({
      reason: 'plan-contract-invalid', cause: expect.objectContaining({ name: 'ZodError' }),
    }));
  });

  it('rejects a forged implementation group at the plan boundary', async () => {
    const input = fixture(true, null, 'source');
    const proposal = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'select-workshop-before-forged-plan',
        action: { kind: 'select-component', componentId: TARGET_COMPONENT_ID },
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
      const scenario = await entityPlanInput(kind, installation);
      const result = createWorkshopTavernApplyPlanDraft({
        ...scenario.input,
        packageContent: installation === null
          ? new Map()
          : new Map([[
              `${CHARACTER_PACKAGE_ID}\u0000${CHARACTER_VERSION}`,
              entityPackageContentState(scenario.release),
            ]]),
      });

      expect(result.plan.target.packages[0]?.entries).toEqual([{
        entryId: CHARACTER_ENTRY_ID,
        kind,
        enabled: true,
        body: {
          mode: installation === null ? 'restore-signed' : 'preserve-current',
        },
      }]);
      expect(result.plan.target.packages[0]).not.toHaveProperty('imageAssets');
      expect(result.plan).not.toHaveProperty('worldbookEntries');
      expect(result.plan).not.toHaveProperty('regexes');
      expect(result.releaseDocuments).toHaveLength(expectedTransfers);
    },
  );

  it('preserves modified Worldbook and Regex bodies during an enabled-only apply', () => {
    const scenario = bodyPlanScenario();
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[
        `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`,
        scenario.packageContent,
      ]]),
    });

    expect(result.plan.target.packages[0]?.entries).toEqual([{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      kind: 'worldbook',
      enabled: false,
      body: { mode: 'preserve-current' },
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      kind: 'regex',
      enabled: true,
      body: { mode: 'preserve-current' },
    }]);
    expect(result.releaseDocuments).toEqual([]);
    expect(result.plan).not.toHaveProperty('worldbookEntries');
    expect(result.plan).not.toHaveProperty('regexes');
    expect(JSON.stringify(result.plan)).not.toContain('Locally modified Worldbook');
    expect(JSON.stringify(result.plan)).not.toContain('Locally modified Regex');
    expect(JSON.stringify(result.plan)).not.toContain('Signed Regex body');
  });

  it('preflights unmanaged source with the complete source-plan owner', async () => {
    const scenario = await unmanagedRegexRemovalScenario();
    const recognized = scenario.input.recognition.releases[0]!;
    expect(sourceRejection(scenario.input)).toBeNull();
    const rejected = (reason: string, entryId: string | null = null) => expect.objectContaining({
      reason,
      packageId: recognized.packageId,
      entryId,
    });
    expect(sourceRejection({
      ...scenario.input,
      evidenceClosure: completeClosure(),
    })).toEqual(rejected('unmanaged-source-evidence-missing'));
    expect(sourceRejection({
      ...scenario.input,
      evidenceClosure: null,
    })).toEqual({
      reason: 'source-evidence-unavailable',
      packageId: null,
      entryId: null,
      evidence: expect.objectContaining({ missing: ['release-evidence-closure'] }),
    });
    expect(sourceRejection({
      ...scenario.input,
      recognition: {
        markerCount: 1,
        releases: [{
          ...recognized,
          diagnostics: [{
            code: 'PACKAGE_RELEASE_ENTRY_DUPLICATE',
            effect: 'blocking',
          }],
        }],
      },
    })).toEqual(rejected('source-marker-inventory-invalid'));
    expect(sourceRejection({
      ...scenario.input,
      recognition: {
        markerCount: 2,
        releases: [{
          ...recognized,
          entries: [...recognized.entries, {
            entryId: 'entry_018f0000-0000-7000-8000-000000000399',
            sources: recognized.entries[0]!.sources,
          }],
        }],
      },
    })).toEqual(rejected('source-entry-inventory-incomplete'));
  });

  it('proves an exact unmanaged Regex removal without exposing its local ID', async () => {
    const scenario = await unmanagedRegexRemovalScenario();

    const result = createWorkshopTavernApplyPlanDraft(scenario.input);

    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.source.packages).toEqual([{
      release: expect.objectContaining({
        packageId: BODY_PACKAGE_ID,
        version: BODY_VERSION,
        artifactSha256: BODY_ARTIFACT_HASH,
      }),
      // The signed fixture ReleaseDocument's tag.
      contentVersion: 2,
      entries: [{
        entryId: BODY_REGEX_ENTRY_ID,
        kind: 'regex',
        enabled: true,
      }],
    }]);
    expect(result.plan.evidence).toEqual([expect.objectContaining({
      packageId: BODY_PACKAGE_ID,
      version: BODY_VERSION,
      artifact: expect.objectContaining({ sha256: BODY_ARTIFACT_HASH }),
    })]);
    expect(result.releaseDocuments).toHaveLength(1);
    expect(JSON.stringify(result.plan)).not.toContain(BODY_REGEX_ID);
  });

  it('restores one signed body while preserving its modified package peer', () => {
    const scenario = bodyPlanScenario();
    const restored = applyLocalPreviewPackageContentOperationV1(scenario.packageContent, {
      kind: 'restore-entry-original',
      entryId: BODY_WORLDBOOK_ENTRY_ID,
    });

    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[
        `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`,
        restored,
      ]]),
    });

    expect(result.plan.target.packages[0]?.entries.map(({ entryId, body }) => ({
      entryId,
      mode: body.mode,
    }))).toEqual([{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      mode: 'restore-signed',
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      mode: 'preserve-current',
    }]);
    expect(result.releaseDocuments).toHaveLength(1);
  });

  it('reuses preflight across Save requests while transferring fresh evidence', () => {
    const scenario = bodyPlanScenario();
    const { input, release: { hydrated } } = scenario;
    const bytes = hydrated.canonicalBytes;
    let sizeReads = 0;
    let byteCopies = 0;
    const packageKey = `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`;
    const packageContent = new Map([[packageKey, applyLocalPreviewPackageContentOperationV1(
      scenario.packageContent,
      { kind: 'restore-entry-original', entryId: BODY_WORLDBOOK_ENTRY_ID },
    )]]);
    const reportFailure = () => null;
    const preflight = new WorkshopTavernApplyPreflight(reportFailure);
    const state = {
      ...input,
      registry: { descriptor: input.descriptor, index: { current: input.index } },
      evidenceClosure: {
        ...input.evidenceClosure!,
        releases: [{
          ...hydrated,
          get canonicalByteLength() { sizeReads++; return bytes.byteLength; },
          get canonicalBytes() { byteCopies++; return bytes.slice(); },
        }],
      },
      packageContent,
      reportFailure,
      readOnly: false,
      latestRevision: 3,
      createProjection: () => ({
        ...createEmptyLocalPreviewProjectionV1(),
        capabilities: { repair: false, tavernApply: { mode: 'source-target' as const } },
      }),
    };
    const save = (requestId: string, sessionRevision = state.latestRevision) => {
      const { response, transfer } = respondToTavernApplyRequest({
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'create-apply-plan',
        requestId,
        sessionRevision,
        snapshotId: input.snapshotId,
      }, state, preflight);
      return structuredClone(response, { transfer: [...transfer] });
    };

    expect(preflight.plan(state)).toBeNull();
    expect(byteCopies).toBe(0);
    expect(save('request_stale', 2)).toMatchObject({ type: 'error', code: 'snapshot-invalid' });
    const first = save('request_first');
    const retry = save('request_retry');
    expect(first).toMatchObject({ type: 'apply-plan', requestId: 'request_first', sessionRevision: 3 });
    expect(retry).toEqual({ ...first, requestId: 'request_retry' });
    expect(retry.type === 'apply-plan' && retry.releaseDocuments[0]?.bytes).toEqual(bytes);
    expect({ sizeReads, byteCopies }).toEqual({ sizeReads: 1, byteCopies: 2 });

    packageContent.set(packageKey, scenario.packageContent);
    expect(save('request_changed')).toMatchObject({
      type: 'apply-plan',
      releaseDocuments: [],
      plan: { target: { packages: [expect.objectContaining({
        entries: expect.arrayContaining([expect.objectContaining({
          entryId: BODY_WORLDBOOK_ENTRY_ID,
          body: { mode: 'preserve-current' },
        })]),
      })] } },
    });
  });

  it('describes only the recoverable physical source and restores missing ledger entries', () => {
    const scenario = bodyPlanScenario();
    const physicalRelease = scenario.input.recognition.releases[0]!;
    const recognition = {
      markerCount: 1,
      releases: [{
        ...physicalRelease,
        entries: physicalRelease.entries.filter(
          ({ entryId }) => entryId === BODY_WORLDBOOK_ENTRY_ID,
        ),
      }],
    } as const;
    const partialContent = createLocalPreviewPackageContentStateV1({
      snapshot: scenario.input.snapshot,
      recognition: recognition.releases[0],
      release: scenario.release.hydrated,
    });
    const restored = applyLocalPreviewPackageContentOperationV1(partialContent, {
      kind: 'restore-entry-original',
      entryId: BODY_WORLDBOOK_ENTRY_ID,
    });
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      snapshot: {
        ...scenario.input.snapshot,
        tavern: {
          ...scenario.input.snapshot.tavern!,
          diagnostics: [{ code: 'installation-recovery-required' }],
        },
      },
      recognition,
      packageContent: new Map([[
        `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`,
        restored,
      ]]),
    });

    expect(result.plan.source.packages).toEqual([{
      release: expect.objectContaining({
        packageId: BODY_PACKAGE_ID,
        version: BODY_VERSION,
      }),
      contentVersion: 2,
      entries: [{
        entryId: BODY_WORLDBOOK_ENTRY_ID,
        kind: 'worldbook',
        enabled: true,
      }],
    }]);
    expect(result.plan.target.packages[0]?.entries.map(({ entryId, body }) => ({
      entryId,
      mode: body.mode,
    }))).toEqual([{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      mode: 'restore-signed',
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      mode: 'restore-signed',
    }]);
    expect(result.releaseDocuments).toHaveLength(1);
  });

  const missingEntryCases = [
    { name: 'worldbook', missing: [BODY_WORLDBOOK_ENTRY_ID], source: [BODY_REGEX_ENTRY_ID],
      modes: ['restore-signed', 'preserve-current'] },
    { name: 'regex', missing: [BODY_REGEX_ENTRY_ID], source: [BODY_WORLDBOOK_ENTRY_ID],
      modes: ['preserve-current', 'restore-signed'] },
    { name: 'all', missing: [BODY_WORLDBOOK_ENTRY_ID, BODY_REGEX_ENTRY_ID], source: [],
      modes: ['restore-signed', 'restore-signed'] },
  ];

  it.each(missingEntryCases)('restores deleted $name entries while preserving surviving bodies', ({ missing, source, modes }) => {
    const scenario = bodyPlanScenario(missing);
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[`${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`, scenario.packageContent]]),
    });
    expect(result.plan.target.packages[0]!.entries.map(({ body }) => body.mode)).toEqual(modes);
    expect(result.plan.source.packages.flatMap(({ entries }) => entries.map(({ entryId }) => entryId)))
      .toEqual(source);
    expect(result.releaseDocuments).toHaveLength(1);
  });

  it.each(missingEntryCases)('restores retained missing $name entries during removal', ({ missing, modes }) => {
    const scenario = bodyPlanScenario(missing);
    const installation = scenario.input.snapshot.tavern!.installation!;
    const removedPackage = { ...installation.packages[0]!, packageId: 'dlc:publisher.removed' };
    const input = {
      ...scenario.input,
      mode: 'remove-packages' as const,
      removePackageIds: [removedPackage.packageId],
      snapshot: { ...scenario.input.snapshot, tavern: { ...scenario.input.snapshot.tavern!,
        installation: { ...installation, packages: [...installation.packages, removedPackage] },
      } },
    };
    const result = createWorkshopTavernApplyPlanDraft(input);
    expect(result.plan.target.packages.map(({ release }) => release.packageId)).toEqual([BODY_PACKAGE_ID]);
    expect(result.plan.target.packages[0]!.installationOwnership).toBe(installation.packages[0]!.installationOwnership);
    expect(result.plan.target.packages[0]!.entries.map(({ body }) => body.mode)).toEqual(modes);
    expect(result.releaseDocuments).toHaveLength(1);
    expect(() => createWorkshopTavernApplyPlanDraft({ ...input, evidenceClosure: completeClosure() }))
      .toThrow(expect.objectContaining({
        reason: 'retained-package-evidence-unavailable',
        subject: { packageId: BODY_PACKAGE_ID, entryId: null },
      }));
  });

  it('rejects recovery without the capture proof or with a changed surviving Regex identity', () => {
    // The surviving Regex keeps its signed body, so a changed Ledger ID
    // reaches the preserve guard instead of the edited unrecorded Regex check.
    const scenario = bodyPlanScenario([BODY_WORLDBOOK_ENTRY_ID], {
      ledgerRegexId: BODY_REGEX_ID,
      signedBody: true,
    });
    const tavern = scenario.input.snapshot.tavern!;
    const installation = tavern.installation!;
    const input = { ...scenario.input,
      packageContent: new Map([[`${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`, scenario.packageContent]]),
    };
    for (const [changedTavern, reason, entryId] of [
      [{ ...tavern, diagnostics: [] }, 'physical-inventory-not-recoverable', null],
      [{ ...tavern, installation: { ...installation, packages: installation.packages.map(pkg => ({
        ...pkg, entries: pkg.entries.map(entry => entry.kind === 'regex'
          ? { ...entry, regexId: '01890d57-02d8-4cc1-98a1-123456789399' }
          : entry),
      })) } }, 'preserved-regex-id-mismatch', BODY_REGEX_ENTRY_ID],
    ] as const) {
      expect(() => createWorkshopTavernApplyPlanDraft({ ...input,
        snapshot: { ...input.snapshot, tavern: changedTavern },
      })).toThrow(expect.objectContaining({
        reason,
        subject: { packageId: BODY_PACKAGE_ID, entryId },
      }));
    }
  });

  it('rejects a Ledger release whose ReleaseDocument differs from the Registry', () => {
    const scenario = bodyPlanScenario();
    const tavern = scenario.input.snapshot.tavern!;
    const installation = tavern.installation!;
    const snapshot = { ...scenario.input.snapshot, tavern: { ...tavern, installation: {
      ...installation,
      packages: installation.packages.map(pkg => ({ ...pkg, releaseDocumentSha256: 'f'.repeat(64) })),
    } } };

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      snapshot,
      packageContent: new Map([[`${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`, scenario.packageContent]]),
    })).toThrow(expect.objectContaining({
      reason: 'release-identity-conflict',
      subject: { packageId: BODY_PACKAGE_ID, entryId: null },
    }));
  });

  it.each(['extra', 'wrong-kind'] as const)(
    'rejects all-absent recovery when the ledger contains %s entries',
    (damage) => {
      const scenario = bodyPlanScenario([BODY_WORLDBOOK_ENTRY_ID, BODY_REGEX_ENTRY_ID]);
      const tavern = scenario.input.snapshot.tavern!;
      const installation = tavern.installation!;
      const snapshot = {
        ...scenario.input.snapshot,
        tavern: { ...tavern, installation: {
          ...installation,
          packages: installation.packages.map(pkg => ({
            ...pkg,
            entries: damage === 'extra'
              ? [...pkg.entries, {
                  entryId: 'entry_018f0000-0000-7000-8000-000000000399',
                  kind: 'worldbook' as const,
                  displayName: 'Unexpected ledger entry',
                  images: [],
                }]
              : pkg.entries.map(entry => entry.entryId === BODY_WORLDBOOK_ENTRY_ID
                ? { entryId: entry.entryId, kind: 'regex' as const,
                    regexId: '01890d57-02d8-4cc1-98a1-123456789399' }
                : entry),
          })),
        } },
      };
      expect(() => createWorkshopTavernApplyPlanDraft({ ...scenario.input, snapshot }))
        .toThrow(expect.objectContaining({
          reason: 'installed-inventory-mismatch',
          // Equal IDs and counts still name the entry whose kind differs.
          evidence: expect.objectContaining(damage === 'extra'
            ? {
                comparison: 'ledger-against-signed',
                unexpectedEntryIds: ['entry_018f0000-0000-7000-8000-000000000399'],
                kindMismatches: [],
              }
            : {
                comparison: 'ledger-against-signed',
                missingEntryIds: [],
                unexpectedEntryIds: [],
                kindMismatches: [{
                  entryId: BODY_WORLDBOOK_ENTRY_ID,
                  expectedKind: 'worldbook',
                  observedKind: 'regex',
                }],
                omittedKindMismatchCount: 0,
              }),
        }));
    },
  );

  it('restores a retained ledger package whose physical entries are all absent', () => {
    const scenario = bodyPlanScenario();
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      snapshot: {
        ...scenario.input.snapshot,
        tavern: {
          ...scenario.input.snapshot.tavern!,
          diagnostics: [{ code: 'installation-recovery-required' }],
        },
      },
      recognition: { markerCount: 0, releases: [] },
      packageContent: new Map(),
    });

    expect(result.plan.source.packages).toEqual([]);
    expect(result.plan.target.packages[0]?.entries.map(({ body }) => body.mode))
      .toEqual(['restore-signed', 'restore-signed']);
    expect(result.releaseDocuments).toHaveLength(1);
  });

  it('removes a ledger package whose physical entries are already absent', () => {
    const base = fixture(true, null, 'source');
    const release = entityReleaseFixture('worldbook');
    const installation = installationWithEntityName(
      'worldbook',
      CHARACTER_DISPLAY_NAME,
    );
    const snapshotId = 'snapshot_missing_package_removal';
    const snapshot = createLocalSnapshotFromWorkshopTavern({
      snapshotId,
      cardName: base.manifest.source.formalName,
      installation,
      componentSelection: null,
      worldbookEntries: [],
      regexes: base.currentRegexes.map((current, index) => ({
        sourceId: `regex-source-${index + 1}`,
        managed: null,
        regex: current,
      })),
      externalRegexes: [],
      unusableItems: [],
      scripts: [],
      coverage: base.snapshot.coverage,
      environment: base.snapshot.environment,
      diagnostics: [{ code: 'installation-recovery-required' }],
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
    const result = createWorkshopTavernApplyPlanDraft({
      mode: 'remove-packages',
      requestId: 'request_missing_package_removal',
      snapshotId,
      sessionRevision: 1,
      descriptor: {
        schemaVersion: 1,
        trustDomain: 'preview',
        generation: '1',
        createdAt: '2026-08-17T00:00:00.000Z',
        expiresAt: '2026-08-18T00:00:00.000Z',
        contentBaseUrl: CHARACTER_CONTENT_BASE_URL,
        indexPath: 'workshop-static/registry/v1/index.json',
        indexSha256: 'a'.repeat(64),
        indexByteLength: 1,
        signature: {
          algorithm: 'Ed25519',
          keyId: 'workshop-preview-v1',
          value: 'A'.repeat(86),
        },
      },
      index: {
        schemaVersion: RegistryIndexSchemaVersion,
        openingDirectory: null,
        cardManifests: [base.manifest],
        packages: [release.indexPackage],
      } as RegistryIndex,
      snapshot,
      recognition: { markerCount: 0, releases: [] },
      evidenceClosure: closure,
      removePackageIds: [CHARACTER_PACKAGE_ID],
    });

    expect(result.plan.source.packages).toEqual([]);
    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.evidence).toEqual([]);
    expect(result.releaseDocuments).toEqual([]);
  });

  it.each([
    ['upgrade', '0.9.0'],
    ['downgrade', '2.0.0'],
  ] as const)(
    'restores every body and ignores old package content on %s',
    (_direction, installedVersion) => {
      const scenario = bodyPlanScenario();
      const tavern = scenario.input.snapshot.tavern;
      if (tavern === null || tavern.installation === null) {
        throw new TypeError('Expected an installed Tavern fixture');
      }
      const snapshot: LocalSnapshotV1 = {
        ...scenario.input.snapshot,
        tavern: {
          ...tavern,
          installation: {
            ...tavern.installation,
            packages: tavern.installation.packages.map((pkg) => ({
              ...pkg,
              version: installedVersion,
            })),
          },
        },
      };

      const result = createWorkshopTavernApplyPlanDraft({
        ...scenario.input,
        snapshot,
        recognition: {
          ...scenario.input.recognition,
          releases: scenario.input.recognition.releases.map((release) => ({
            ...release,
            version: installedVersion,
          })),
        },
        packageContent: new Map([[
          `${BODY_PACKAGE_ID}\u0000${installedVersion}`,
          scenario.packageContent,
        ]]),
      });

      expect(result.plan.target.packages[0]?.entries.map(({ body }) => body.mode)).toEqual([
        'restore-signed',
        'restore-signed',
      ]);
      expect(result.releaseDocuments).toHaveLength(1);
    },
  );

  it('fails closed when a partial source closure omits target evidence', () => {
    const scenario = bodyPlanScenario();
    const evidenceClosure: HydratedReleaseDocumentClosureV1 = {
      ...completeClosure(),
      status: 'unverified-withdrawn',
      withdrawn: [{
        packageId: 'dlc:daoyuan.withdrawn_source_fixture',
        version: '1.0.0',
        verification: 'unverified-withdrawn',
      }],
    };

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      evidenceClosure,
    })).toThrow(expect.objectContaining({ reason: 'target-release-evidence-incomplete' }));
  });

  it.each(['missing-entry', 'other-version'] as const)('rejects a withdrawn package with %s inventory', (variant) => {
    const scenario = bodyPlanScenario();
    const recognized = scenario.input.recognition.releases[0]!;
    const evidenceClosure: HydratedReleaseDocumentClosureV1 = {
      ...completeClosure(),
      status: 'unverified-withdrawn',
      withdrawn: [{
        packageId: BODY_PACKAGE_ID,
        version: BODY_VERSION,
        verification: 'unverified-withdrawn',
      }],
    };

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      index: {
        ...scenario.input.index,
        packages: [{
          packageId: BODY_PACKAGE_ID,
          availability: 'withdrawn',
          releases: [{
            version: BODY_VERSION,
            artifact: { sha256: BODY_ARTIFACT_HASH },
            dependencies: scenario.release.hydrated.document.dependencies,
            conflicts: scenario.release.hydrated.document.conflicts,
          }],
        }],
      } as RegistryIndex,
      recognition: {
        markerCount: 1,
        releases: [{
          ...recognized,
          status: 'withdrawn',
          artifactSha256: BODY_ARTIFACT_HASH,
          analysisMode: 'history-diagnostic-only',
          entryVerification: 'unverified-withdrawn',
          entries: variant === 'missing-entry' ? recognized.entries.slice(0, 1) : recognized.entries,
        }, ...(variant === 'other-version' ? [{ ...recognized, version: '9.0.0' }] : [])],
      },
      evidenceClosure,
      proposal: {
        ...scenario.input.proposal,
        packages: [],
      },
    })).toThrow(expect.objectContaining({ reason: 'withdrawn-source-inventory-mismatch' }));
  });

  it('fails closed when an exact installed release has no body provenance state', async () => {
    const installation = installationWithEntityName(
      'worldbook',
      CHARACTER_DISPLAY_NAME,
    );
    const scenario = await entityPlanInput('worldbook', installation);

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map(),
    })).toThrow(expect.objectContaining({
      reason: 'package-body-state-unavailable',
      subject: { packageId: CHARACTER_PACKAGE_ID, entryId: null },
    }));
  });

  it('fails closed when installed package body provenance has an incomplete entry closure', () => {
    const scenario = bodyPlanScenario();
    const incomplete = {
      ...scenario.packageContent,
      entries: scenario.packageContent.entries.slice(0, 1),
    };

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[
        `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`,
        incomplete,
      ]]),
    })).toThrow(expect.objectContaining({ reason: 'package-body-intent-mismatch' }));
  });

  it('fails closed when preserve intent has an extra installed entry', async () => {
    const exact = installationWithEntityName(
      'worldbook',
      CHARACTER_DISPLAY_NAME,
    );
    const installation = {
      ...exact,
      packages: exact.packages.map((pkg) => ({
        ...pkg,
        entries: [...pkg.entries, {
          entryId: 'entry_018f0000-0000-7000-8000-000000000199',
          kind: 'worldbook' as const,
          displayName: 'Unexpected inventory entry',
          images: [],
        }],
      })),
    };
    const scenario = await entityPlanInput('worldbook', installation);

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[
        `${CHARACTER_PACKAGE_ID}\u0000${CHARACTER_VERSION}`,
        entityPackageContentState(scenario.release),
      ]]),
    })).toThrow(expect.objectContaining({ reason: 'installed-inventory-mismatch' }));
  });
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

function structuralCorePlan(
  peachEnabled: boolean,
  regexEnabled: boolean,
  resolutionStatus: 'unchecked' | 'resolved' = 'resolved',
  removedComponentId: string | null = null,
  selection: {
    coreVersion: string;
    cardManifestHash: `sha256:${string}`;
    selectedComponentIds: string[];
    sourceEnabled?: boolean;
    missingMember?: boolean;
    missingContentHash?: boolean;
    renamed?: boolean;
    scriptEnabled?: boolean;
    scriptReadFailure?: 'unreadable' | 'unavailable';
    scriptRequired?: boolean;
    mixedScriptMembers?: boolean;
    sidecar?: boolean;
  } | null = null,
) {
  let snapshot = createLocalSnapshotFromWorkshopTavern({
    snapshotId: SNAPSHOT_ID,
    cardName: '《道渊》v5.3',
    installation: null,
    componentSelection: selection === null || selection.sidecar === false
      ? null
      : {
          kind: 'component-selection',
          installationId: '01890d57-02d8-4cc1-98a1-123456789998',
          revision: 1,
          planHash: 'e'.repeat(64),
          coreVersion: selection.coreVersion,
          cardManifestHash: selection.cardManifestHash,
          selectedComponentIds: selection.selectedComponentIds,
        },
    worldbookEntries: [{
      sourceId: SOURCE_ID,
      source: 'primary',
      managed: null,
      entry: structuralCoreWorldbookEntry(selection?.sourceEnabled ?? true),
    }],
    regexes: [{
      sourceId: REGEX_SOURCE_ID,
      managed: null,
      regex: { ...structuralCoreRegex(selection?.sourceEnabled ?? true),
        ...(selection?.renamed ? { scriptName: 'My renamed filter' } : {}),
      },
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
      regexExecution: true,
    },
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: null,
      },
      extensions: [],
    },
    diagnostics: [],
  });
  const manifest: CardManifestDataV1 = {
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
      provenance: 'source-backed',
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
  if (selection?.missingMember) {
    const entryId = 'daoyuan.character.added_after_install';
    const component = manifest.components.find(({ id }) => id === PEACH_COMPONENT_ID)!;
    component.memberEntryIds = [...component.memberEntryIds, entryId];
    manifest.entries.push({ entryId, kind: 'character', provenance: 'source-backed', defaultEnabled: true,
      sourceBinding: { sourceType: 'worldbook', sourceId: 999, sourceName: '新增人物', contentHash: `sha256:${'e'.repeat(64)}` },
    });
  }
  let binding = {
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'f'.repeat(64)}`,
    matchedNameKind: 'formal',
    manifest,
    entries: [{
      entryId: PEACH_ENTRY_ID,
      kind: 'character',
      status: selection?.missingContentHash ? 'unverified' : 'exact',
      sourceIndex: 0,
      enabled: selection?.sourceEnabled ?? true,
      diagnostics: [],
    }, {
      entryId: REGEX_ENTRY_ID,
      kind: 'regex',
      status: selection?.missingContentHash ? 'unverified' : 'exact',
      sourceIndex: 0,
      enabled: selection?.sourceEnabled ?? true,
      diagnostics: [],
    }],
    regexImplementationGroups: [],
    diagnostics: [],
  } as LocalCardManifestBindingV1;
  if (selection?.scriptEnabled !== undefined && binding.status === 'exact') {
    const entryId = 'daoyuan.script.wiki';
    const script = { id: REGEX_ID, ...CHARACTER_SCRIPT, enabled: true };
    manifest.contentVersion = 2;
    if (selection.mixedScriptMembers) {
      manifest.components.find(({ id }) => id === PEACH_COMPONENT_ID)!.memberEntryIds.push(entryId);
    } else {
      manifest.components.push({ id: 'daoyuan.wiki', displayName: 'Wiki', description: '', required: selection.scriptRequired ?? false,
        memberEntryIds: [entryId], dependencies: { [CORE_ID]: '>=5.2.0 <6.0.0' }, conflicts: {} });
    }
    manifest.entries.push({ entryId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
      sourceBinding: { sourceType: 'script', sourceId: script.id, sourceName: script.name, contentHash: `sha256:${'e'.repeat(64)}` } });
    binding = { ...binding, entries: [...binding.entries, { entryId, kind: 'script', status: 'modified', sourceIndex: 0, enabled: true, diagnostics: [] }] };
    snapshot = { ...snapshot,
      projection: { ...snapshot.projection, scripts: [{ kind: 'script', sourceIndex: 0,
        locator: { sourceId: script.id, sourceName: script.name }, enabled: true, effectiveEnabled: true,
        contentIdentity: { kind: 'source-record', value: script } }] },
      coverage: { ...snapshot.coverage, characterScripts: true, scriptExecution: true },
      tavern: { ...snapshot.tavern!, scriptSources: [{ sourceId: 'card_script_source_001', managed: null }] },
    };
    if (selection.scriptReadFailure) {
      binding = { ...binding, entries: binding.entries.map(entry => entry.entryId === entryId
        ? { ...entry, status: selection.scriptReadFailure!, sourceIndex: null, enabled: null } : entry) };
      snapshot = { ...snapshot, projection: { ...snapshot.projection, scripts: [] },
        coverage: { ...snapshot.coverage, characterScripts: selection.scriptReadFailure !== 'unavailable' },
        scriptIssues: selection.scriptReadFailure === 'unreadable' ? [{ id: script.id, name: script.name,
          enabled: true, position: 1 }] : [],
        tavern: { ...snapshot.tavern!, scriptSources: [] },
      };
    }
    if (selection.mixedScriptMembers) {
      const readableId = 'daoyuan.script.readable';
      const readable = { ...script, id: '01890d57-02d8-4cc1-98a1-123456789ac0', name: 'Readable tool', enabled: false };
      manifest.components.find(({ id }) => id === PEACH_COMPONENT_ID)!.memberEntryIds.push(readableId);
      manifest.entries.push({ entryId: readableId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
        sourceBinding: { sourceType: 'script', sourceId: readable.id, sourceName: readable.name, contentHash: `sha256:${'e'.repeat(64)}` } });
      binding = { ...binding, entries: [...binding.entries, { entryId: readableId, kind: 'script',
        status: 'modified', sourceIndex: 0, enabled: false, diagnostics: [] }] };
      snapshot = { ...snapshot, projection: { ...snapshot.projection, scripts: [{ kind: 'script', sourceIndex: 0,
        locator: { sourceId: readable.id, sourceName: readable.name }, enabled: false, effectiveEnabled: false,
        contentIdentity: { kind: 'source-record', value: readable } }] },
        tavern: { ...snapshot.tavern!, scriptSources: [{ sourceId: 'card_script_source_002', managed: null }] },
      };
    }
  }
  const recognition = { markerCount: 0, releases: [] } as const;
  const closure = completeClosure();
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  let proposal = createLocalPreviewProposalStateV1(actual);
  if (removedComponentId !== null) {
    proposal = deepFreezeLocalPreviewValue({
      ...proposal,
      components: proposal.components.filter(({ id }) => id !== removedComponentId),
      componentExclusions: [removedComponentId],
    }) as LocalPreviewProposalStateV1;
  }
  for (const [entryId, enabled] of [
    [PEACH_ENTRY_ID, peachEnabled],
    [REGEX_ENTRY_ID, regexEnabled],
  ] as const) {
    if (enabled) continue;
    proposal = applyLocalPreviewDirectSwitchActionV1(proposal, {
      actionId: `disable-${entryId === PEACH_ENTRY_ID ? 'peach' : 'regex'}`,
      action: {
        kind: 'set-entry-enabled',
        owner: {
          kind: 'component',
          id: entryId === PEACH_ENTRY_ID ? PEACH_COMPONENT_ID : REGEX_COMPONENT_ID,
        },
        entryId,
        enabled: false,
      },
    });
  }
  if (selection?.mixedScriptMembers && selection.scriptEnabled !== undefined) {
    proposal = applyLocalPreviewDirectSwitchActionV1(proposal, { actionId: 'change-readable-script',
      action: { kind: 'set-entry-enabled', owner: { kind: 'component', id: PEACH_COMPONENT_ID },
        entryId: 'daoyuan.script.readable', enabled: selection.scriptEnabled } });
  } else if (selection?.scriptEnabled === false) {
    // Construct the proposed input so rejection is tested at the Worker boundary.
    proposal = { ...proposal, components: proposal.components.map(component => component.id === 'daoyuan.wiki'
      ? { ...component, entries: component.entries.map(entry => ({ ...entry, enabled: false, effectiveEnabled: false })) }
      : component) };
  }
  if (resolutionStatus === 'resolved') {
    proposal = deepFreezeLocalPreviewValue({
      ...proposal,
      resolution: {
        status: 'resolved',
        diagnosticCodes: [],
        incompleteReason: null,
      },
    }) as LocalPreviewProposalStateV1;
  }
  const input = {
    mode: 'proposal',
    requestId: 'request_0123456789',
    snapshotId: SNAPSHOT_ID,
    sessionRevision: proposal.sessionRevision,
    descriptor: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256: 'a'.repeat(64),
    },
    index: { cardManifests: [manifest], packages: [] },
    binding,
    snapshot,
    recognition,
    proposal,
    evidenceClosure: closure,
  } as unknown as Parameters<typeof createWorkshopTavernApplyPlanDraft>[0];
  return createWorkshopTavernApplyPlanDraft(input).plan;
}

describe('Workshop Tavern apply plan with a Regex left under an unrecorded ID', () => {
  const ledgerRegexId = '01890d57-02d8-4cc1-98a1-123456789398';
  const contentKey = `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`;
  const releaseEvidence = [expect.objectContaining({
    packageId: BODY_PACKAGE_ID,
    version: BODY_VERSION,
  })];

  it('restores the signed body with release evidence by default', () => {
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: true });
    const input = {
      ...scenario.input,
      packageContent: new Map([[contentKey, scenario.packageContent]]),
    };

    expect(sourceRejection(input)).toBeNull();
    const result = createWorkshopTavernApplyPlanDraft(input);
    expect(result.plan.source.packages[0]?.entries.map(({ entryId }) => entryId))
      .toContain(BODY_REGEX_ENTRY_ID);
    expect(result.plan.target.packages[0]?.entries.find(
      ({ entryId }) => entryId === BODY_REGEX_ENTRY_ID,
    )?.body).toEqual({ mode: 'restore-signed' });
    expect(result.plan.evidence).toEqual(releaseEvidence);
  });

  it('carries release evidence when the package is removed', () => {
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: true });
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      mode: 'remove-packages',
      removePackageIds: [BODY_PACKAGE_ID],
    });

    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.source.packages[0]?.entries.map(({ entryId }) => entryId))
      .toContain(BODY_REGEX_ENTRY_ID);
    expect(result.plan.evidence).toEqual(releaseEvidence);
  });

  it('rejects an explicit preserve of the unrecorded body', () => {
    expect(workshopTavernPreservedLedgerRegexVectorsV1.find(
      ({ name }) => name === 'another Regex preserved',
    )?.expected).toBe(false);
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: true });
    const recorded = bodyPlanScenario([], {
      ledgerRegexId: BODY_REGEX_ID,
      signedBody: true,
    });

    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[contentKey, recorded.packageContent]]),
    })).toThrow(expect.objectContaining({
      reason: 'preserved-regex-id-mismatch',
      subject: { packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID },
    }));
  });

  it('rejects an edited unrecorded body before Save', () => {
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: false });
    const subject = { packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID };
    const rejection = expect.objectContaining({
      reason: 'unrecorded-regex-not-signed',
      subject,
    });

    expect(sourceRejection(scenario.input)).toEqual({
      reason: 'unrecorded-regex-not-signed',
      ...subject,
      evidence: expect.objectContaining({
        kind: 'regex-identity',
        ledger: expect.objectContaining({ regexId: ledgerRegexId }),
        standInRejection: 'marker-regex-not-signed',
      }),
    });
    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[contentKey, scenario.packageContent]]),
    })).toThrow(rejection);
    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      mode: 'remove-packages',
      removePackageIds: [BODY_PACKAGE_ID],
    })).toThrow(rejection);
  });

  // Each case reaches the shared rule through the Worker adapter; the
  // remaining vectors stop at earlier invariants, covered below and above.
  it.each([
    ['unique signed marker Regex', { signedBody: true }, null],
    ['edited body', { signedBody: false }, null],
    ['retitled marker', {
      signedBody: true,
      scriptName: bodyEntryMarker(BODY_REGEX_ENTRY_ID)
        .replace('[Body intent fixture]', '[Edited title]'),
    }, null],
    ['marker Regex owned by another entry', {
      signedBody: true,
      ownedByAnotherPackage: true,
    }, null],
    ['no signed Regex entry', { signedBody: true }, 'absent'],
    ['signed entry of another kind', { signedBody: true }, 'worldbook'],
  ] as const)('follows the shared vector: %s', (name, split, signedEntry) => {
    const vector = workshopTavernUnrecordedLedgerRegexVectorsV1.find(
      (candidate) => candidate.name === name,
    );
    const scenario = bodyPlanScenario([], { ledgerRegexId, ...split });
    const closure = scenario.input.evidenceClosure!;
    const hydrated = closure.releases[0]!;
    const { [BODY_REGEX_ENTRY_ID]: signedRegex, ...otherEntries } = hydrated.document.entries;
    const worldbookDefinition = otherEntries[BODY_WORLDBOOK_ENTRY_ID]!;
    const document = signedEntry === null
      ? hydrated.document
      : {
          ...hydrated.document,
          entries: signedEntry === 'absent'
            ? otherEntries
            : { ...otherEntries, [BODY_REGEX_ENTRY_ID]: worldbookDefinition },
        };

    expect(signedRegex?.type).toBe('regex');
    expect(sourceRejection({
      ...scenario.input,
      evidenceClosure: { ...closure, releases: [{ ...hydrated, document }] },
    })).toEqual(
      vector?.expected.status === 'stand-in'
        ? null
        : {
            reason: 'unrecorded-regex-not-signed',
            packageId: BODY_PACKAGE_ID,
            entryId: BODY_REGEX_ENTRY_ID,
            // The evidence names the shared rule's own rejection.
            evidence: expect.objectContaining({
              standInRejection: vector?.expected.status === 'rejected'
                ? vector.expected.reason
                : null,
            }),
          },
    );
  });

  it('stops an ambiguous marker at recognition before the shared rule', () => {
    const vector = workshopTavernUnrecordedLedgerRegexVectorsV1.find(
      (candidate) => candidate.name === 'more than one marker Regex',
    );
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: true });
    const recognized = scenario.input.recognition.releases[0]!;

    // A second marker Regex makes the recognized claim ambiguous, so the
    // Worker never finds a split to resolve and rejects the source instead.
    expect(vector?.expected).toEqual({
      status: 'rejected',
      reason: 'marker-regex-ambiguous',
    });
    expect(sourceRejection({
      ...scenario.input,
      recognition: {
        ...scenario.input.recognition,
        releases: [{
          ...recognized,
          entries: recognized.entries.map((entry) => (
            entry.entryId === BODY_REGEX_ENTRY_ID
              ? { ...entry, sources: [...entry.sources, entry.sources[0]!] }
              : entry
          )),
        }],
      },
    })).toEqual({
      reason: 'source-entry-ambiguous',
      packageId: BODY_PACKAGE_ID,
      entryId: BODY_REGEX_ENTRY_ID,
      evidence: expect.objectContaining({
        basis: 'one-regex-source-per-entry',
        candidates: [
          expect.objectContaining({ scope: 'character' }),
          expect.objectContaining({ scope: 'character' }),
        ],
      }),
    });
  });

  it('follows the shared Registry release vector: ReleaseDocument mismatch', () => {
    const vector = workshopTavernRegistryReleaseVectorsV1.find(
      (candidate) => candidate.name === 'ReleaseDocument mismatch',
    );
    const scenario = bodyPlanScenario(
      [],
      { ledgerRegexId, signedBody: true },
      'e'.repeat(64),
    );

    expect(vector?.expected).toBe(false);
    expect(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      mode: 'remove-packages',
      removePackageIds: [BODY_PACKAGE_ID],
    })).toThrow(expect.objectContaining({
      reason: 'release-evidence-unavailable',
      subject: { packageId: BODY_PACKAGE_ID, entryId: null },
    }));
  });

  it('blocks source planning without the release ReleaseDocument', () => {
    const scenario = bodyPlanScenario([], { ledgerRegexId, signedBody: true });

    expect(sourceRejection(scenario.input)).toBeNull();
    expect(sourceRejection({
      ...scenario.input,
      evidenceClosure: completeClosure(),
    })).toEqual({
      reason: 'unrecorded-regex-evidence-missing',
      packageId: BODY_PACKAGE_ID,
      entryId: null,
      evidence: expect.objectContaining({ missing: ['hydrated-release-document'] }),
    });
  });
});

describe('Workshop Tavern apply plan with an unmanaged marker source', () => {
  // The vectors' Regex and Worldbook entries run through the Worker adapter
  // against the body fixture release; ambiguity stops at recognition.
  it.each([
    ['exact marker Regex', 'regex', 'exact'],
    ['edited marker Regex', 'regex', 'edited'],
    ['retitled marker Regex', 'regex', 'retitled'],
    ['exact marker Worldbook entry', 'worldbook', 'exact'],
    ['edited marker Worldbook entry', 'worldbook', 'edited'],
  ] as const)('follows the shared vector: %s', (name, kind, variant) => {
    const vector = workshopTavernMarkerSourceVectorsV1.find(
      (candidate) => candidate.name === name,
    );
    const scenario = unmanagedMarkerSourceScenario(kind, variant);

    expect(sourceRejection({ ...scenario.input, mode: 'remove-packages' })).toEqual(
      vector?.expected.status === 'exact'
        ? null
        : {
            reason: 'unmanaged-source-entry-not-signed',
            packageId: BODY_PACKAGE_ID,
            entryId: scenario.entryId,
          },
    );
  });
});

describe('Workshop Tavern structural-component apply plan', () => {
  it('closes every member of an omitted ordinary component without deleting it', () => {
    const plan = structuralCorePlan(true, true, 'resolved', PEACH_COMPONENT_ID);

    expect(plan.source.primaryWorldbooks).toEqual([{
      sourceId: SOURCE_ID,
      enabled: true,
    }]);
    expect(plan.target.primaryWorldbooks).toEqual([{
      sourceId: SOURCE_ID,
      enabled: false,
    }]);
    expect(plan.target.componentSelection).toEqual({
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'f'.repeat(64)}`,
      selectedComponentIds: [REGEX_COMPONENT_ID],
    });
  });

  it.each([true, false])('preserves current switches (%s) when rebuilding choices for a different core', (sourceEnabled) => {
    const sourceSelection = {
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'9'.repeat(64)}` as const,
      selectedComponentIds: [REGEX_COMPONENT_ID, PEACH_COMPONENT_ID].sort(),
    };
    const plan = structuralCorePlan(
      true,
      true,
      'resolved',
      null,
      {
        ...sourceSelection,
        sourceEnabled,
      },
    );

    expect(plan.source.primaryWorldbooks).toEqual([]);
    expect(plan.target.primaryWorldbooks).toEqual([]);
    expect(plan.source.cardRegexes).toEqual([]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan.source.componentSelection).toEqual(sourceSelection);
    expect(plan.target.componentSelection).toEqual({
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'f'.repeat(64)}`,
      selectedComponentIds: sourceEnabled ? sourceSelection.selectedComponentIds : [],
    });
  });

  it.each([
    { sourceEnabled: true, hash: '9' }, { sourceEnabled: false, hash: '9' },
    { sourceEnabled: true, hash: 'f' }, { sourceEnabled: false, hash: 'f' },
  ])(
    'preserves same-card switches ($sourceEnabled) independently of hash ($hash)',
    ({ sourceEnabled, hash }) => {
      const plan = structuralCorePlan(true, true, 'unchecked', null, {
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${hash.repeat(64)}`,
        // An enabled entry brings its new owner into the selection. An all-off
        // owner must remain selected from the saved record, without defaults.
        selectedComponentIds: sourceEnabled ? [] : [PEACH_COMPONENT_ID, REGEX_COMPONENT_ID].sort(),
        sourceEnabled,
      });

      expect(plan.source.primaryWorldbooks).toEqual([]);
      expect(plan.target.primaryWorldbooks).toEqual([]);
      expect(plan.source.cardRegexes).toEqual([]);
      expect(plan.target.cardRegexes).toEqual([]);
      expect(plan.target.packages).toEqual([]);
      expect(plan.target.componentSelection).toEqual({
        coreVersion: '5.3.0',
        cardManifestHash: `sha256:${'f'.repeat(64)}`,
        selectedComponentIds: [REGEX_COMPONENT_ID, PEACH_COMPONENT_ID].sort(),
      });
    },
  );

  it.each(['preserve', 'switch', 'deselect'] as const)('can %s existing members when a catalog update adds an absent entry', (operation) => {
    const plan = structuralCorePlan(operation !== 'switch', true, 'unchecked',
      operation === 'deselect' ? PEACH_COMPONENT_ID : null, {
        coreVersion: '5.3.0', cardManifestHash: `sha256:${'9'.repeat(64)}`,
        selectedComponentIds: [PEACH_COMPONENT_ID, REGEX_COMPONENT_ID].sort(), missingMember: true,
      });
    expect(plan.target.primaryWorldbooks).toEqual(operation === 'preserve' ? [] : [{
      sourceId: SOURCE_ID, enabled: false,
    }]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan.target.componentSelection?.selectedComponentIds.includes(PEACH_COMPONENT_ID))
      .toBe(operation !== 'deselect');
  });

  it('plans a source switch for a card script without package installation or body writes', () => {
    const plan = structuralCorePlan(true, true, 'unchecked', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`, selectedComponentIds: [], scriptEnabled: false,
    });
    expect(plan.source.cardScripts).toEqual([{ sourceId: 'card_script_source_001', enabled: true }]);
    expect(plan.target.cardScripts).toEqual([{ sourceId: 'card_script_source_001', enabled: false }]);
    expect(plan.target.packages).toEqual([]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan.target.primaryWorldbooks).toEqual([]);
  });

  it.each([
    { scriptReadFailure: 'unavailable' as const, scriptRequired: true },
    { scriptReadFailure: 'unreadable' as const, scriptRequired: false },
  ])('preserves an unknown script selection while changing unrelated content ($scriptReadFailure)', (failure) => {
    const plan = structuralCorePlan(false, true, 'resolved', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`, selectedComponentIds: ['daoyuan.wiki'],
      scriptEnabled: true, ...failure,
    });
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.source.cardScripts ?? []).toEqual([]);
    expect(plan.target.cardScripts ?? []).toEqual([]);
    expect(() => structuralCorePlan(true, true, 'resolved', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`, selectedComponentIds: ['daoyuan.wiki'],
      scriptEnabled: false, ...failure,
    })).toThrow(expect.objectContaining({ reason: 'card-recognition-invalid' }));
  });

  it.each([false, true])('edits readable members beside an unreadable script (saved selection: %s)', (sidecar) => {
    const plan = structuralCorePlan(false, true, 'resolved', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`, selectedComponentIds: [PEACH_COMPONENT_ID],
      scriptReadFailure: 'unreadable', mixedScriptMembers: true, scriptEnabled: true, sidecar,
    });
    expect(plan.target.componentSelection?.selectedComponentIds).toContain(PEACH_COMPONENT_ID);
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.source.cardScripts).toEqual([{ sourceId: 'card_script_source_002', enabled: false }]);
    expect(plan.target.cardScripts).toEqual([{ sourceId: 'card_script_source_002', enabled: true }]);
  });

  it('uses the observed Regex name for a renamed built-in switch plan', () => {
    const plan = structuralCorePlan(true, false, 'unchecked', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`,
      selectedComponentIds: [], renamed: true,
    });
    expect(plan.source.cardRegexes).toEqual([expect.objectContaining({
      sourceIdentity: { id: REGEX_ID, scriptName: 'My renamed filter' }, enabled: true,
    })]);
    expect(plan.target.cardRegexes).toEqual([expect.objectContaining({
      sourceIdentity: { id: REGEX_ID, scriptName: 'My renamed filter' }, enabled: false,
    })]);
  });

  it('writes located switches without requiring a content baseline hash', () => {
    const plan = structuralCorePlan(false, false, 'unchecked', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'f'.repeat(64)}`,
      selectedComponentIds: [], missingContentHash: true,
    });
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.target.cardRegexes).toEqual([expect.objectContaining({ sourceId: REGEX_SOURCE_ID, enabled: false })]);
  });

  it('replaces retired saved component IDs without changing installed content', () => {
    const plan = structuralCorePlan(true, true, 'unchecked', null, {
      coreVersion: '5.3.0', cardManifestHash: `sha256:${'9'.repeat(64)}`,
      selectedComponentIds: ['daoyuan.retired'],
    });
    expect(plan.source.componentSelection?.selectedComponentIds).toEqual(['daoyuan.retired']);
    expect(plan.target.componentSelection?.selectedComponentIds).toEqual([REGEX_COMPONENT_ID, PEACH_COMPONENT_ID].sort());
    expect(plan.target.primaryWorldbooks).toEqual([]);
    expect(plan.target.cardRegexes).toEqual([]);
  });

  it.each([
    [true, true, 'unchecked'],
    [false, true, 'resolved'],
    [true, false, 'resolved'],
    [false, false, 'resolved'],
  ] as const)('writes only changed built-in switches (桃幽=%s, Regex=%s, %s)', (peachEnabled, regexEnabled, resolutionStatus) => {
    const plan = structuralCorePlan(peachEnabled, regexEnabled, resolutionStatus);
    const worldbookSource = peachEnabled ? [] : [{ sourceId: SOURCE_ID, enabled: true }];
    const worldbookTarget = peachEnabled ? [] : [{ sourceId: SOURCE_ID, enabled: false }];
    const regexOperation = {
      sourceId: REGEX_SOURCE_ID,
      entryId: REGEX_ENTRY_ID,
      sourceIdentity: { id: REGEX_ID, scriptName: '开局创造人物2' },
      componentId: null,
    };

    expect(plan.source.primaryWorldbooks).toEqual(worldbookSource);
    expect(plan.target.primaryWorldbooks).toEqual(worldbookTarget);
    expect(plan.source.cardRegexes).toEqual(regexEnabled ? [] : [expect.objectContaining({
      ...regexOperation,
      enabled: true,
    })]);
    expect(plan.target.cardRegexes).toEqual(regexEnabled ? [] : [expect.objectContaining({
      ...regexOperation,
      enabled: false,
    })]);
  });

});

function rejection(run: () => unknown): WorkshopTavernApplyPlanFailure {
  try {
    run();
  } catch (error) {
    if (error instanceof WorkshopTavernApplyPlanFailure) return error;
    throw error;
  }
  throw new TypeError('Expected the plan to be rejected');
}

describe('Workshop Tavern apply plan failure evidence', () => {
  const LEDGER_REGEX_ID = '01890d57-02d8-4cc1-98a1-123456789361';
  const contentKey = `${BODY_PACKAGE_ID}\u0000${BODY_VERSION}`;

  // A surviving Regex the plan preserves, with its Worldbook entry deleted so
  // the plan reaches the preserved Ledger Regex guard.
  function preservedRegexScenario(ledgerRegexId: string) {
    const scenario = bodyPlanScenario([BODY_WORLDBOOK_ENTRY_ID], {
      ledgerRegexId: BODY_REGEX_ID,
      signedBody: true,
    });
    const tavern = scenario.input.snapshot.tavern!;
    const installation = tavern.installation!;
    return {
      ...scenario.input,
      packageContent: new Map([[contentKey, scenario.packageContent]]),
      snapshot: { ...scenario.input.snapshot, tavern: { ...tavern, installation: {
        ...installation,
        packages: installation.packages.map((pkg) => ({
          ...pkg,
          entries: pkg.entries.map((entry) => entry.kind === 'regex'
            ? { ...entry, regexId: ledgerRegexId }
            : entry),
        })),
      } } },
    };
  }

  function bodyRegexPosition(input: ReturnType<typeof preservedRegexScenario>): number {
    return input.snapshot.projection.regexes.findIndex(
      ({ locator }) => locator?.sourceId === BODY_REGEX_ID,
    ) + 1;
  }

  it('reports Ledger Regex A against character Regex B with both IDs and the captured state', () => {
    const input = preservedRegexScenario(LEDGER_REGEX_ID);
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft(input));

    expect(failure.reason).toBe('preserved-regex-id-mismatch');
    expect(failure.subject).toEqual({ packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID });
    expect(failure.evidence).toEqual({
      kind: 'regex-identity',
      basis: 'ledger-recorded-regex-id',
      scope: 'character',
      release: { packageId: BODY_PACKAGE_ID, version: BODY_VERSION, artifactSha256: BODY_ARTIFACT_HASH },
      entryId: BODY_REGEX_ENTRY_ID,
      capture: {
        snapshotId: input.snapshotId,
        installation: { installationId: input.snapshot.tavern!.installation!.installationId, revision: 1 },
      },
      ledger: { status: 'recorded', version: BODY_VERSION, regexId: LEDGER_REGEX_ID },
      // The signed release prefers B; the Ledger assigned A at installation.
      signedRegexId: BODY_REGEX_ID,
      ledgerAssignment: 'reassigned-at-installation',
      candidates: [{
        scope: 'character',
        position: bodyRegexPosition(input),
        regexId: BODY_REGEX_ID,
        claims: [{ packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID }],
        omittedClaimCount: 0,
      }],
      omittedCandidateCount: 0,
      signedContent: { status: 'matches', differingFields: [] },
      standInRejection: null,
      recordedIdObservations: [],
      omittedRecordedIdObservationCount: 0,
    });
  });

  it('accepts a Regex the host installed under another ID than the signed one', () => {
    const input = preservedRegexScenario(LEDGER_REGEX_ID);
    const reassigned = {
      ...input,
      snapshot: {
        ...input.snapshot,
        projection: {
          ...input.snapshot.projection,
          regexes: input.snapshot.projection.regexes.map((regex) => (
            regex.locator?.sourceId === BODY_REGEX_ID
              ? { ...regex, locator: { ...regex.locator, sourceId: LEDGER_REGEX_ID } }
              : regex
          )),
        },
      },
    };

    expect(createWorkshopTavernApplyPlanDraft(reassigned).type).toBe('apply-plan');
  });

  it('keeps Regexes with the same label or ID in other scopes apart from the character Regex', () => {
    const input = preservedRegexScenario(LEDGER_REGEX_ID);
    const character = input.snapshot.projection.regexes.find(
      ({ locator }) => locator?.sourceId === BODY_REGEX_ID,
    )!;
    const sameLabel = (id: string) => ({ id, name: character.locator!.sourceName });
    // Twenty global Regexes and an unusable one precede the one carrying the
    // Ledger ID; every position is the host's.
    const externalRegexes = [
      ...Array.from({ length: 20 }, (_, index) => ({
        scope: 'global' as const,
        position: index + 1,
        ...sameLabel(`01890d57-02d8-4cc1-98a1-1234567894${String(index).padStart(2, '0')}`),
        effectiveEnabled: true,
      })),
      { scope: 'global' as const, position: 21, id: null, name: null, effectiveEnabled: true },
      { scope: 'global' as const, position: 22, ...sameLabel(LEDGER_REGEX_ID), effectiveEnabled: true },
      { scope: 'preset' as const, position: 1, ...sameLabel(LEDGER_REGEX_ID), effectiveEnabled: false },
    ];
    // An unusable character Regex first moves every captured one down a position.
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft({
      ...input,
      snapshot: {
        ...input.snapshot,
        externalRegexes,
        tavern: { ...input.snapshot.tavern!, unusableItems: [{
          scope: 'characterRegexes', position: 1, id: null, name: null, enabled: true,
        }] },
      },
    }));

    expect(failure.evidence).toMatchObject({
      kind: 'regex-identity',
      entryId: BODY_REGEX_ENTRY_ID,
      candidates: [{ scope: 'character', position: bodyRegexPosition(input) + 1, regexId: BODY_REGEX_ID }],
      recordedIdObservations: [
        { scope: 'global', position: 22, regexId: LEDGER_REGEX_ID, claims: [] },
        { scope: 'preset', position: 1, regexId: LEDGER_REGEX_ID, claims: [] },
      ],
      omittedRecordedIdObservationCount: 0,
    });
  });

  it('distinguishes an ambiguous claim from an unreadable Regex identity', () => {
    const input = preservedRegexScenario(BODY_REGEX_ID);
    const position = bodyRegexPosition(input);
    const ambiguous = rejection(() => createWorkshopTavernApplyPlanDraft({
      ...input,
      recognition: {
        ...input.recognition,
        releases: input.recognition.releases.map((release) => ({
          ...release,
          entries: release.entries.map((entry) => entry.entryId === BODY_REGEX_ENTRY_ID
            ? { ...entry, sources: [...entry.sources, { kind: 'regex' as const, sourceIndex: 0 }] }
            : entry),
        })),
      },
    }));
    expect(ambiguous.reason).toBe('regex-ownership-ambiguous');
    expect(ambiguous.evidence).toMatchObject({
      basis: 'one-regex-source-per-entry',
      candidates: [
        { scope: 'character', position, regexId: BODY_REGEX_ID },
        { scope: 'character', position: 1, claims: [{ packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID }] },
      ],
      // Two candidates have no single body to compare.
      signedContent: null,
    });

    const unreadable = rejection(() => createWorkshopTavernApplyPlanDraft({
      ...input,
      snapshot: { ...input.snapshot, projection: {
        ...input.snapshot.projection,
        regexes: input.snapshot.projection.regexes.map((regex, index) => (
          index === position - 1 ? { ...regex, locator: null } : regex
        )),
      } },
    }));
    expect(unreadable.reason).toBe('regex-locator-unavailable');
    expect(unreadable.evidence).toMatchObject({
      basis: 'readable-regex-locator',
      ledger: { status: 'recorded', regexId: BODY_REGEX_ID },
      candidates: [{ scope: 'character', position, regexId: null }],
      signedContent: { status: 'unavailable' },
    });
  });

  it('names the unrecorded Regex and the stand-in rule that refused it', () => {
    const scenario = bodyPlanScenario([], { ledgerRegexId: LEDGER_REGEX_ID, signedBody: false });
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[contentKey, scenario.packageContent]]),
    }));

    expect(failure.reason).toBe('unrecorded-regex-not-signed');
    expect(failure.evidence).toMatchObject({
      kind: 'regex-identity',
      ledger: { status: 'recorded', regexId: LEDGER_REGEX_ID },
      candidates: [{ scope: 'character', regexId: BODY_REGEX_ID }],
      standInRejection: 'marker-regex-not-signed',
      // Content evidence names the differing field, not equal lengths.
      signedContent: { status: 'differs', differingFields: ['replaceString'] },
      recordedIdObservations: [],
    });
  });

  it('states missing source evidence and body state as unavailable, not empty', () => {
    const scenario = bodyPlanScenario();
    expect(sourceRejection({ ...scenario.input, evidenceClosure: null })).toEqual({
      reason: 'source-evidence-unavailable',
      packageId: null,
      entryId: null,
      evidence: {
        kind: 'input-unavailable',
        missing: ['release-evidence-closure'],
        capture: expect.objectContaining({ snapshotId: scenario.input.snapshotId }),
      },
    });

    const failure = rejection(() => createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map(),
    }));
    expect(failure.reason).toBe('package-body-state-unavailable');
    expect(failure.subject).toEqual({ packageId: BODY_PACKAGE_ID, entryId: null });
    expect(failure.evidence).toMatchObject({ kind: 'input-unavailable', missing: ['package-body-state'] });
  });

  it('carries the subject and evidence through the cloned Worker reply', () => {
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft(
      preservedRegexScenario(LEDGER_REGEX_ID),
    ));
    const encoded = encodeWorkshopTavernApplyWorkerResponse(workshopTavernApplyPlanErrorResponse({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'create-apply-plan',
      requestId: 'request_0123456789',
      snapshotId: 'snapshot_body_intent_plan',
      sessionRevision: 3,
    }, failure));
    const data = decodeWorkshopTavernApplyWorkerResponse(structuredClone(encoded));

    expect(data).toMatchObject({
      type: 'error',
      code: 'plan-invalid',
      reason: 'preserved-regex-id-mismatch',
      subject: { packageId: BODY_PACKAGE_ID, entryId: BODY_REGEX_ENTRY_ID },
      evidence: failure.evidence,
    });
    // The exception crosses as its name and text, never its own fields.
    expect(data.type === 'error' && data.exception).toMatchObject({
      name: 'WorkshopTavernApplyPlanFailure',
    });
    expect(data.type === 'error' && Reflect.get(data.exception!, 'subject')).toBeUndefined();
  });

  it('marks evidence that fails its schema as omitted instead of dropping it silently', () => {
    const entryIds = Array.from({ length: 20 }, (_, index) => `entry_${index}`);
    const failure = new WorkshopTavernApplyPlanFailure('installed-inventory-mismatch', {
      subject: { packageId: BODY_PACKAGE_ID, entryId: null },
      // More IDs than the evidence bound: an owner bug the reply must not hide.
      evidence: {
        kind: 'entry-inventory',
        comparison: 'ledger-against-signed',
        release: { packageId: BODY_PACKAGE_ID, version: '1.0.0', artifactSha256: null },
        capture: { snapshotId: 'snapshot_body_intent_plan', installation: null },
        expectedCount: 0,
        observedCount: 20,
        missingEntryIds: [],
        omittedMissingCount: 0,
        unexpectedEntryIds: entryIds,
        omittedUnexpectedCount: 0,
        duplicateEntryIds: [],
        omittedDuplicateCount: 0,
        kindMismatches: [],
        omittedKindMismatchCount: 0,
        orderDiffers: false,
      },
    });
    const encoded = encodeWorkshopTavernApplyWorkerResponse(workshopTavernApplyPlanErrorResponse({
      source: 'daoyuan-workshop-tavern-apply-worker',
      type: 'create-apply-plan',
      requestId: 'request_0123456789',
      snapshotId: 'snapshot_body_intent_plan',
      sessionRevision: 3,
    }, failure));
    const data = decodeWorkshopTavernApplyWorkerResponse(structuredClone(encoded));

    expect(data).not.toHaveProperty('evidence');
    expect(data).toMatchObject({
      reason: 'installed-inventory-mismatch',
      subject: { packageId: BODY_PACKAGE_ID, entryId: null },
      evidenceOmission: {
        reason: 'schema-invalid',
        kind: 'entry-inventory',
        issueCount: 1,
        paths: ['unexpectedEntryIds'],
      },
    });
    // Schema paths only: no rejected value travels.
    expect(JSON.stringify(data.type === 'error' && data.evidenceOmission)).not.toContain('entry_0');
  });
});

describe('Workshop Tavern apply plan with Tavern Helper scripts', () => {
  async function firstScriptInstall(hostInstallsScripts: boolean, unreadableScript = false) {
    const scenario = await entityPlanInput('worldbook', null, true);
    const snapshot = scenario.input.snapshot;
    return {
      ...scenario.input,
      // The capture states whether its host read and can write Helper's collection.
      snapshot: {
        ...snapshot,
        tavern: {
          ...snapshot.tavern!,
          diagnostics: unreadableScript
            ? [{ code: 'third-party-scripts-unreadable' as const }]
            : snapshot.tavern!.diagnostics,
        },
        coverage: {
          ...snapshot.coverage,
          characterScripts: hostInstallsScripts,
        },
      },
    };
  }

  it.each([false, true])('installs scripts in signed order with an unreadable sibling: %s', async (unreadableScript) => {
    const result = createWorkshopTavernApplyPlanDraft(await firstScriptInstall(true, unreadableScript));

    expect(result.plan.target.packages[0]?.entries).toEqual([{
      entryId: CHARACTER_ENTRY_ID,
      kind: 'worldbook',
      enabled: true,
      body: { mode: 'restore-signed' },
    }, {
      entryId: CHARACTER_SCRIPT_ENTRY_ID,
      kind: 'script',
      enabled: CHARACTER_SCRIPT.enabled,
      body: { mode: 'restore-signed' },
    }]);
    expect(result.releaseDocuments).toHaveLength(1);
    // Frame v1 cannot represent a plan naming a script, so it needs the
    // version older hosts reject.
    expect(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId: 'channel_0123456789',
      sessionNonce: 'session_0123456789',
      actionId: 'action_prepare_scripts',
      type: 'prepare-apply',
      plan: result.plan,
      registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) },
      artifacts: [],
    }).schemaVersion).toBe(2);
  });

  it.each([
    { unreadable: false, reason: 'target-scripts-unsupported' },
    { unreadable: true, reason: 'target-scripts-unreadable' },
  ] as const)('distinguishes unavailable script support from unreadable collections ($reason)', async ({ unreadable, reason }) => {
    const input = await firstScriptInstall(false, unreadable);
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft(input));
    expect(workshopTavernApplyPlanRejectionV1(failure)).toEqual({
      reason,
      packageId: CHARACTER_PACKAGE_ID,
      entryId: CHARACTER_SCRIPT_ENTRY_ID,
    });
  });
});
