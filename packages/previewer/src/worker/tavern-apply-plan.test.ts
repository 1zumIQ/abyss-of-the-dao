import { commitDirectSwitch, commitProposalAction, pinRelease } from '../../testing/proposal-actions';
import { createLocalPreviewCoreReplacementSource } from '@daoyuan/previewer/domain/core-originals';
import { localCardSnapshot } from '../../testing/card';
import { createLocalSnapshotFromWorkshopTavern, currentTavernSnapshot, tavernRegex, emptyTavernSnapshot } from '../../testing/tavern-snapshot';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  projectTavernOriginalToWorkshopEntryContent,
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/rules/tavern-projection';

import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernFrameMessageCodec,
  type WorkshopTavernCapturedInstallationSummaryV1,
  type WorkshopTavernCapturedInstallationSummaryV3,
  type WorkshopTavernInstallationSummaryV1,
  type WorkshopTavernRegexV1,
} from '@daoyuan/domain/tavern';
import {
  workshopCharacterPoolSlotPatch,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import {
  workshopTavernMarkerSourceVectorsV1,
  workshopTavernPreservedLedgerRegexVectorsV1,
  workshopTavernRegistryReleaseVectorsV1,
  workshopTavernUnrecordedLedgerRegexVectorsV1,
} from '@daoyuan/rules/tavern-apply/vectors';
import type { CardManifestData } from '@daoyuan/domain/card-manifest';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  createLocalPreviewActualStateV1,
  deepFreezeLocalPreviewValue,
} from '@daoyuan/previewer/domain/actual-state';
import {
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  applyLocalPreviewPackageContentOperationV1,
  createLocalPreviewPackageContentStateV1,
  synchronizeLocalPreviewPackageContentSwitchesV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { evaluateLocalPreviewVerdictV1 } from '@daoyuan/previewer/domain/verdict';
import { localPreviewReplacementTargetKey } from '@daoyuan/previewer/domain/replacements';
import {
  refreshWorkshopPreviewReplacementView,
  workshopPreviewInstalledReplacements,
} from './runtime-replacements';
import { type LocalCardManifestBindingV1 } from '@daoyuan/previewer/domain/card-manifest-binding';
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
import {
  decodeReleaseDocumentWire,
  releaseDocumentWireSchemaV3,
  type ReleaseDocumentEntry,
} from '@daoyuan/domain/registry/release-document';
import {
  partitionPreviewReleaseEntries,
  localPreviewInstallableAddedEntryV1,
} from '@daoyuan/previewer/domain/release-entries';
import {
  createWorkshopTavernApplyPlanDraft as createLogicalPlan,
  createWorkshopTavernApplyPlanResponse,
  createSourcePackages,
  WorkshopTavernApplyPlanFailure,
  workshopTavernApplyPlanRejectionV1,
} from '@daoyuan/previewer/worker/tavern-apply-plan';

import {
  respondToTavernApplyRequest,
  workshopTavernApplyPlanErrorResponse,
} from '@daoyuan/previewer/worker/runtime-tavern-apply';
import {
  decodeWorkshopTavernApplyWorkerResponse,
  encodeWorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import { createLocalPreviewDiffV1 } from '@daoyuan/previewer/domain';
import { WorkshopPreviewProjectionMemo } from './runtime-projection';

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

function regex(index: number, replaceString: string): WorkshopTavernRegexV1 {
  return tavernRegex({
    id: `01890d57-02d8-4cc1-98a1-${String(index + 1).padStart(12, '0')}`,
    scriptName: `Character pool ${index + 1}`,
    enabled: index % 2 === 0,
    findRegex: `CHARACTER_POOL_${index + 1}`,
    replaceString,
  });
}

/** A signed addition of a release fixture; a replacement owns no body. */
function addedEntry(
  release: Readonly<{ hydrated: Readonly<{ document: Readonly<{ entries: Readonly<Record<string, ReleaseDocumentEntry>> }> }> }>
    | null
    | undefined,
  entryId: string,
) {
  return localPreviewInstallableAddedEntryV1(release?.hydrated.document.entries[entryId]);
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

function releaseFixture(
  wire: ReturnType<typeof releaseDocumentWireSchemaV3.parse>,
  documentSha256: string,
  pathSegment: string,
  publishedAt: string,
  contentVersion: 1 | 2 | 4 | 5,
) {
  const { id: packageId, version, displayName } = wire.package;
  const encoded = encodeRegistryCanonicalJson(releaseDocumentWireSchemaV3, wire);
  // A hydrated document is read as current, as the Worker reads verified bytes.
  const document = decodeReleaseDocumentWire(wire);
  // A release installs its additions; a replacement owns no entry or switch.
  const entries = partitionPreviewReleaseEntries(document.entries).installable.map(([entryId, entry]) => ({
    entryId, kind: entry.type, defaultEnabled: entry.defaultEnabled,
  }));
  const kinds = Object.values(document.entries).map(({ type }) => type);
  const count = (kind: typeof kinds[number]) => kinds.filter((candidate) => candidate === kind).length;
  const exactRelease = {
    packageId,
    packageType: packageId.startsWith('mod:') ? 'mod' as const : 'dlc' as const,
    version,
    artifactSha256: document.artifact.sha256,
    entries,
  };
  const hydrated = {
    packageId, version, availability: 'available' as const, document,
    canonicalByteLength: encoded.byteLength, canonicalBytes: encoded.bytes,
  };
  const indexPackage = {
    packageId, type: exactRelease.packageType, availability: 'available' as const, publisher: null,
    releases: [{
      version, availability: 'available' as const, displayName, summary: document.summary, tags: document.tags,
      publishedAt, contentVersion, dependencies: document.dependencies, conflicts: document.conflicts,
      counts: {
        openingPresets: 0, dependencies: Object.keys(document.dependencies).length, conflicts: 0,
        worldbookEntries: count('worldbook'), characterEntries: count('character'), regexEntries: count('regex'),
        scriptEntries: count('script'), styles: 0, assets: Object.keys(document.assets).length,
      },
      thumbnail: null, artifact: document.artifact,
      releaseDocument: {
        pathname: `packages/${pathSegment}/release-document.json`, sha256: documentSha256,
        byteLength: encoded.byteLength, mediaType: 'application/json' as const,
      },
    }],
  };
  return { exactRelease, hydrated, indexPackage };
}

function entityReleaseFixture(kind: 'worldbook' | 'character', extra?: 'script' | 'mvuScope') {
  const withScript = extra === 'script';
  const scoped = extra === 'mvuScope';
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
    contentVersion: scoped ? 5 : 2,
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
        ...(scoped && { operation: 'add' }),
        defaultEnabled: true,
        content: {
          displayName: CHARACTER_DISPLAY_NAME,
          ...(scoped && { mvuScope: 'plot' }),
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
  return releaseFixture(
    document, CHARACTER_DOCUMENT_HASH, 'character-name-fixture', '2026-08-17T00:00:00.000Z', scoped ? 5 : withScript ? 2 : 1,
  );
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
  return releaseFixture(
    document, BODY_DOCUMENT_HASH, 'body-intent-fixture', '2026-08-24T00:00:00.000Z', 1,
  );
}

function installationWithEntityName(
  kind: 'worldbook' | 'character',
  displayName: string,
  packageDisplayName = CHARACTER_PACKAGE_DISPLAY_NAME,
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
      displayName: packageDisplayName,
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
  const definition = addedEntry(release, CHARACTER_ENTRY_ID);
  if (definition?.type !== 'worldbook' && definition?.type !== 'character') {
    throw new TypeError('Expected an entity ReleaseDocument entry');
  }
  const source = { ...definition.content.worldbook, content };
  return createLocalPreviewPackageContentStateV1({
    snapshot: localCardSnapshot('Package body fixture', [source]),
    recognition: {
      packageId: CHARACTER_PACKAGE_ID,
      version: CHARACTER_VERSION,
      artifactSha256Prefix: CHARACTER_ARTIFACT_HASH.slice(0, 16),
      artifactSha256: CHARACTER_ARTIFACT_HASH,
      status: 'available',
      entries: [{
        entryId: CHARACTER_ENTRY_ID,
        sources: [{ kind: 'worldbook', sourceIndex: 0 }],
      }],
      diagnostics: [],
    },
    release: release.hydrated,
  });
}

const CORE_VERSION = '5.2.0';
const POOL_GROUP_ID = 'daoyuan.regex.character_pool';
const POOL_SOURCE_ENTRY_IDS = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(
  ({ sourceEntryId }) => sourceEntryId,
);

/**
 * The exact card as one core: its eight character-pool Regex are built-in
 * entries with their registered Tavern Regex, browsed as one Entry Group.
 */
function fixture(
  addressable = true,
  installation: WorkshopTavernCapturedInstallationSummaryV1 | null = null,
  observation: 'custom' | 'source' = 'custom',
  entityRelease: ReturnType<typeof entityReleaseFixture> | null = null,
  installedTitle?: string,
) {
  const sourceRegexes = Array.from({ length: 8 }, (_, index) => (
    regex(index, `legacy-${index}`)
  ));
  const currentRegexes = observation === 'source'
    ? sourceRegexes
    : sourceRegexes.map((source, index) => (
        index === 0 ? { ...source, replaceString: 'custom-0' } : source
      ));
  const manifest: CardManifestData = {
    coreVersion: CORE_VERSION,
    source: {
      catalogVersion: 'v52',
      formalName: 'Pool plan fixture',
      aliases: [],
      contentHash: `sha256:${'b'.repeat(64)}`,
    },
    entries: sourceRegexes.map((tavernRegex, index) => ({
      entryId: POOL_SOURCE_ENTRY_IDS[index]!,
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
    })),
    entryGroups: [{
      id: POOL_GROUP_ID,
      displayName: 'Character pools',
      description: '',
      memberEntryIds: [...POOL_SOURCE_ENTRY_IDS],
    }],
  };
  const installedEntityPackage = entityRelease === null
    ? undefined
    : installation?.packages.find(
        ({ packageId }) => packageId === entityRelease.exactRelease.packageId,
      );
  const installedEntityEntry = installedEntityPackage?.entries[0];
  const entityDefinition = addedEntry(entityRelease, CHARACTER_ENTRY_ID);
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
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_pool_apply_plan',
    cardName: manifest.source.formalName,
    installation,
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
              installedTitle ?? formatWorkshopManagedEntryMarkerV1({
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
    regexes: capturedPoolRegexes(currentRegexes),
  });
  const binding = poolBinding(manifest, currentRegexes, addressable);
  const recognition: InstalledPackageRecognitionV1 =
    installedEntityPackage === undefined || installedEntityEntry === undefined
      ? { releases: [] }
      : {
          releases: [{
            packageId: installedEntityPackage.packageId,
            version: installedEntityPackage.version,
            artifactSha256Prefix:
              installedEntityPackage.artifactSha256.slice(0, 16),
            artifactSha256: installedEntityPackage.artifactSha256,
            status: 'available',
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
    sourceRegexes,
    manifest,
    recognition,
    snapshot,
    actual,
  };
}

/** The exact binding of the pool card: each slot found at its capture index, unless unaddressable. */
function poolBinding(
  manifest: CardManifestData,
  currentRegexes: readonly WorkshopTavernRegexV1[],
  addressable = true,
  sourceRegexes: readonly WorkshopTavernRegexV1[] = manifest.entries.map((entry) => (
    (entry as Readonly<{ tavernRegex?: WorkshopTavernRegexV1 }>).tavernRegex!
  )),
): LocalCardManifestBindingV1 {
  return {
    status: 'exact',
    coreVersion: manifest.coreVersion,
    cardManifestHash: `sha256:${'c'.repeat(64)}`,
    manifest,
    entries: POOL_SOURCE_ENTRY_IDS.map((entryId, index) => (
      !addressable && index === 0
        ? {
            entryId,
            kind: 'regex' as const,
            status: 'unmatched' as const,
            sourceIndex: null,
            enabled: null,
            diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_UNMATCHED' as const }],
          }
        : {
            entryId,
            kind: 'regex' as const,
            status: canonicalJsonEquals(currentRegexes[index], sourceRegexes[index])
              ? 'exact' as const
              : 'modified' as const,
            sourceIndex: index,
            enabled: currentRegexes[index]!.enabled,
            diagnostics: canonicalJsonEquals(currentRegexes[index], sourceRegexes[index])
              ? []
              : [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const }],
          }
    )),
    diagnostics: [],
  };
}

/** Resolver and release-default ports that select exactly the given releases. */
function actionPorts(
  releases: readonly ReturnType<typeof releaseFixture>['exactRelease'][] = [],
  coreDefaults: readonly Readonly<{ entryId: string; defaultEnabled: boolean }>[] = [],
) {
  return {
    resolver: {
      resolve: async () => ({
        status: 'resolved' as const,
        packages: releases.map(({ packageId, packageType, version, artifactSha256 }) => ({
          packageId, packageType, version, artifactSha256,
        })),
        diagnosticCodes: [],
      }),
    },
    releaseDefaults: {
      hydrate: async () => ({
        status: 'complete' as const,
        releases: [...releases],
        coreDefaults: [...coreDefaults],
      }),
    },
  };
}

const noReplacements = {
  proposed: null, comparisons: new Map(), observed: new Map(), restores: new Set<string>(), resets: new Map(), restorable: new Set<string>(),
  plan: { status: 'planned', replacements: [] },
} as const;

function planInput(
  input: Readonly<{
    snapshot: LocalSnapshotV1;
    manifest: CardManifestData;
    binding: LocalCardManifestBindingV1;
    recognition: InstalledPackageRecognitionV1;
    closure: HydratedReleaseDocumentClosureV1;
  }>,
  proposal: LocalPreviewProposalStateV1,
) {
  return {
    mode: 'proposal' as const,
    replacements: noReplacements,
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
      cardManifests: [],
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
  extra?: 'script' | 'mvuScope',
  installedTitle?: string,
) {
  const release = entityReleaseFixture(kind, extra);
  const input = fixture(true, installation, 'source', release, installedTitle);
  const baseline = createLocalPreviewProposalStateV1(input.actual);
  const proposal = installation === null
    ? await commitProposalAction(baseline, {
        actionId: 'select-entity-release',
        action: pinRelease(release.exactRelease),
        ...actionPorts([release.exactRelease]),
      })
    : baseline;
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

function recognizedBodyRelease(entries: InstalledPackageRecognitionV1['releases'][number]['entries']) {
  return {
    packageId: BODY_PACKAGE_ID, version: BODY_VERSION,
    artifactSha256Prefix: BODY_ARTIFACT_HASH.slice(0, 16), artifactSha256: BODY_ARTIFACT_HASH,
    status: 'available',
    entries, diagnostics: [],
  } as const;
}

function capturedPoolRegexes(regexes: readonly WorkshopTavernRegexV1[]) {
  return regexes.map((regex, index) => ({ sourceId: `regex-source-${index + 1}`, managed: null, regex }));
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
  const worldbookDefinition = addedEntry(release, BODY_WORLDBOOK_ENTRY_ID);
  const regexDefinition = addedEntry(release, BODY_REGEX_ENTRY_ID);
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
    ...emptyTavernSnapshot(),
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
    regexes: [...capturedPoolRegexes(base.currentRegexes), {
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
  const recognitionRelease = recognizedBodyRelease([{
      entryId: BODY_WORLDBOOK_ENTRY_ID,
      sources: [{ kind: 'worldbook', sourceIndex: 0 }],
    }, {
      entryId: BODY_REGEX_ENTRY_ID,
      sources: [{
        kind: 'regex',
        sourceIndex: base.currentRegexes.length,
      }],
    }]);
  const physicalRelease = {
    ...recognitionRelease,
    entries: recognitionRelease.entries.filter(({ entryId }) => !missingEntries.includes(entryId)),
  };
  const recognition: InstalledPackageRecognitionV1 = {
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
  const manifest = base.manifest;
  const binding: LocalCardManifestBindingV1 = {
    ...base.binding,
  };
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  const proposal = missingEntries.length > 0 || unrecordedRegex !== null
    ? createLocalPreviewProposalStateV1(actual)
    : commitDirectSwitch(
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
    manifest,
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
  const worldbookDefinition = addedEntry(release, BODY_WORLDBOOK_ENTRY_ID);
  const regexDefinition = addedEntry(release, BODY_REGEX_ENTRY_ID);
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
    ...emptyTavernSnapshot(),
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
    regexes: [...capturedPoolRegexes(base.currentRegexes), ...(kind === 'regex'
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
  });
  const recognition: InstalledPackageRecognitionV1 = {
    releases: [recognizedBodyRelease([{
        entryId,
        sources: [{
          kind,
          sourceIndex: kind === 'regex' ? base.currentRegexes.length : 0,
        }],
      }])],
  };
  return {
    entryId,
    input: {
      index: {
        schemaVersion: RegistryIndexSchemaVersion,
        openingDirectory: null,
        cardManifests: [base.manifest],
        packages: [release.indexPackage],
      } as RegistryIndex,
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

async function unmanagedRegexRemovalScenario(yanked = false) {
  const sourceRelease = bodyReleaseFixture();
  const regexDefinition = addedEntry(sourceRelease, BODY_REGEX_ENTRY_ID);
  if (regexDefinition?.type !== 'regex') {
    throw new TypeError('Expected Regex removal fixture');
  }
  const { operation: _operation, ...regexWire } = regexDefinition;
  const document = releaseDocumentWireSchemaV3.parse({
    ...sourceRelease.hydrated.document,
    entries: { [BODY_REGEX_ENTRY_ID]: regexWire },
    ordering: {
      ...sourceRelease.hydrated.document.ordering,
      worldbookOrder: [],
      regexOrder: [BODY_REGEX_ENTRY_ID],
    },
  });
  const release = releaseFixture(document, BODY_DOCUMENT_HASH, 'body-intent-fixture', '2026-08-24T00:00:00.000Z', 1);
  const base = fixture(true, null, 'source');
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_unmanaged_regex_removal',
    cardName: base.manifest.source.formalName,
    regexes: [...capturedPoolRegexes(base.currentRegexes), {
      sourceId: 'unmanaged_regex_body_intent',
      managed: null,
      regex: projectWorkshopDymodRegexToTavernV1(
        regexDefinition.content,
        bodyEntryMarker(BODY_REGEX_ENTRY_ID),
        BODY_REGEX_ID,
        true,
      ),
    }],
  });
  const recognized = recognizedBodyRelease([{
    entryId: BODY_REGEX_ENTRY_ID,
    sources: [{ kind: 'regex', sourceIndex: base.currentRegexes.length }],
  }]);
  const recognition: InstalledPackageRecognitionV1 = {
    releases: [yanked ? { ...recognized, status: 'yanked' } : recognized],
  };
  const closure: HydratedReleaseDocumentClosureV1 = {
    ...completeClosure(),
    releases: [{ ...release.hydrated, availability: yanked ? 'yanked' : 'available' }],
    usage: {
      releases: 1,
      releaseDocumentBytes: release.hydrated.canonicalBytes.byteLength,
      entries: 1,
    },
  };
  const binding: LocalCardManifestBindingV1 = {
    ...base.binding,
  };
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  const proposal = await commitProposalAction(
    createLocalPreviewProposalStateV1(actual),
    {
      actionId: 'remove-unmanaged-regex-package',
      action: { kind: 'remove-package', packageId: BODY_PACKAGE_ID },
      ...actionPorts(),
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
        packages: [{ ...release.indexPackage, releases: release.indexPackage.releases.map(item => ({
          ...item, availability: yanked ? 'yanked' : 'available',
        })) }],
      } as RegistryIndex,
      evidenceClosure: closure,
    },
  };
}

const DLC_PACKAGE_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const OWNER_PACKAGE_ID = 'dlc:daoyuan.replacement_owner_fixture';
const OWNER_ENTRY_ID = 'entry_018f0000-0000-7000-8000-000000000701';
const PROVIDER_B_PACKAGE_ID = 'dlc:daoyuan.replacement_provider_b';
const PROVIDER_C_PACKAGE_ID = 'dlc:daoyuan.replacement_provider_c';

function poolPatchEntryId(index: number): string {
  return `entry_018f0000-0000-7000-8000-0000000006${String(index).padStart(2, '0')}`;
}

type ReplacementFixtureEntry = Readonly<{
  entryId: string;
  kind: 'regex' | 'worldbook';
  target: Readonly<{ packageId: string; entryId: string }>;
  patch: readonly unknown[];
}>;

/** A signed EC 4 release: optional Worldbook additions and in-place replacements. */
function replacementReleaseFixture(input: Readonly<{
  packageId: string;
  version: string;
  hash: string;
  dependencies: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
  additions?: Readonly<Record<string, unknown>>;
  replacements: readonly ReplacementFixtureEntry[];
}>) {
  const name = input.packageId.slice(input.packageId.indexOf(':') + 1);
  const wire = releaseDocumentWireSchemaV3.parse({
    schemaVersion: 3,
    contentVersion: 4,
    openingPresets: {},
    package: {
      type: input.packageId.startsWith('mod:') ? 'mod' : 'dlc',
      id: input.packageId,
      name,
      version: input.version,
      displayName: `Fixture ${name}`,
    },
    summary: 'In-place replacement fixture',
    tags: ['gameplay'],
    artifact: {
      sha256: input.hash.repeat(64).slice(0, 64),
      byteLength: 1_024,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
    dependencies: input.dependencies,
    conflicts: input.conflicts ?? {},
    entries: {
      ...input.additions,
      ...Object.fromEntries(input.replacements.map(({ entryId, kind, target, patch }) => [entryId, {
        type: kind,
        operation: 'replace',
        target,
        patch,
      }])),
    },
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: Object.keys(input.additions ?? {}),
      regexOrder: [],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  return releaseFixture(
    wire,
    input.hash.repeat(64).slice(0, 64).replace(/^./u, 'e'),
    name,
    '2026-12-01T00:00:00.000Z',
    4,
  );
}

/** The official character-pool DLC of the fixture core: eight Regex patches, zero additions. */
function characterPoolDlcFixture() {
  return replacementReleaseFixture({
    packageId: DLC_PACKAGE_ID,
    version: CORE_VERSION,
    hash: '7',
    dependencies: { 'daoyuan.core': CORE_VERSION },
    replacements: POOL_SOURCE_ENTRY_IDS.map((entryId, index) => ({
      entryId: poolPatchEntryId(index),
      kind: 'regex',
      target: { packageId: 'daoyuan.core', entryId },
      patch: [...workshopCharacterPoolSlotPatch(CORE_VERSION, index)],
    })),
  });
}

/** The reviewed body the DLC writes into one slot. */
function poolSlotRegex(source: WorkshopTavernRegexV1, index: number): WorkshopTavernRegexV1 {
  const [find, replace] = workshopCharacterPoolSlotPatch(CORE_VERSION, index);
  return { ...source, findRegex: find.value, replaceString: replace.value };
}

function poolSlotExpected(source: WorkshopTavernRegexV1, index: number) {
  const original = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: source });
  const [find, replace] = workshopCharacterPoolSlotPatch(CORE_VERSION, index);
  return { original, expected: { ...(original as object), findRegex: find.value, replaceString: replace.value } };
}

function ledgerWithReplacements(
  packages: readonly ReturnType<typeof replacementReleaseFixture>[],
  replacements: WorkshopTavernCapturedInstallationSummaryV3['replacements'],
): WorkshopTavernCapturedInstallationSummaryV3 {
  return {
    installationId: '01890d57-02d8-4cc1-98a1-123456789777',
    revision: 2,
    registry: { trustDomain: 'preview', generation: '1', indexSha256: 'a'.repeat(64) },
    planHash: '6'.repeat(64),
    packages: packages.map(({ hydrated, indexPackage }) => ({
      packageId: hydrated.packageId,
      displayName: hydrated.document.package.displayName,
      installationOwnership: 'manual' as const,
      version: hydrated.version,
      artifactSha256: hydrated.document.artifact.sha256,
      releaseDocumentSha256: indexPackage.releases[0]!.releaseDocument.sha256,
      entries: [],
    })),
    replacements: [...replacements],
  };
}

/**
 * The pool card in a current Tavern capture: optionally with the DLC in its
 * Ledger, and Regex slots carrying the given bodies.
 */
function poolScenario(options: Readonly<{
  installedDlc?: boolean;
  editFirstSlot?: boolean;
  slots?: 'original' | 'reviewed';
  /** The core version the Ledger records the slots' content was computed from. */
  recordedCoreVersion?: string;
}> = {}) {
  const base = fixture(true, null, 'source');
  const dlc = characterPoolDlcFixture();
  const declarations = POOL_SOURCE_ENTRY_IDS.map((entryId, index) => ({
    target: { packageId: 'daoyuan.core', entryId },
    kind: 'regex' as const,
    ownerVersion: options.recordedCoreVersion ?? CORE_VERSION,
    declarations: [{ packageId: DLC_PACKAGE_ID, version: CORE_VERSION, entryId: poolPatchEntryId(index) }],
  }));
  const slots = (options.slots ?? (options.installedDlc ? 'reviewed' : 'original')) === 'reviewed'
    ? base.sourceRegexes.map(poolSlotRegex)
    : base.sourceRegexes;
  const currentRegexes = options.editFirstSlot
    ? slots.map((slot, index) => (index === 0 ? { ...slot, replaceString: 'locally edited' } : slot))
    : slots;
  const snapshot = createLocalSnapshotFromWorkshopTavern({
    ...currentTavernSnapshot(),
    snapshotId: 'snapshot_pool_replacement_plan',
    cardName: base.manifest.source.formalName,
    installation: options.installedDlc ? ledgerWithReplacements([dlc], declarations) : null,
    regexes: capturedPoolRegexes(currentRegexes),
  });
  const binding = poolBinding(base.manifest, currentRegexes, true, base.sourceRegexes);
  const recognition: InstalledPackageRecognitionV1 = { releases: [] };
  const closure: HydratedReleaseDocumentClosureV1 = {
    ...completeClosure(),
    releases: [dlc.hydrated],
    usage: { releases: 1, releaseDocumentBytes: dlc.hydrated.canonicalBytes.byteLength, entries: 8 },
  };
  const core = createLocalPreviewCoreReplacementSource(binding, snapshot);
  const installed = workshopPreviewInstalledReplacements({ snapshot, core, closure });
  const actual = createLocalPreviewActualStateV1({ snapshot, binding, recognition, closure, replacements: installed });
  return { ...base, dlc, snapshot, binding, recognition, closure, core, installed, actual, currentRegexes };
}

type ProposalDraftInput = Extract<Parameters<typeof createWorkshopTavernApplyPlanDraft>[0], { mode: 'proposal' }>;

/** Derives what the Worker derives after a commit: the replacement preview and its content hashes. */
async function withReplacements(
  input: ProposalDraftInput,
  restores: readonly Readonly<{ packageId: string; entryId: string }>[] = [],
) {
  const core = createLocalPreviewCoreReplacementSource(input.binding, input.snapshot);
  const view = await refreshWorkshopPreviewReplacementView({
    snapshot: input.snapshot,
    binding: input.binding,
    proposal: input.proposal,
    evidenceClosure: input.evidenceClosure,
    packageContent: input.packageContent,
    packageIntents: new Map(),
    replacements: {
      core,
      installed: workshopPreviewInstalledReplacements({
        snapshot: input.snapshot,
        core,
        closure: input.evidenceClosure,
      }),
      restores: new Set(restores.map((target) => localPreviewReplacementTargetKey(target))),
    },
  });
  return { input: { ...input, replacements: view }, view };
}

function poolPlanInput(
  scenario: ReturnType<typeof poolScenario>,
  proposal: LocalPreviewProposalStateV1,
  releases: readonly ReturnType<typeof replacementReleaseFixture>[] = [scenario.dlc],
): ProposalDraftInput {
  const input = planInput(scenario, proposal);
  return {
    ...input,
    index: { ...input.index, packages: releases.map(({ indexPackage }) => indexPackage) } as RegistryIndex,
    evidenceClosure: {
      ...completeClosure(),
      releases: releases.map(({ hydrated }) => hydrated),
      usage: {
        releases: releases.length,
        releaseDocumentBytes: releases.reduce((sum, { hydrated }) => sum + hydrated.canonicalBytes.byteLength, 0),
        entries: 8,
      },
    },
  };
}

/** Mod A adds one Worldbook entry; providers B and C patch it in place. */
function packageTargetReleases(patches: Readonly<{ b: readonly unknown[]; c: readonly unknown[] }>) {
  const owner = replacementReleaseFixture({
    packageId: OWNER_PACKAGE_ID,
    version: '1.0.0',
    hash: 'a1',
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    additions: {
      [OWNER_ENTRY_ID]: {
        type: 'worldbook',
        operation: 'add',
        defaultEnabled: true,
        content: { displayName: 'Owner Worldbook', worldbook: characterWorldbookSource(), images: [] },
      },
    },
    replacements: [],
  });
  const provider = (packageId: string, hash: string, entryId: string, patch: readonly unknown[]) => (
    replacementReleaseFixture({
      packageId,
      version: '1.0.0',
      hash,
      dependencies: { [OWNER_PACKAGE_ID]: '^1.0.0' },
      replacements: [{
        entryId,
        kind: 'worldbook',
        target: { packageId: OWNER_PACKAGE_ID, entryId: OWNER_ENTRY_ID },
        patch,
      }],
    })
  );
  return {
    owner,
    b: provider(PROVIDER_B_PACKAGE_ID, 'b2', 'entry_018f0000-0000-7000-8000-000000000702', patches.b),
    c: provider(PROVIDER_C_PACKAGE_ID, 'c3', 'entry_018f0000-0000-7000-8000-000000000703', patches.c),
  };
}

async function packageTargetPlan(
  order: readonly ('owner' | 'b' | 'c')[],
  patches: Readonly<{ b: readonly unknown[]; c: readonly unknown[] }>,
) {
  const scenario = poolScenario({ slots: 'original' });
  const releases = packageTargetReleases(patches);
  const selected = order.map((key) => releases[key]);
  const proposal = await commitProposalAction(
    createLocalPreviewProposalStateV1(scenario.actual),
    {
      actionId: `install-${order.join('-')}`,
      action: {
        kind: 'package-batch',
        actions: selected.map(({ exactRelease }) => ({
          kind: 'add-package' as const,
          packageId: exactRelease.packageId,
          packageType: exactRelease.packageType,
        })),
      },
      ...actionPorts(selected.map(({ exactRelease }) => exactRelease)),
    },
  );
  return withReplacements(poolPlanInput(scenario, proposal, selected));
}

describe('Workshop Tavern built-in switch plan', () => {
  it('applies an unrelated package while leaving an unavailable built-in entry untouched', async () => {
    const release = entityReleaseFixture('worldbook');
    const base = fixture(false, null, 'source', release);
    const proposal = await commitProposalAction(
      createLocalPreviewProposalStateV1(base.actual),
      {
        actionId: 'install-with-unrelated-unavailable-builtins',
        action: pinRelease(release.exactRelease),
        ...actionPorts([release.exactRelease]),
      },
    );

    const input = planInput(base, proposal);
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
    expect(result.plan.target.replacements).toEqual([]);
  });

  it('plans a built-in Regex switch alone, with its captured identity and no body', () => {
    const input = fixture(true, null, 'custom');
    const proposal = commitDirectSwitch(
      createLocalPreviewProposalStateV1(input.actual),
      {
        actionId: 'enable-first-slot',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'core', id: 'daoyuan.core' },
          entryId: POOL_SOURCE_ENTRY_IDS[1]!,
          enabled: !input.currentRegexes[1]!.enabled,
        },
      },
    );

    const { plan } = createWorkshopTavernApplyPlanDraft(planInput(input, proposal));
    const state = {
      sourceId: 'regex-source-2',
      entryId: POOL_SOURCE_ENTRY_IDS[1],
      sourceIdentity: {
        id: input.currentRegexes[1]!.id,
        scriptName: input.currentRegexes[1]!.scriptName,
      },
    };
    expect(plan.source.cardRegexes).toEqual([{ ...state, enabled: input.currentRegexes[1]!.enabled }]);
    expect(plan.target.cardRegexes).toEqual([{ ...state, enabled: !input.currentRegexes[1]!.enabled }]);
    // A locally modified slot keeps its body: no switch plan carries one.
    expect(JSON.stringify(plan)).not.toContain('custom-0');
    expect(plan.target.replacements).toEqual([]);
  });

  it('rejects a switch on a built-in entry the capture cannot address', () => {
    const input = fixture(false, null, 'source');
    const baseline = createLocalPreviewProposalStateV1(input.actual);
    const proposal = {
      ...baseline,
      core: {
        ...baseline.core!,
        entries: baseline.core!.entries.map((entry) => (
          entry.entryId === POOL_SOURCE_ENTRY_IDS[0] ? { ...entry, enabled: true } : entry
        )),
      },
    } as LocalPreviewProposalStateV1;
    expect(() => createWorkshopTavernApplyPlanDraft(planInput(input, proposal)))
      .toThrow(expect.objectContaining({ reason: 'card-recognition-invalid' }));
  });
});

describe('Workshop Tavern in-place replacement plan', () => {
  it('installs the eight-patch character-pool DLC with zero physical additions', async () => {
    const scenario = poolScenario();
    const proposal = await commitProposalAction(
      createLocalPreviewProposalStateV1(scenario.actual),
      {
        actionId: 'install-character-pool-dlc',
        action: { kind: 'add-package', packageType: 'dlc', packageId: DLC_PACKAGE_ID },
        ...actionPorts(),
      },
    );
    const { input, view } = await withReplacements(poolPlanInput(scenario, proposal, []));
    expect(view.proposed?.issues).toEqual([]);
    // Every slot still holds its published original: a newly patched entry is never a local edit.
    expect([...view.observed.values()]).toEqual(Array(8).fill('exact'));

    const result = createWorkshopTavernApplyPlanDraft(input);

    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.target.installedBuiltinDlcs).toEqual([DLC_PACKAGE_ID]);
    const expected = await Promise.all(POOL_SOURCE_ENTRY_IDS.map(async (entryId, index) => {
      const target = { packageId: 'daoyuan.core', entryId };
      return {
        target,
        kind: 'regex',
        declarations: [{ packageId: DLC_PACKAGE_ID, version: CORE_VERSION, entryId }],
        contentSha256: await workshopReplacementContentSha256({
          target,
          kind: 'regex',
          content: poolSlotExpected(scenario.sourceRegexes[index]!, index).expected,
        }),
        write: 'reconcile',
      };
    }));
    expect(result.plan.target.replacements).toEqual(
      [...expected].sort((left, right) => (left.target.entryId < right.target.entryId ? -1 : 1)),
    );
    expect(result.plan.source.replacements).toEqual([]);
    expect(result.plan.target.cardRegexes).toEqual([]);
    expect(result.plan.evidence).toEqual([]);
    // The plan carries hashes, never the patched bodies.
    expect(JSON.stringify(result.plan)).not.toContain('replaceString');
  });

  it('keeps an installed DLC in step without rewriting edits, and restores only on request', async () => {
    const scenario = poolScenario({ installedDlc: true, editFirstSlot: true });
    expect(scenario.actual.core?.entries.find(({ entryId }) => entryId === POOL_SOURCE_ENTRY_IDS[1]))
      .toMatchObject({ bindingStatus: 'exact' });
    const proposal = createLocalPreviewProposalStateV1(scenario.actual);
    const first = { packageId: 'daoyuan.core', entryId: POOL_SOURCE_ENTRY_IDS[0]! };

    const kept = await withReplacements(poolPlanInput(scenario, proposal));
    expect(kept.view.observed.get(localPreviewReplacementTargetKey(first))).toBe('modified');
    expect([...kept.view.observed.values()].filter((value) => value === 'exact')).toHaveLength(7);
    const keptPlan = createWorkshopTavernApplyPlanDraft(kept.input).plan;
    expect(keptPlan.source.packages).toEqual([expect.objectContaining({
      release: expect.objectContaining({ packageId: DLC_PACKAGE_ID }),
      entries: [],
    })]);
    expect(keptPlan.source.replacements).toHaveLength(8);
    expect(keptPlan.target.replacements.map(({ write }) => write)).toEqual(Array(8).fill('reconcile'));

    const restored = await withReplacements(poolPlanInput(scenario, proposal), [first]);
    expect(restored.view.restores).toEqual(new Set([localPreviewReplacementTargetKey(first)]));
    const restoredPlan = createWorkshopTavernApplyPlanDraft(restored.input).plan;
    expect(restoredPlan.target.replacements.find(({ target }) => target.entryId === first.entryId))
      .toMatchObject({ write: 'restore' });
    expect(restoredPlan.target.replacements.filter(({ write }) => write === 'restore')).toHaveLength(1);
    expect(restoredPlan.target.replacements.map(({ contentSha256 }) => contentSha256))
      .toEqual(keptPlan.target.replacements.map(({ contentSha256 }) => contentSha256));

    // A restore of a slot that holds its expected content changes nothing.
    const second = { packageId: 'daoyuan.core', entryId: POOL_SOURCE_ENTRY_IDS[1]! };
    const ignored = await withReplacements(poolPlanInput(scenario, proposal), [second]);
    expect(ignored.view.restores.size).toBe(0);
  });

  it('names the recorded and the final core version when the card was replaced', async () => {
    const scenario = poolScenario({ installedDlc: true, slots: 'original', recordedCoreVersion: '5.1.0' });
    const proposal = await commitProposalAction(
      createLocalPreviewProposalStateV1(scenario.actual),
      {
        actionId: 'remove-character-pool-dlc-after-card-replacement',
        action: { kind: 'remove-package', packageId: DLC_PACKAGE_ID },
        ...actionPorts([]),
      },
    );
    const { input } = await withReplacements(poolPlanInput(scenario, proposal));

    const result = createWorkshopTavernApplyPlanDraft(input);

    expect(result.plan.source.replacements.map(({ ownerVersion }) => ownerVersion)).toEqual(Array(8).fill('5.1.0'));
    // The host recomputes each target from the final card's original and writes it.
    expect(result.plan.target.coreVersion).toBe(CORE_VERSION);
    expect(result.plan.target.replacements.map(({ write }) => write)).toEqual(Array(8).fill('reconcile'));
  });

  it('restores each original when the last provider leaves while the core stays', async () => {
    const scenario = poolScenario({ installedDlc: true });
    const proposal = await commitProposalAction(
      createLocalPreviewProposalStateV1(scenario.actual),
      {
        actionId: 'remove-character-pool-dlc',
        action: { kind: 'remove-package', packageId: DLC_PACKAGE_ID },
        ...actionPorts([]),
      },
    );
    const { input } = await withReplacements(poolPlanInput(scenario, proposal));

    const result = createWorkshopTavernApplyPlanDraft(input);

    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.target.replacements).toHaveLength(8);
    for (const [index, replacement] of result.plan.target.replacements.entries()) {
      const slot = (POOL_SOURCE_ENTRY_IDS as readonly string[]).indexOf(replacement.target.entryId);
      expect(replacement).toEqual({
        target: { packageId: 'daoyuan.core', entryId: POOL_SOURCE_ENTRY_IDS[slot] },
        kind: 'regex',
        declarations: [],
        contentSha256: await workshopReplacementContentSha256({
          target: replacement.target,
          kind: 'regex',
          content: poolSlotExpected(scenario.sourceRegexes[slot]!, slot).original,
        }),
        write: 'reconcile',
      });
      expect(index).toBeLessThan(8);
    }
    // The leaving provider's signed release lets the host compare the source side.
    expect(result.plan.evidence).toEqual([expect.objectContaining({ packageId: DLC_PACKAGE_ID })]);
  });

  it('force-restores legacy pool templates when injection leaves without Ledger replacements', async () => {
    const scenario = poolScenario({ installedDlc: false, slots: 'reviewed' });
    expect(scenario.actual.core?.entries.filter(({ bindingStatus }) => bindingStatus === 'modified')).toEqual([]);
    expect(scenario.actual.core?.installedBuiltinDlcs).toContain(DLC_PACKAGE_ID);

    const baseProposal = createLocalPreviewProposalStateV1(scenario.actual);
    const proposal = {
      ...baseProposal,
      core: {
        ...baseProposal.core!,
        installedBuiltinDlcs: (scenario.actual.core?.installedBuiltinDlcs ?? []).filter(id => id !== DLC_PACKAGE_ID),
      },
    };
    const { input, view } = await withReplacements(poolPlanInput(scenario, proposal));
    const draft = createWorkshopTavernApplyPlanDraft(input);
    const diff = createLocalPreviewDiffV1(proposal, view);
    expect(diff.nodes.flatMap(node => node.entries.filter(entry => entry.change === 'content-changed')
      .map(entry => entry.entryId)).sort()).toEqual([...POOL_SOURCE_ENTRY_IDS].sort());

    expect(draft.plan.source.replacements).toEqual([]);
    expect(draft.plan.target.replacements).toHaveLength(8);
    expect(draft.plan.target.replacements.every(({ declarations, write }) => (
      declarations.length === 0 && write === 'restore'
    ))).toBe(true);
  });

  it('retains the exact patch provider after its last physical addition was deleted', () => {
    const entryId = 'entry_018f0000-0000-7000-8000-000000000702';
    const target = { packageId: 'daoyuan.core', entryId: POOL_SOURCE_ENTRY_IDS[0]! };
    const provider = replacementReleaseFixture({
      packageId: PROVIDER_B_PACKAGE_ID, version: '1.0.0', hash: 'b2', dependencies: { 'daoyuan.core': CORE_VERSION },
      additions: { [OWNER_ENTRY_ID]: {
        type: 'worldbook', operation: 'add', defaultEnabled: true,
        content: { displayName: 'Lore', worldbook: characterWorldbookSource(), images: [] },
      } },
      replacements: [{ entryId, kind: 'regex', target, patch: [{ op: 'replace', path: '/replaceString', value: 'Edited' }] }],
    });
    const ledger = ledgerWithReplacements([provider], [{
      target, kind: 'regex', ownerVersion: CORE_VERSION,
      declarations: [{ packageId: PROVIDER_B_PACKAGE_ID, version: '1.0.0', entryId }],
    }]);
    ledger.packages[0]!.entries.push({ entryId: OWNER_ENTRY_ID, kind: 'worldbook', displayName: 'Lore', images: [] });
    const scenario = poolScenario();
    const input = poolPlanInput(scenario, createLocalPreviewProposalStateV1(scenario.actual), [provider]);
    const snapshot = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(), snapshotId: 'snapshot_missing_addition', cardName: scenario.manifest.source.formalName,
      installation: ledger,
    });
    expect(createSourcePackages({ ...input, snapshot }, new Set())).toMatchObject([{
      release: { packageId: PROVIDER_B_PACKAGE_ID, version: '1.0.0' }, entries: [], contentVersion: 4,
    }]);
  });

  it('rejects a Ledger declaration without the recorded provider release before Save', () => {
    const scenario = poolScenario({ installedDlc: true });
    const input = poolPlanInput(scenario, createLocalPreviewProposalStateV1(scenario.actual));
    const snapshot = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(), snapshotId: 'snapshot_missing_provider', cardName: scenario.manifest.source.formalName,
      installation: { ...scenario.snapshot.tavern!.installation!, packages: [] },
    });
    expect(sourceRejection({ ...input, snapshot })).toMatchObject({
      reason: 'source-evidence-unavailable', packageId: DLC_PACKAGE_ID, entryId: poolPatchEntryId(0),
    });
  });

  it('restores the core when a withdrawn patch-only provider has no physical markers', async () => {
    const scenario = poolScenario({ installedDlc: true });
    const gap: HydratedReleaseDocumentClosureV1 = {
      ...completeClosure(),
      status: 'unverified-withdrawn',
      withdrawn: [{ packageId: DLC_PACKAGE_ID, version: CORE_VERSION, verification: 'unverified-withdrawn' }],
    };
    const actual = createLocalPreviewActualStateV1({ ...scenario, closure: gap, replacements: null });
    // An unverified external installation must never also be inferred from the legacy slot bodies.
    expect(actual.core?.installedBuiltinDlcs ?? []).not.toContain(DLC_PACKAGE_ID);
    const proposal = await commitProposalAction(createLocalPreviewProposalStateV1(actual), {
      actionId: 'remove-withdrawn-dlc',
      action: { kind: 'remove-package', packageId: DLC_PACKAGE_ID },
      ...actionPorts([]),
    });
    const base = poolPlanInput(scenario, proposal);
    const release = scenario.dlc.indexPackage.releases[0]!;
    const { input } = await withReplacements({
      ...base,
      evidenceClosure: gap,
      index: {
        ...base.index,
        packages: [{
          packageId: DLC_PACKAGE_ID, availability: 'withdrawn',
          releases: [{
            version: CORE_VERSION, artifact: { sha256: release.artifact.sha256 },
            dependencies: release.dependencies, conflicts: release.conflicts,
          }],
        }],
      } as RegistryIndex,
    });
    const { plan } = createWorkshopTavernApplyPlanDraft(input);
    expect(plan.source.packages).toMatchObject([{ release: { packageId: DLC_PACKAGE_ID }, entries: [] }]);
    expect(plan.target.packages).toEqual([]);
    expect(plan.evidence).toEqual([]);
    expect(plan.target.replacements.map(item => item.target.entryId).sort()).toEqual([...POOL_SOURCE_ENTRY_IDS].sort());
  });

  it('lists no target whose owner package leaves with its providers', async () => {
    const releases = packageTargetReleases({
      b: [{ op: 'replace', path: '/worldbook/content', value: 'Patched by B' }],
      c: [{ op: 'add', path: '/worldbook/keys/-', value: 'C' }],
    });
    const base = fixture(true, null, 'source');
    const target = { packageId: OWNER_PACKAGE_ID, entryId: OWNER_ENTRY_ID };
    const snapshot = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_owner_removal',
      cardName: base.manifest.source.formalName,
      installation: ledgerWithReplacements([releases.b], [{
        target,
        kind: 'worldbook',
        ownerVersion: '1.0.0',
        declarations: [{
          packageId: PROVIDER_B_PACKAGE_ID,
          version: '1.0.0',
          entryId: 'entry_018f0000-0000-7000-8000-000000000702',
        }],
      }]),
      regexes: capturedPoolRegexes(base.currentRegexes),
    });
    const binding = poolBinding(base.manifest, base.currentRegexes);
    const recognition: InstalledPackageRecognitionV1 = { releases: [] };
    const closure = { ...completeClosure(), releases: [releases.owner.hydrated, releases.b.hydrated] };
    const actual = createLocalPreviewActualStateV1({ snapshot, binding, recognition, closure });
    const proposal = await commitProposalAction(
      createLocalPreviewProposalStateV1(actual),
      {
        actionId: 'remove-provider',
        action: { kind: 'remove-package', packageId: PROVIDER_B_PACKAGE_ID },
        ...actionPorts([]),
      },
    );
    const input = planInput({ ...base, snapshot, binding, recognition, closure }, proposal);
    const { input: withHashes } = await withReplacements({
      ...input,
      index: { ...input.index, packages: [releases.owner.indexPackage, releases.b.indexPackage] } as RegistryIndex,
      evidenceClosure: closure,
    });

    const result = createWorkshopTavernApplyPlanDraft(withHashes);

    expect(result.plan.source.replacements).toEqual([expect.objectContaining({ target })]);
    expect(result.plan.target.replacements).toEqual([]);
  });

  it('merges providers in load order and binary entry ID whatever order they were selected in', async () => {
    const patches = {
      b: [{ op: 'replace', path: '/worldbook/content', value: 'Patched by B' }],
      c: [{ op: 'add', path: '/worldbook/keys/-', value: 'C' }],
    };
    const forward = await packageTargetPlan(['owner', 'b', 'c'], patches);
    const backward = await packageTargetPlan(['c', 'b', 'owner'], patches);

    const left = createWorkshopTavernApplyPlanDraft(forward.input).plan;
    const right = createWorkshopTavernApplyPlanDraft(backward.input).plan;

    expect(left.target.replacements).toEqual([{
      target: { packageId: OWNER_PACKAGE_ID, entryId: OWNER_ENTRY_ID },
      kind: 'worldbook',
      declarations: [
        { packageId: PROVIDER_B_PACKAGE_ID, version: '1.0.0', entryId: 'entry_018f0000-0000-7000-8000-000000000702' },
        { packageId: PROVIDER_C_PACKAGE_ID, version: '1.0.0', entryId: 'entry_018f0000-0000-7000-8000-000000000703' },
      ],
      contentSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      write: 'reconcile',
    }]);
    expect(right.target.replacements).toEqual(left.target.replacements);
    // Providers and the package owner all travel as signed evidence.
    expect(left.evidence.map(({ packageId }) => packageId).sort()).toEqual(
      [OWNER_PACKAGE_ID, PROVIDER_B_PACKAGE_ID, PROVIDER_C_PACKAGE_ID].sort(),
    );
    expect(forward.view.proposed?.targets[0]?.content).toMatchObject({
      worldbook: { content: 'Patched by B', keys: ['DaoYuan', 'C'] },
    });
  });

  it('blocks the plan before any write when two providers set one field differently', async () => {
    const conflicting = await packageTargetPlan(['owner', 'b', 'c'], {
      b: [{ op: 'replace', path: '/worldbook/content', value: 'Patched by B' }],
      c: [{ op: 'replace', path: '/worldbook/content', value: 'Patched by C' }],
    });
    expect(conflicting.view.proposed?.targets[0]).toMatchObject({
      status: 'conflict',
      conflicts: [expect.objectContaining({ pointer: '/worldbook/content' })],
    });
    const failure = rejection(() => createWorkshopTavernApplyPlanDraft(conflicting.input));
    expect(failure).toMatchObject({
      reason: 'replacement-plan-invalid',
      subject: { packageId: OWNER_PACKAGE_ID, entryId: OWNER_ENTRY_ID },
    });
  });

  it('blocks apply while an installed release conflicts with a card component', () => {
    const base = fixture(true, null, 'source');
    const ineligible = replacementReleaseFixture({
      packageId: 'dlc:daoyuan.ineligible_fixture',
      version: '1.0.0',
      hash: 'd4',
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: { ['daoyuan.retired.unknown']: '*' },
      additions: {
        [OWNER_ENTRY_ID]: {
          type: 'worldbook',
          operation: 'add',
          defaultEnabled: true,
          content: { displayName: 'Ineligible Worldbook', worldbook: characterWorldbookSource(), images: [] },
        },
      },
      replacements: [],
    });
    const snapshot = createLocalSnapshotFromWorkshopTavern({
      ...currentTavernSnapshot(),
      snapshotId: 'snapshot_ineligible_installed',
      cardName: base.manifest.source.formalName,
      installation: {
        ...ledgerWithReplacements([ineligible], []),
        packages: ledgerWithReplacements([ineligible], []).packages.map((pkg) => ({
          ...pkg,
          entries: [{ entryId: OWNER_ENTRY_ID, kind: 'worldbook' as const, displayName: 'Ineligible Worldbook', images: [] }],
        })),
      },
      regexes: capturedPoolRegexes(base.currentRegexes),
    });
    const binding = poolBinding(base.manifest, base.currentRegexes);
    const closure = { ...completeClosure(), releases: [ineligible.hydrated] };
    const actual = createLocalPreviewActualStateV1({
      snapshot,
      binding,
      recognition: { releases: [] },
      closure,
    });

    expect(actual.packages[0]?.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({
      code: 'PACKAGE_RELEASE_INELIGIBLE',
      effect: 'blocking',
      subjects: [expect.objectContaining({
        packageId: 'dlc:daoyuan.ineligible_fixture',
        componentIds: ['daoyuan.retired.unknown'],
      })],
    })]));
    // Import keeps its observed inventory; apply stays blocked until it is removed or upgraded.
    const proposal = createLocalPreviewProposalStateV1(actual);
    expect(proposal.packages.map(({ id }) => id)).toEqual(['dlc:daoyuan.ineligible_fixture']);
    const verdict = evaluateLocalPreviewVerdictV1({ state: proposal, phase: 'complete', closureComplete: true });
    expect(verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
  });
});

describe('Workshop Tavern package apply plan', () => {
  it('preserves the original schema error when the final Worker reply is invalid', () => {
    const input = fixture(true, null, 'source');
    const proposal = createLocalPreviewProposalStateV1(input.actual);
    expect(() => createWorkshopTavernApplyPlanDraft({
      ...planInput(input, proposal), requestId: '',
    })).toThrow(expect.objectContaining({
      reason: 'plan-contract-invalid', cause: expect.objectContaining({ name: 'ZodError' }),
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
      label: 'Package name changed',
      kind: 'worldbook',
      installation: installationWithEntityName('worldbook', CHARACTER_DISPLAY_NAME, 'Stale package'),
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

  const entityTitle = '[DLC][Character name fixture][1.0.0][Reviewed Character]';
  it.each([
    { kind: 'worldbook', scoped: true, title: `${entityTitle}[mvu_plot]`, transfers: 0 },
    { kind: 'character', scoped: true, title: `${entityTitle}[mvu_plot]`, transfers: 0 },
    { kind: 'worldbook', scoped: true, title: entityTitle, transfers: 1 },
    { kind: 'character', scoped: true, title: `${entityTitle}[mvu_update]`, transfers: 1 },
    { kind: 'worldbook', scoped: false, title: `${entityTitle}[mvu_plot]`, transfers: 1 },
    { kind: 'character', scoped: true, title: 'Local rename[mvu_plot]', transfers: 1 },
  ] as const)('plans $transfers transfers for $kind scoped=$scoped titled $title', async ({ kind, scoped, title, transfers }) => {
    const scenario = await entityPlanInput(
      kind, installationWithEntityName(kind, CHARACTER_DISPLAY_NAME), scoped ? 'mvuScope' : undefined, title,
    );
    const result = createWorkshopTavernApplyPlanDraft({
      ...scenario.input,
      packageContent: new Map([[
        `${CHARACTER_PACKAGE_ID}\u0000${CHARACTER_VERSION}`,
        entityPackageContentState(scenario.release),
      ]]),
    });
    expect(result.plan.target.packages[0]).toMatchObject({
      contentVersion: scoped ? 5 : 2, entries: [{ kind, body: { mode: 'preserve-current' } }],
    });
    expect(result.releaseDocuments).toHaveLength(transfers);
  });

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

  it('proves a yanked marker-only removal without requesting its unavailable archive', async () => {
    const { input } = await unmanagedRegexRemovalScenario(true);
    const result = createWorkshopTavernApplyPlanDraft(input);
    expect(result.plan.source.packages[0]?.entries).toMatchObject([{ entryId: BODY_REGEX_ENTRY_ID }]);
    expect(result.plan.evidence).toEqual([]);
    expect(result.historicalDocuments).toMatchObject([{ packageId: BODY_PACKAGE_ID, version: BODY_VERSION }]);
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
      // An unmanaged source never claims installed patches: only a Ledger does.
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
    const reportFailure = () => '01890d57-02d8-4cc1-98a1-123456789302';
    const projections = new WorkshopPreviewProjectionMemo();
    const state = {
      ...input,
      registry: {
        descriptor: input.descriptor,
        index: {
          current: input.index,
          sourceSchemaVersion: RegistryIndexSchemaVersion,
          identity: { ...input.evidenceClosure!.registryIndexIdentity, canonicalJson: '{}', bytes: new Uint8Array([1]) },
        },
      },
      proposalState: input.proposal,
      packageIntents: new Map(),
      evidenceClosure: {
        ...input.evidenceClosure!,
        releases: [{
          ...hydrated,
          get canonicalByteLength() { sizeReads++; return bytes.byteLength; },
          get canonicalBytes() { byteCopies++; return bytes.slice(); },
        }],
      },
      packageContent,
      replacements: noReplacements,
      reportFailure,
      readOnly: false,
      latestRevision: 3,
    };
    const save = (requestId: string, sessionRevision = state.latestRevision) => {
      const { response, transfer } = respondToTavernApplyRequest({
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'create-apply-plan',
        requestId,
        sessionRevision,
        snapshotId: input.snapshotId,
      }, { ...state, currentDraft: () => projections.draft(state) });
      return structuredClone(response, { transfer: [...transfer] });
    };

    expect(projections.projection(state).capabilities.tavernApply).toEqual({ mode: 'source-target' });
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
      recognition: { releases: [] },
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
      ...currentTavernSnapshot(),
      snapshotId,
      cardName: 'Renamed card',
      installation: { ...installation, replacements: [], installedBuiltinDlcs: [], coreVersion: CORE_VERSION },
      regexes: capturedPoolRegexes(base.currentRegexes),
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
      replacements: noReplacements,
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
        cardManifests: [],
        packages: [release.indexPackage],
      } as RegistryIndex,
      snapshot,
      recognition: { releases: [] },
      evidenceClosure: closure,
      removePackageIds: [CHARACTER_PACKAGE_ID],
    });

    expect(result.plan.source.installedBuiltinDlcs).toEqual([]);
    expect(result.plan.target.installedBuiltinDlcs).toBeUndefined();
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
        releases: [{
          ...recognized,
          status: 'withdrawn',
          artifactSha256: BODY_ARTIFACT_HASH,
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
const REGEX_GROUP_ID = 'daoyuan.regex.core';
const PEACH_GROUP_ID = 'daoyuan.桃花灼灼';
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
  return tavernRegex({
    id: REGEX_ID,
    scriptName: '开局创造人物2',
    enabled,
    findRegex: '/fixture/u',
    replaceString: 'fixture',
    source: {
      userInput: false,
      aiOutput: true,
      slashCommand: false,
      worldInfo: false,
      reasoning: false,
    },
    destination: { display: true, prompt: false },
  });
}

function structuralCorePlan(
  peachEnabled: boolean,
  regexEnabled: boolean,
  resolutionStatus: 'unchecked' | 'resolved' = 'resolved',
  options: {
    sourceEnabled?: boolean;
    missingMember?: boolean;
    missingContentHash?: boolean;
    renamed?: boolean;
    scriptEnabled?: boolean;
    scriptReadFailure?: 'unreadable' | 'unavailable';
    mixedScriptMembers?: boolean;
    groupAction?: 'enable-all' | 'disable-all' | 'restore-defaults';
  } = {},
) {
  let snapshot = createLocalSnapshotFromWorkshopTavern({
    ...emptyTavernSnapshot(),
    snapshotId: SNAPSHOT_ID,
    cardName: '《道渊》v5.3',
    worldbookEntries: [{
      sourceId: SOURCE_ID,
      source: 'primary',
      managed: null,
      entry: structuralCoreWorldbookEntry(options.sourceEnabled ?? true),
    }],
    regexes: [{
      sourceId: REGEX_SOURCE_ID,
      managed: null,
      regex: { ...structuralCoreRegex(options.sourceEnabled ?? true),
        ...(options.renamed ? { scriptName: 'My renamed filter' } : {}),
      },
    }],
  });
  const manifest: CardManifestData = {
    coreVersion: '5.3.0',
    source: {
      catalogVersion: 'v53',
      formalName: '《道渊》v5.3',
      aliases: [],
      contentHash: `sha256:${'f'.repeat(64)}`,
    },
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
    entryGroups: [{
      id: REGEX_GROUP_ID,
      displayName: '基础正则',
      description: '',
      memberEntryIds: [REGEX_ENTRY_ID],
    }, {
      id: PEACH_GROUP_ID,
      displayName: '桃花灼灼',
      description: '',
      memberEntryIds: [PEACH_ENTRY_ID],
    }],
  };
  const group = (id: string) => manifest.entryGroups.find((candidate) => candidate.id === id)!;
  if (options.missingMember) {
    const entryId = 'daoyuan.character.added_after_install';
    group(PEACH_GROUP_ID).memberEntryIds.push(entryId);
    manifest.entries.push({ entryId, kind: 'character', provenance: 'source-backed', defaultEnabled: true,
      sourceBinding: { sourceType: 'worldbook', sourceId: 999, sourceName: '新增人物', contentHash: `sha256:${'e'.repeat(64)}` },
    });
  }
  let binding = {
    status: 'exact',
    coverage: snapshot.coverage,
    coreVersion: '5.3.0',
    cardManifestHash: `sha256:${'f'.repeat(64)}`,
    manifest,
    entries: [{
      entryId: PEACH_ENTRY_ID,
      kind: 'character',
      status: options.missingContentHash ? 'unverified' : 'exact',
      sourceIndex: 0,
      enabled: options.sourceEnabled ?? true,
      diagnostics: [],
    }, {
      entryId: REGEX_ENTRY_ID,
      kind: 'regex',
      status: options.missingContentHash ? 'unverified' : 'exact',
      sourceIndex: 0,
      enabled: options.sourceEnabled ?? true,
      diagnostics: [],
    }],
    diagnostics: [],
  } as LocalCardManifestBindingV1;
  if (options.scriptEnabled !== undefined && binding.status === 'exact') {
    const entryId = 'daoyuan.script.wiki';
    const script = { id: REGEX_ID, ...CHARACTER_SCRIPT, enabled: true };
    manifest.contentVersion = 2;
    if (options.mixedScriptMembers) {
      group(PEACH_GROUP_ID).memberEntryIds.push(entryId);
    } else {
      manifest.entryGroups.push({ id: 'daoyuan.wiki', displayName: 'Wiki', description: '', memberEntryIds: [entryId] });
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
    if (options.scriptReadFailure) {
      binding = { ...binding, entries: binding.entries.map(entry => entry.entryId === entryId
        ? { ...entry, status: options.scriptReadFailure!, sourceIndex: null, enabled: null } : entry) };
      snapshot = { ...snapshot, projection: { ...snapshot.projection, scripts: [] },
        coverage: { ...snapshot.coverage, characterScripts: options.scriptReadFailure !== 'unavailable' },
        scriptIssues: options.scriptReadFailure === 'unreadable' ? [{ id: script.id, name: script.name,
          enabled: true, position: 1 }] : [],
        tavern: { ...snapshot.tavern!, scriptSources: [] },
      };
    }
    if (options.mixedScriptMembers) {
      const readableId = 'daoyuan.script.readable';
      const readable = { ...script, id: '01890d57-02d8-7cc1-98a1-123456789ac0', name: 'Readable tool', enabled: false };
      group(PEACH_GROUP_ID).memberEntryIds.push(readableId);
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
  const recognition = { releases: [] } as const;
  const closure = completeClosure();
  const actual = createLocalPreviewActualStateV1({
    snapshot,
    binding,
    recognition,
    closure,
  });
  let proposal = createLocalPreviewProposalStateV1(actual);
  for (const [entryId, enabled] of [
    [PEACH_ENTRY_ID, peachEnabled],
    [REGEX_ENTRY_ID, regexEnabled],
  ] as const) {
    if (enabled) continue;
    proposal = commitDirectSwitch(proposal, {
      actionId: `disable-${entryId === PEACH_ENTRY_ID ? 'peach' : 'regex'}`,
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: CORE_ID },
        entryId,
        enabled: false,
      },
    });
  }
  if (options.groupAction !== undefined) {
    proposal = commitDirectSwitch(proposal, {
      actionId: `group-${options.groupAction}`,
      action: { kind: 'apply-entry-group', groupId: PEACH_GROUP_ID, action: options.groupAction },
    });
  }
  if (options.mixedScriptMembers && options.scriptEnabled !== undefined) {
    proposal = commitDirectSwitch(proposal, { actionId: 'change-readable-script',
      action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: CORE_ID },
        entryId: 'daoyuan.script.readable', enabled: options.scriptEnabled } });
  } else if (options.scriptEnabled === false) {
    // Construct the proposed input so rejection is tested at the Worker boundary.
    proposal = { ...proposal, core: { ...proposal.core!, entries: proposal.core!.entries.map((entry) => (
      entry.entryId === 'daoyuan.script.wiki' ? { ...entry, enabled: false, effectiveEnabled: false } : entry
    )) } };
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
    replacements: noReplacements,
    requestId: 'request_0123456789',
    snapshotId: SNAPSHOT_ID,
    sessionRevision: proposal.sessionRevision,
    descriptor: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256: 'a'.repeat(64),
    },
    index: { cardManifests: [], packages: [] },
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

describe('Workshop Tavern single-core built-in switch plan', () => {
  it('turns every member of an Entry Group off as ordinary switch writes', () => {
    const plan = structuralCorePlan(true, true, 'resolved', { groupAction: 'disable-all' });

    expect(plan.source.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: true }]);
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan).not.toHaveProperty('target.componentSelection');
  });

  it('keeps observed switches, an entirely-off group included, without writing anything', () => {
    const plan = structuralCorePlan(true, true, 'unchecked', { sourceEnabled: false });

    expect(plan.source.primaryWorldbooks).toEqual([]);
    expect(plan.target.primaryWorldbooks).toEqual([]);
    expect(plan.source.cardRegexes).toEqual([]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan.target.packages).toEqual([]);
    expect(plan.target.replacements).toEqual([]);
  });

  it('restores a group to its members\' defaults as ordinary switch writes', () => {
    const plan = structuralCorePlan(true, true, 'resolved', { sourceEnabled: false, groupAction: 'restore-defaults' });

    expect(plan.source.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: true }]);
    // The Regex group was not acted on.
    expect(plan.target.cardRegexes).toEqual([]);
  });

  it.each(['preserve', 'switch'] as const)('can %s existing members when a catalog update adds an absent entry', (operation) => {
    const plan = structuralCorePlan(operation !== 'switch', true, 'unchecked', { missingMember: true });
    expect(plan.target.primaryWorldbooks).toEqual(operation === 'preserve' ? [] : [{
      sourceId: SOURCE_ID, enabled: false,
    }]);
    expect(plan.target.cardRegexes).toEqual([]);
  });

  it('plans a source switch for a card script without package installation or body writes', () => {
    const plan = structuralCorePlan(true, true, 'unchecked', { scriptEnabled: false });
    expect(plan.source.cardScripts).toEqual([{ sourceId: 'card_script_source_001', enabled: true }]);
    expect(plan.target.cardScripts).toEqual([{ sourceId: 'card_script_source_001', enabled: false }]);
    expect(plan.target.packages).toEqual([]);
    expect(plan.target.cardRegexes).toEqual([]);
    expect(plan.target.primaryWorldbooks).toEqual([]);
  });

  it.each([
    { scriptReadFailure: 'unavailable' as const },
    { scriptReadFailure: 'unreadable' as const },
  ])('preserves an unknown script switch while changing unrelated content ($scriptReadFailure)', (failure) => {
    const plan = structuralCorePlan(false, true, 'resolved', { scriptEnabled: true, ...failure });
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.source.cardScripts).toEqual([]);
    expect(plan.target.cardScripts).toEqual([]);
    expect(() => structuralCorePlan(true, true, 'resolved', { scriptEnabled: false, ...failure }))
      .toThrow(expect.objectContaining({ reason: 'card-recognition-invalid' }));
  });

  it('edits readable members beside an unreadable script', () => {
    const plan = structuralCorePlan(false, true, 'resolved', {
      scriptReadFailure: 'unreadable', mixedScriptMembers: true, scriptEnabled: true,
    });
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.source.cardScripts).toEqual([{ sourceId: 'card_script_source_002', enabled: false }]);
    expect(plan.target.cardScripts).toEqual([{ sourceId: 'card_script_source_002', enabled: true }]);
  });

  it('uses the observed Regex name for a renamed built-in switch plan', () => {
    const plan = structuralCorePlan(true, false, 'unchecked', { renamed: true });
    expect(plan.source.cardRegexes).toEqual([expect.objectContaining({
      sourceIdentity: { id: REGEX_ID, scriptName: 'My renamed filter' }, enabled: true,
    })]);
    expect(plan.target.cardRegexes).toEqual([expect.objectContaining({
      sourceIdentity: { id: REGEX_ID, scriptName: 'My renamed filter' }, enabled: false,
    })]);
  });

  it('writes located switches without requiring a content baseline hash', () => {
    const plan = structuralCorePlan(false, false, 'unchecked', { missingContentHash: true });
    expect(plan.target.primaryWorldbooks).toEqual([{ sourceId: SOURCE_ID, enabled: false }]);
    expect(plan.target.cardRegexes).toEqual([expect.objectContaining({ sourceId: REGEX_SOURCE_ID, enabled: false })]);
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
    };

    expect(plan.source.primaryWorldbooks).toEqual(worldbookSource);
    expect(plan.target.primaryWorldbooks).toEqual(worldbookTarget);
    expect(plan.source.cardRegexes).toEqual(regexEnabled ? [] : [{ ...regexOperation, enabled: true }]);
    expect(plan.target.cardRegexes).toEqual(regexEnabled ? [] : [{ ...regexOperation, enabled: false }]);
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
    const scenario = await entityPlanInput('worldbook', null, 'script');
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
    // Every plan V3 travels in frame Envelope v3, which hosts without
    // in-place replacement reject instead of dropping replacements.
    expect(workshopTavernFrameMessageCodec.encode({
      source: WORKSHOP_TAVERN_FRAME_MESSAGE_SOURCE,
      channelId: 'channel_0123456789',
      sessionNonce: 'session_0123456789',
      actionId: 'action_prepare_scripts',
      type: 'prepare-apply',
      plan: result.plan,
      registrySnapshot: { descriptorBytes: new Uint8Array([1]), indexBytes: new Uint8Array([2]) },
      artifacts: [],
    }).schemaVersion).toBe(3);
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
