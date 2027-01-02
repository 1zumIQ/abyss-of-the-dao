import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { CardOriginalsLoadError, type CardOriginalsLoad, type VerifiedCardOriginals } from '@daoyuan/card-data/card-originals';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { directoryInjectionVectors } from '@daoyuan/card-data/directory-injection/testing/vectors';
import { installedInjectionEdits } from '@daoyuan/rules/tavern-apply/vectors';
import { workshopDirectoryController } from '@daoyuan/domain/tavern/directory-contract';
import type { WorkshopEntryPatchTarget, WorkshopTextPatch } from '@daoyuan/domain/entry-patch';
import { buildWorkshopCharacterPoolDlcRelease } from '@daoyuan/card-data/character-pool-dlc';
import { cardBundles } from '@daoyuan/content/workshop-identity';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { loadVerifiedCardCoreSnapshot, loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { manifestComponent, registeredCardScript } from '../../testing/card';
import { tavernRegex, emptyTavernSnapshot, currentTavernSnapshot, loreEntry } from '../../testing/tavern-snapshot';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { projectWorkshopDymodWorldbookToTavernV2, projectWorkshopDymodRegexToTavernV1 } from '@daoyuan/rules/tavern-projection';

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import { testTextBody, createTestTextPatch, createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytes,
  formatWorkshopManagedEntryMarkerV1,
  projectWorkshopTavernRegexObservableV1,
  workshopTavernObservableHashPayloadV1,
  type BuiltinMembership,
  type WorkshopTavernRegexV1,
} from '@daoyuan/domain/tavern';
import type { WorkshopTavernObservedScriptV1 } from '@daoyuan/domain/tavern/helper-script';
import { encodeWorkshopTavernSnapshotBytesV1 } from '@daoyuan/domain/tavern/testing/snapshot-writers';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolSlotPatch,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  canonicalizeJson,
} from '@daoyuan/schema/canonical-json';
import {
  type CardManifestDataV1,
  type PublishedCardManifest,
} from '@daoyuan/domain/card-manifest';

import {
  createJsonLocalPreviewSolverKernelV1,
  LocalPreviewSolverFailureError,
  type LocalPreviewSolverKernelV1,
} from '@daoyuan/previewer/domain/resolver/kernel';
import {
  localPreviewViewModelProfileV1,
} from '@daoyuan/previewer/view-model';

import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  createRegistrySnapshotProtectedSignatureBytesV1,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  encodeRegistryCanonicalJson,
  decodeRegistryIndexWire,
  encodeVerifiedRegistryIndex,
  identifyRegistryIndex,
  compactRegistryCardManifest,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import {
  releaseDocumentWireSchemaV1,
  releaseDocumentWireSchemaV2,
  releaseDocumentWireSchemaV4,
} from '@daoyuan/domain/registry/release-document';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';

import {
  decodeWorkshopLocalPreviewDetailResponse,
  encodeWorkshopLocalPreviewDetailRequest,
  type WorkshopLocalPreviewDetailResponse,
} from '@daoyuan/previewer/worker/detail-protocol';
import {
  decodeWorkshopPreviewWorkerResponse,
  encodeWorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerRequest,
  type WorkshopPreviewWorkerResponse,
} from '@daoyuan/previewer/worker/protocol';
import {
  decodeWorkshopTavernApplyWorkerResponse,
  encodeWorkshopTavernApplyWorkerRequest,
  type WorkshopTavernApplyWorkerResponse,
} from '@daoyuan/previewer/worker/tavern-apply-protocol';
import {
  WorkshopPreviewWorkerRuntime,
  type WorkshopPreviewCoreOriginalsReader,
  type WorkshopPreviewWorkerRegistryAcceptancePort,
} from '@daoyuan/previewer/worker/runtime';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

const contentBaseUrl = 'https://workshop-content.example/';
const packageId = 'dlc:daoyuan.worker_fixture';
const version = '2.0.0';
const artifactSha256 = '2'.repeat(64);
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const missingEntryId = 'entry_018f0000-0000-7000-8000-000000000099';
const missingRegexId = '00000000-0000-4000-8000-000000000099';
const stylePath = 'assets/worker-fixture.css';
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const keyId = 'workshop-preview-worker-v1';
const createdAt = '2026-07-20T00:00:00.000Z';
const expiresAt = '2026-07-27T00:00:00.000Z';
const encoder = new TextEncoder();
let resolverKernel: LocalPreviewSolverKernelV1;
const incompleteResolverKernel: LocalPreviewSolverKernelV1 = Object.freeze({
  async solve() {
    return {
      schemaVersion: 1,
      status: 'incomplete',
      reason: 'resource-exhausted',
      metrics: {
        solverIterations: 0,
        decisions: 0,
        dependencyLookups: 0,
        prioritizations: 0,
        maxConflictCount: 0,
        elapsedMs: 0,
      },
    };
  },
});

type ReportedFailure = Readonly<{
  error: unknown;
  context: Readonly<{ subsystem: string; operation: string }>;
  failureId: string;
}>;

let reportedFailures: ReportedFailure[] = [];
let reportedFailureIds = new WeakMap<object, string>();

/** Records each failure once, as the Workshop reporter logs a repeated error once. */
const recordFailure: WorkshopPreviewWorkerFailureReporter = (error, context) => {
  const previous = typeof error === 'object' && error !== null ? reportedFailureIds.get(error) : undefined;
  if (previous !== undefined) return previous;
  const failureId = crypto.randomUUID();
  if (typeof error === 'object' && error !== null) reportedFailureIds.set(error, failureId);
  reportedFailures.push({ error, context, failureId });
  return failureId;
};

/** A consumer acceptance failure with its own name and cause chain. */
class RegistrySnapshotUnavailableError extends Error {
  constructor(readonly code: string, options?: ErrorOptions) {
    super(`Registry snapshot is unavailable: ${code}`, options);
    this.name = 'RegistrySnapshotUnavailableError';
  }
}

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../generated/resolver/workshop_resolver_bg.wasm',
    import.meta.url,
  )));
  initSync({ module: wasmBytes });
  resolverKernel = createJsonLocalPreviewSolverKernelV1({
    solveJson,
  });
});

type SignedFixture = Awaited<ReturnType<typeof createSignedFixture>>;

function fixturePackageId(packageIndex: number): string {
  return packageIndex === 0
    ? packageId
    : `${packageId}_${packageIndex.toString().padStart(4, '0')}`;
}

function fixtureArtifactSha256(packageIndex: number): string {
  return packageIndex === 0
    ? artifactSha256
    : packageIndex.toString(16).padStart(64, '0');
}

function fixtureEntryId(packageIndex: number): string {
  return packageIndex === 0
    ? entryId
    : `entry_018f0000-0000-7000-8000-${(packageIndex + 1)
      .toString().padStart(12, '0')}`;
}

function fixturePackageRecordId(packageIndex: number): string {
  return `018f0000-0000-7000-8000-${(packageIndex + 2).toString().padStart(12, '0')}`;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

function workerRegex(
  index: number,
  replaceString: string,
): WorkshopTavernRegexV1 {
  return tavernRegex({
    id: `01890d57-02d8-4cc1-98a1-${String(index + 1).padStart(12, '0')}`,
    scriptName: `Worker pool ${index + 1}`,
    findRegex: `WORKER_POOL_${index + 1}`,
    replaceString,
  });
}

async function tavernRegexObservableHash(
  regex: WorkshopTavernRegexV1,
): Promise<`sha256:${string}`> {
  const observable = projectWorkshopTavernRegexObservableV1(regex);
  const canonical = canonicalizeJson(
    workshopTavernObservableHashPayloadV1(observable),
  );
  return `sha256:${await sha256(encoder.encode(canonical))}`;
}

async function customRegexCardFixture(): Promise<Readonly<{
  manifest: CardManifestDataV1;
  regexes: readonly WorkshopTavernRegexV1[];
  legacyComponentId: string;
  modifiedEntryId: string;
  unrelatedComponentId: string;
  unrelatedEntryId: string;
}>> {
  const reviewed = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const sourceRegexes = Array.from({ length: 8 }, (_, index) => (
    workerRegex(index, `source-${index}`)
  ));
  const generatedRegexes = Array.from({ length: 8 }, (_, index) => (
    workerRegex(index, `generated-${index}`)
  ));
  const sourceEntries = await Promise.all(reviewed.members.map(
    async ({ sourceEntryId }, index) => {
      const tavernRegex = sourceRegexes[index]!;
      return {
        entryId: sourceEntryId,
        kind: 'regex' as const,
        provenance: 'source-backed' as const,
        defaultEnabled: true,
        sourceBinding: {
          sourceType: 'regex' as const,
          sourceId: tavernRegex.id,
          sourceName: tavernRegex.scriptName,
          contentHash: `sha256:${String(index + 1).repeat(64).slice(0, 64)}` as const,
          tavernObservableHash: await tavernRegexObservableHash(tavernRegex),
        },
        tavernRegex,
      };
    },
  ));
  const generatedEntries = reviewed.members.map((member, index) => ({
    entryId: member.generatedEntryId,
    kind: 'regex' as const,
    provenance: 'build-generated' as const,
    defaultEnabled: true,
    derivedFromEntryId: member.sourceEntryId,
    tavernRegex: generatedRegexes[index]!,
  }));
  const unrelatedRegex = workerRegex(8, 'unrelated-exact');
  const unrelatedEntryId = 'daoyuan.regex.worker_unrelated';
  const unrelatedComponentId = 'daoyuan.regex.worker_unrelated_component';
  const unrelatedEntry = {
    entryId: unrelatedEntryId,
    kind: 'regex' as const,
    provenance: 'source-backed' as const,
    defaultEnabled: true,
    sourceBinding: {
      sourceType: 'regex' as const,
      sourceId: unrelatedRegex.id,
      sourceName: unrelatedRegex.scriptName,
      contentHash: `sha256:${'9'.repeat(64)}` as const,
      tavernObservableHash: await tavernRegexObservableHash(unrelatedRegex),
    },
  };
  const manifest: CardManifestDataV1 = {
    coreVersion: '5.2.0',
    source: {
      catalogVersion: 'v52',
      formalName: 'Worker Custom Regex Card',
      aliases: [],
      contentHash: `sha256:${'f'.repeat(64)}`,
    },
    components: [manifestComponent({
      id: 'daoyuan.core',
      displayName: '道源核心',
      required: true,
    }), manifestComponent({
      id: reviewed.componentIds.legacy,
      displayName: 'Source pools',
      memberEntryIds: sourceEntries.map(({ entryId }) => entryId),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { [reviewed.componentIds.workshop]: '^5.2.0' },
    }), manifestComponent({
      id: reviewed.componentIds.workshop,
      displayName: 'Workshop pools',
      memberEntryIds: generatedEntries.map(({ entryId }) => entryId),
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { [reviewed.componentIds.legacy]: '^5.2.0' },
    }), manifestComponent({
      id: unrelatedComponentId,
      displayName: 'Unrelated Regex',
      memberEntryIds: [unrelatedEntryId],
      dependencies: { 'daoyuan.core': '^5.2.0' },
    })],
    entries: [...sourceEntries, ...generatedEntries, unrelatedEntry],
  };
  return {
    manifest,
    regexes: [
      { ...sourceRegexes[0]!, replaceString: 'locally-modified' },
      ...sourceRegexes.slice(1),
      unrelatedRegex,
    ],
    legacyComponentId: reviewed.componentIds.legacy,
    modifiedEntryId: reviewed.members[0]!.sourceEntryId,
    unrelatedComponentId,
    unrelatedEntryId,
  };
}

function customRegexSnapshotBytes(
  card: Awaited<ReturnType<typeof customRegexCardFixture>>,
  snapshotId: string,
  modifiedEntryEnabled?: boolean,
): Uint8Array {
  return encodeWorkshopTavernSnapshotBytesV1({
    ...emptyTavernSnapshot(),
    snapshotId,
    cardName: card.manifest.source.formalName,
    regexes: card.regexes.map((regex, index) => ({
      sourceId: `worker-regex-source-${index + 1}`,
      managed: null,
      regex: modifiedEntryEnabled !== undefined && regex.id === card.modifiedEntryId
        ? { ...regex, enabled: modifiedEntryEnabled }
        : regex,
    })),
  });
}

async function installedPackageTavernSnapshotBytes(
  card: Awaited<ReturnType<typeof customRegexCardFixture>>,
  fixture: SignedFixture,
  snapshotId: string,
  cardName = card.manifest.source.formalName,
  packageEnabled = true,
  packageIndexes: readonly number[] = [0],
  options: Readonly<{
    ledgerBound?: boolean;
    ledgerPackageIndexes?: readonly number[];
    unrecognizedLedgerEntryPackageIndex?: number;
    /** Records a ReleaseDocument hash the Registry does not publish. */
    ledgerReleaseDocumentSha256?: string;
    // A partial upgrade leaves the first package's physical Regex at this
    // release while the Ledger still records the fixture's first release.
    physicalRelease?: Readonly<{ version: string; artifactSha256: string }>;
    // An interrupted apply leaves the first package's Ledger entry at this
    // absent Regex ID while its marked physical Regex keeps another ID.
    ledgerRegexId?: string;
  }> = {},
): Promise<Uint8Array> {
  const ledgerBound = options.ledgerBound ?? true;
  const physicalPackageIndexes = new Set(packageIndexes);
  const ledgerPackageIndexes = new Set(
    ledgerBound ? options.ledgerPackageIndexes ?? packageIndexes : [],
  );
  const fixturePackageIndexes = [...new Set([
    ...physicalPackageIndexes,
    ...ledgerPackageIndexes,
  ])].sort((left, right) => left - right);
  const fixturePackages = await Promise.all(fixturePackageIndexes.map(
    async (packageIndex) => {
      const releaseDocumentBytes = fixture.releaseDocumentBytesByPackage[
        packageIndex
      ];
      if (!releaseDocumentBytes) throw new TypeError('Missing package fixture');
      const releaseDocument = releaseDocumentWireSchemaV1.parse(
        JSON.parse(new TextDecoder().decode(releaseDocumentBytes)),
      );
      const installedPackageId = fixturePackageId(packageIndex);
      const installedVersion = releaseDocument.package.version;
      const installedArtifactSha256 = releaseDocument.artifact.sha256;
      const installedEntryId = fixtureEntryId(packageIndex);
      const regexId = `00000000-0000-4000-8000-${(packageIndex + 1)
        .toString().padStart(12, '0')}`;
      const hasUnrecognizedLedgerEntry = packageIndex
        === options.unrecognizedLedgerEntryPackageIndex;
      const unrecognizedEntryId = `entry_028f0000-0000-7000-8000-${
        (packageIndex + 1).toString().padStart(12, '0')}`;
      const unrecognizedRegexId = `10000000-0000-4000-8000-${
        (packageIndex + 1).toString().padStart(12, '0')}`;
      const title = packageIndex === 0
        ? 'Worker fixture release'
        : `Worker fixture release ${packageIndex}`;
      const physicalRelease = packageIndex === 0
        ? options.physicalRelease
        : undefined;
      const ledgerRegexId = packageIndex === 0
        ? options.ledgerRegexId ?? regexId
        : regexId;
      const signedDefinition = releaseDocument.entries[installedEntryId];
      const signedRegex = signedDefinition?.type === 'regex'
        ? signedDefinition.content
        : undefined;
      const marker = formatWorkshopManagedEntryMarkerV1({
        title,
        packageType: 'dlc',
        packageId: installedPackageId,
        version: physicalRelease?.version ?? installedVersion,
        artifactSha256Prefix: (
          physicalRelease?.artifactSha256 ?? installedArtifactSha256
        ).slice(0, 16),
        entryId: installedEntryId,
      });
      return Object.freeze({
        packageIndex,
        ledger: {
          packageId: installedPackageId,
          displayName: title,
          version: installedVersion,
          artifactSha256: installedArtifactSha256,
          releaseDocumentSha256: options.ledgerReleaseDocumentSha256
            ?? await sha256(releaseDocumentBytes),
          installationOwnership: 'manual' as const,
          entries: [...(releaseDocument.entries[missingEntryId]?.type === 'worldbook'
            ? [{
                entryId: missingEntryId,
                kind: 'worldbook' as const,
                displayName: 'Deleted managed Worldbook',
                images: [],
              }]
            : []), {
            entryId: installedEntryId,
            kind: 'regex' as const,
            regexId: ledgerRegexId,
          }, ...(releaseDocument.entries[missingEntryId]?.type === 'regex'
            ? [{ entryId: missingEntryId, kind: 'regex' as const, regexId: missingRegexId }]
            : []), ...(hasUnrecognizedLedgerEntry
            ? [{
                entryId: unrecognizedEntryId,
                kind: 'regex' as const,
                regexId: unrecognizedRegexId,
              }]
            : [])],
        },
        contents: [{
          sourceId: `worker-managed-package-regex-${packageIndex + 1}`,
          managed: ledgerPackageIndexes.has(packageIndex)
            && physicalRelease === undefined
            && ledgerRegexId === regexId
            ? {
                packageId: installedPackageId,
                version: installedVersion,
                artifactSha256: installedArtifactSha256,
                entryId: installedEntryId,
                kind: 'regex' as const,
                regexId,
              }
            : null,
          // A release the Ledger does not record at its physical version is
          // proven only by exactly signed marker content; others are edited.
          regex: signedRegex !== undefined
            && (!ledgerPackageIndexes.has(packageIndex) || physicalRelease !== undefined)
            ? projectWorkshopDymodRegexToTavernV1(
                signedRegex,
                marker,
                regexId,
                packageEnabled,
              )
            : tavernRegex({
                id: regexId,
                scriptName: marker,
                enabled: packageEnabled,
                findRegex: packageIndex === 0
                  ? 'fixture'
                  : `fixture-${packageIndex + 1}`,
                replaceString: packageIndex === 0
                  ? 'LOCALLY_MODIFIED_PACKAGE_REGEX_BODY'
                  : `LOCALLY_MODIFIED_PACKAGE_REGEX_BODY_${packageIndex + 1}`,
                destination: { display: false, prompt: false },
              }),
        }, ...(hasUnrecognizedLedgerEntry
          ? [{
              sourceId: `worker-unrecognized-package-regex-${packageIndex + 1}`,
              managed: null,
              regex: tavernRegex({
                id: unrecognizedRegexId,
                scriptName: 'Workshop marker removed by user',
                enabled: packageEnabled,
                findRegex: `unrecognized-fixture-${packageIndex + 1}`,
                replaceString: `UNRECOGNIZED_PACKAGE_REGEX_BODY_${packageIndex + 1}`,
                destination: { display: false, prompt: false },
              }),
            }]
          : [])],
      });
    },
  ));
  return encodeWorkshopTavernSnapshotBytesV1({
    ...emptyTavernSnapshot(),
    snapshotId,
    cardName,
    installation: ledgerBound
      ? {
          installationId: '01890d57-02d8-4cc1-98a1-123456789401',
          revision: 1,
          registry: {
            trustDomain: 'preview',
            generation: '1',
            indexSha256: fixture.descriptor.indexSha256,
          },
          planHash: '6'.repeat(64),
          packages: fixturePackages
            .filter(({ packageIndex }) => ledgerPackageIndexes.has(packageIndex))
            .map(({ ledger }) => ledger),
        }
      : null,
    regexes: [...card.regexes.map((regex, index) => ({
      sourceId: `worker-regex-source-${index + 1}`,
      managed: null,
      regex,
    })), ...fixturePackages
      .filter(({ packageIndex }) => physicalPackageIndexes.has(packageIndex))
      .flatMap(({ contents }) => contents)],
    diagnostics: (
      options.unrecognizedLedgerEntryPackageIndex !== undefined
      || options.physicalRelease !== undefined
      || options.ledgerRegexId !== undefined
      || fixturePackages.some(({ ledger }) => ledger.entries.some(
        (entry) => entry.entryId === missingEntryId,
      ))
      || (
        ledgerBound
        && fixturePackageIndexes.some((packageIndex) => (
          physicalPackageIndexes.has(packageIndex)
          !== ledgerPackageIndexes.has(packageIndex)
        ))
      )
    ) ? [{ code: 'installation-recovery-required' }] : [],
  });
}

type FixtureRelease = Readonly<{
  packageIndex: number;
  version: string;
  artifactSha256?: string;
  character?: boolean;
  worldbook?: string | { target: WorkshopEntryPatchTarget; textPatch: WorkshopTextPatch };
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}>;

async function createSignedFixture(
  packageCount = 1,
  releaseReadme = '',
  includeCardManifest = false,
  cardManifest: PublishedCardManifest | null = null,
  options: Readonly<{
    withdrawnPackageIndexes?: readonly number[];
    priorCore?: boolean;
    presetOnly?: boolean;
    missingEntryKind?: 'worldbook' | 'regex';
    releases?: readonly FixtureRelease[];
  }> = {},
): Promise<Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  descriptorBytes: Uint8Array<ArrayBuffer>;
  indexBytes: Uint8Array<ArrayBuffer>;
  releaseDocumentBytes: Uint8Array<ArrayBuffer>;
  releaseDocumentBytesByPackage: readonly Uint8Array<ArrayBuffer>[];
  releaseDocumentResources: readonly Readonly<{
    url: string;
    bytes: Uint8Array<ArrayBuffer>;
  }>[];
  rawPublicKey: Uint8Array;
}>> {
  const releases: NonNullable<typeof options.releases> = options.releases ?? Array.from(
    { length: packageCount },
    (_, packageIndex) => ({ packageIndex, version }),
  );
  const releaseDocuments = await Promise.all(releases.map(
    async (release) => {
      const { packageIndex, version: releaseVersion } = release;
      const indexedPackageId = fixturePackageId(packageIndex);
      const indexedEntryId = fixtureEntryId(packageIndex);
      const releaseDocumentInput = {
        schemaVersion: 1,
        package: {
          type: 'dlc',
          id: indexedPackageId,
          name: indexedPackageId.slice('dlc:'.length),
          version: releaseVersion,
          displayName: packageIndex === 0
            ? 'Worker fixture release'
            : `Worker fixture release ${packageIndex}`,
        },
        summary: 'A strict Worker fixture release',
        tags: ['utility'] as ['utility'],
        artifact: {
          sha256: release.artifactSha256 ?? fixtureArtifactSha256(packageIndex),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
        dependencies: release.dependencies ?? { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: release.conflicts ?? {},
        entries: {
          [indexedEntryId]: {
            type: 'regex',
            defaultEnabled: true,
            content: {
              id: `00000000-0000-4000-8000-${(packageIndex + 1)
                .toString().padStart(12, '0')}`,
              scriptName: packageIndex === 0
                ? 'Worker fixture entry'
                : `Worker fixture entry ${packageIndex + 1}`,
              disabled: false,
              runOnEdit: false,
              findRegex: packageIndex === 0
                ? 'fixture'
                : `fixture-${packageIndex + 1}`,
              trimStrings: [],
              replaceString: packageIndex === 0
                ? 'PRIVATE_RELEASE_BODY'
                : `PRIVATE_RELEASE_BODY_${packageIndex + 1}`,
              placement: [1],
              substituteRegex: 0,
              minDepth: null,
              maxDepth: null,
              markdownOnly: false,
              promptOnly: false,
            },
          },
        },
        ordering: {
          worldbookOrder: [],
          regexOrder: [indexedEntryId],
          styleOrder: [stylePath],
        },
        readme: releaseReadme,
        styles: { [stylePath]: 'PRIVATE_STYLE_BODY' },
        assets: {},
      } as const;
      const missingEntryKind = packageIndex === 0 ? options.missingEntryKind : undefined;
      if (missingEntryKind) {
        Object.assign(releaseDocumentInput.entries, {
          [missingEntryId]: missingEntryKind === 'regex'
            ? {
                ...releaseDocumentInput.entries[indexedEntryId],
                content: {
                  ...releaseDocumentInput.entries[indexedEntryId]!.content,
                  id: missingRegexId,
                  scriptName: 'Deleted managed Regex',
                },
              }
            : {
                type: 'worldbook',
                defaultEnabled: true,
                content: {
                  displayName: 'Deleted managed Worldbook',
                  images: [],
                  worldbook: createDymodTestWorldbook(),
                },
              },
        });
        Object.assign(releaseDocumentInput.ordering, missingEntryKind === 'regex'
          ? { regexOrder: [indexedEntryId, missingEntryId] }
          : { worldbookOrder: [missingEntryId] });
      }
      const content = options.presetOnly ? {...releaseDocumentInput, schemaVersion: 2, dependencies: {}, entries: {}, openingPresets: {[indexedEntryId]: {displayName: '开局姓名', scope: 'partial', values: {protagonist: {name: '林青'}}}}, ordering: {worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [indexedEntryId]}, styles: {}} : releaseDocumentInput;
      const body = release.worldbook;
      const encoded = body !== undefined ? encodeRegistryCanonicalJson(releaseDocumentWireSchemaV4, {
        ...content, schemaVersion: 4, contentVersion: 4, openingPresets: {},
        entries: { [indexedEntryId]: typeof body === 'string'
          ? { type: release.character ? 'character' : 'worldbook', operation: 'add', defaultEnabled: true, content: {
              displayName: 'Snow', worldbook: { ...createDymodTestWorldbook(), content: body }, images: [],
            } }
          : { type: 'worldbook', operation: 'replace', ...body } },
        ordering: { ...content.ordering, scriptOrder: [], openingPresetOrder: [],
          worldbookOrder: typeof body === 'string' ? [indexedEntryId] : [], regexOrder: [] },
      }) : options.presetOnly
        ? encodeRegistryCanonicalJson(releaseDocumentWireSchemaV2, content)
        : encodeRegistryCanonicalJson(releaseDocumentWireSchemaV1, content);
      return Object.freeze({
        packageIndex,
        pathname: `packages/${fixturePackageRecordId(packageIndex)}`
          + `/releases/${releaseVersion}/release-document.json`,
        input: content,
        worldbook: body !== undefined,
        counts: {
          worldbookEntries: ((body !== undefined && !release.character) || missingEntryKind === 'worldbook' ? 1 : 0),
          characterEntries: release.character ? 1 : 0,
          regexEntries: (options.presetOnly || body !== undefined ? 0 : missingEntryKind === 'regex' ? 2 : 1),
        },
        encoded,
        sha256: await sha256(encoded.bytes),
      });
    },
  ));
  const primaryReleaseDocument = releaseDocuments[0];
  if (!primaryReleaseDocument) throw new TypeError('Expected a package fixture');
  const withdrawnPackageIndexes = new Set(
    options.withdrawnPackageIndexes ?? [],
  );
  const releasesByPackage = Array.from({ length: packageCount }, (_, packageIndex) => (
    releaseDocuments.filter((release) => release.packageIndex === packageIndex)
  ));
  const packages = releasesByPackage.map((packageReleases) => (
    [...packageReleases].sort((left, right) => (
      semver.rcompare(left.input.package.version, right.input.package.version)
    ))
  )).map((packageReleases, packageIndex) => (
    withdrawnPackageIndexes.has(packageIndex)
      ? {
          packageId: fixturePackageId(packageIndex),
          availability: 'withdrawn' as const,
          releases: packageReleases.map((releaseDocument) => ({
            version: releaseDocument.input.package.version,
            artifact: {
              sha256: releaseDocument.input.artifact.sha256,
            },
            dependencies: releaseDocument.input.dependencies,
            conflicts: releaseDocument.input.conflicts,
          })),
        }
      : {
          packageId: fixturePackageId(packageIndex),
          type: 'dlc' as const,
          availability: 'available' as const,
          publisher: null,
          releases: packageReleases.map((releaseDocument) => ({
            version: releaseDocument.input.package.version,
            availability: 'available' as const,
            displayName: releaseDocument.input.package.displayName,
            summary: releaseDocument.input.summary,
            tags: releaseDocument.input.tags,
            publishedAt: createdAt,
            counts: {
              dependencies: Object.keys(releaseDocument.input.dependencies).length,
              conflicts: Object.keys(releaseDocument.input.conflicts).length,
              ...releaseDocument.counts,
              openingPresets: options.presetOnly ? 1 : 0,
              styles: options.presetOnly ? 0 : 1,
              assets: 0,
            },
            dependencies: releaseDocument.input.dependencies,
            conflicts: releaseDocument.input.conflicts,
            thumbnail: null,
            artifact: releaseDocument.input.artifact,
            releaseDocument: {
              pathname: releaseDocument.pathname,
              sha256: releaseDocument.sha256,
              byteLength: releaseDocument.encoded.byteLength,
              mediaType: 'application/json' as const,
            },
          })),
        }
  ));
  const emptyDirectory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  const index = {
    schemaVersion: 3,
    openingDirectory: openingDirectoryLocator(emptyDirectory),
    cardManifests: cardManifest === null
      ? includeCardManifest ? [{
      coreVersion: '5.2.0',
      source: {
        catalogVersion: 'v52',
        formalName: 'PRIVATE_CARD_ALPHA',
        aliases: [],
        contentHash: `sha256:${'f'.repeat(64)}`,
      },
      components: [manifestComponent({
        id: 'daoyuan.core',
        displayName: '道源核心',
        required: true,
        memberEntryIds: ['daoyuan.worldbook.core_lore'],
      })],
      entries: [{
        entryId: 'daoyuan.worldbook.core_lore',
        kind: 'worldbook',
        provenance: 'source-backed',
        defaultEnabled: true,
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: 7,
          sourceName: 'Core Lore',
          contentHash: `sha256:${'e'.repeat(64)}`,
        },
      }],
        } satisfies CardManifestDataV1] : []
      : [cardManifest],
    packages: packages.sort((a, b) => a.packageId < b.packageId ? -1 : 1),
  };
  if (options.priorCore) {
    const cards = index.cardManifests;
    const current = cards[0]!;
    if (!('components' in current)) throw new TypeError('Expected historical card');
    cards.unshift({
      ...current, coreVersion: '5.1.0',
      source: { ...current.source, catalogVersion: 'v51', formalName: 'Previous core' },
    });
  }
  // Scripts and text patches need the tagged vocabulary. The other fixtures exercise the shipped v3 reader.
  const current = (cardManifest && !('components' in cardManifest)) || primaryReleaseDocument.worldbook ? decodeRegistryIndexWire({ ...index, cardManifests: [] }) : null;
  const indexIdentity = current ? (await encodeVerifiedRegistryIndex({
    ...current, cardManifests: index.cardManifests, packages: current.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : ({
      ...pkg, releases: pkg.releases.map(release => ({ ...release, contentVersion: 4 })),
    })),
  })).identity : await identifyRegistryIndex(cardManifest?.contentVersion === 2 && 'components' in cardManifest
    ? {
        schemaVersion: 5,
        packages: [],
        openingDirectory: { sha256: index.openingDirectory.sha256, byteLength: index.openingDirectory.byteLength },
        cardManifests: [compactRegistryCardManifest(cardManifest)],
      }
    : index);
  const keyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected Ed25519 key pair');
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt,
    expiresAt,
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    ).buffer,
  ));
  const descriptor = {
    ...unsignedDescriptor,
    signature: {
      ...unsignedDescriptor.signature,
      value: encodeBase64Url(signature),
    },
  } satisfies RegistrySnapshotDescriptorWireV1;
  return Object.freeze({
    descriptor,
    descriptorBytes: Uint8Array.from(encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).bytes),
    indexBytes: Uint8Array.from(indexIdentity.bytes),
    releaseDocumentBytes: Uint8Array.from(primaryReleaseDocument.encoded.bytes),
    releaseDocumentBytesByPackage: Object.freeze(releasesByPackage.map(
      (packageReleases) => {
        const release = packageReleases[0];
        if (!release) throw new TypeError('Missing package release fixture');
        return Uint8Array.from(release.encoded.bytes);
      },
    )),
    releaseDocumentResources: Object.freeze(releaseDocuments.map(
      ({ pathname, encoded }) => ({
        url: new URL(pathname, contentBaseUrl).toString(),
        bytes: Uint8Array.from(encoded.bytes),
      }),
    )),
    rawPublicKey: new Uint8Array(await nativeSubtleForTest().exportKey(
      'raw',
      keyPair.publicKey,
    )),
  });
}

function createAcceptancePort(
  fixture: SignedFixture,
): WorkshopPreviewWorkerRegistryAcceptancePort {
  return async ({ descriptorBytes, indexBytes, observedAtEpochMilliseconds }) => {
    const descriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      descriptorBytes,
    );
    await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      descriptor.wire,
      {
        trustDomain: 'preview',
        keyId,
        rawPublicKey: fixture.rawPublicKey,
      },
    );
    assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor.wire,
      observedAtEpochMilliseconds,
    );
    const index = await verifyRegistryIndexBytesAgainstDescriptorV1(
      descriptor.wire,
      indexBytes,
    );
    return Object.freeze({ descriptor: descriptor.wire, index });
  };
}

function createCardBytes(
  privateSuffix = 'ALPHA',
  includeCoreEntry = false,
): Uint8Array<ArrayBuffer> {
  const marker = `[DLC][PRIVATE_TITLE_${privateSuffix}][${version}]`
    + `[${packageId}#${artifactSha256.slice(0, 16)}][${entryId}]`;
  return Uint8Array.from(encoder.encode(JSON.stringify({
    data: {
      name: `PRIVATE_CARD_${privateSuffix}`,
      // SillyTavern omits an empty Worldbook even when the card has installed Regexes.
      character_book: includeCoreEntry ? {
        entries: [{ id: 7, comment: 'Core Lore', content: 'official', enabled: true }],
      } : undefined,
      extensions: {
        regex_scripts: [{
          id: '00000000-0000-4000-8000-000000000001',
          scriptName: marker,
          disabled: false,
          findRegex: `PRIVATE_REGEX_${privateSuffix}`,
        }],
      },
    },
  })));
}

function createManyPackageCardBytes(packageCount: number): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(encoder.encode(JSON.stringify({
    data: {
      name: 'PRIVATE_CARD_PROFILE_LIMIT',
      character_book: { entries: [] },
      extensions: {
        regex_scripts: Array.from({ length: packageCount }, (_, packageIndex) => ({
          id: `00000000-0000-4000-8000-${(packageIndex + 1).toString().padStart(12, '0')}`,
          scriptName: `[DLC][PRIVATE_TITLE_${packageIndex}][${version}]`
            + `[${fixturePackageId(packageIndex)}`
            + `#${fixtureArtifactSha256(packageIndex).slice(0, 16)}][${entryId}]`,
          disabled: false,
          findRegex: `PRIVATE_REGEX_${packageIndex}`,
        })),
      },
    },
  })));
}

/** Past any fixture snapshot's expiry. */
const SNAPSHOT_LIFETIME_MS = 7 * 24 * 60 * 60 * 1_000;

function createHarness(options: Readonly<{
  fixture: SignedFixture;
  now?: () => number;
  timers?: TimerPort;
  acceptance?: WorkshopPreviewWorkerRegistryAcceptancePort;
  resolverKernel?: LocalPreviewSolverKernelV1;
  onFirstCardMerge?: () => void | Promise<void>;
  onResponse?(response: WorkshopPreviewWorkerResponse): void;
  /** Bare originals stand for a loaded document. */
  readCoreOriginals?: (...card: Parameters<WorkshopPreviewCoreOriginalsReader>) => Promise<CardOriginalsLoad | VerifiedCardOriginals>;
}>) {
  const responses: WorkshopPreviewWorkerResponse[] = [];
  let projection: ReturnType<typeof finalState>['projection'] | undefined;
  const detailResponses: WorkshopLocalPreviewDetailResponse[] = [];
  const tavernApplyResponses: WorkshopTavernApplyWorkerResponse[] = [];
  const { readCoreOriginals } = options;
  const runtime = new WorkshopPreviewWorkerRuntime({
    reportFailure: recordFailure,
    postMessage(message, transfer = []) {
      const delivered = structuredClone(message, { transfer: [...transfer] });
      try {
        const response = decodeWorkshopPreviewWorkerResponse(delivered, projection);
        if (response.kind === 'state' || response.kind === 'snapshot-expired') projection = response.state.projection;
        responses.push(response);
        options.onResponse?.(response);
        return;
      } catch {
        // The runtime shares one Worker transport across independent protocols.
      }
      try {
        tavernApplyResponses.push(
          decodeWorkshopTavernApplyWorkerResponse(delivered),
        );
      } catch {
        detailResponses.push(decodeWorkshopLocalPreviewDetailResponse(delivered));
      }
    },
    acceptRegistrySnapshotBytes: options.acceptance
      ?? createAcceptancePort(options.fixture),
    resolverKernel: options.resolverKernel ?? incompleteResolverKernel,
    now: options.now ?? (() => Date.parse('2026-07-21T00:00:00.000Z')),
    timers: options.timers,
    hooks: options.onFirstCardMerge
      ? { onFirstCardMerge: options.onFirstCardMerge }
      : undefined,
    readCoreOriginals: readCoreOriginals && (async (card) => {
      const read = await readCoreOriginals(card);
      return 'status' in read ? read : { status: 'loaded', originals: read };
    }),
  });
  let revision = 0;
  return {
    runtime,
    responses,
    async send(
      payload: WorkerRequestPayload,
      actionId = `action_${revision + 1}`,
    ): Promise<WorkshopPreviewWorkerResponse[]> {
      responses.length = 0;
      revision += 1;
      await runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId,
      } as WorkshopPreviewWorkerRequest));
      return [...responses];
    },
    bootstrap(): Promise<WorkshopPreviewWorkerResponse[]> {
      return this.send({
        kind: 'bootstrap-registry',
        descriptorBytes: options.fixture.descriptorBytes,
        indexBytes: options.fixture.indexBytes,
      });
    },
    request(
      payload: WorkerRequestPayload,
      actionId = `action_${revision + 1}`,
    ): Promise<boolean> {
      responses.length = 0;
      revision += 1;
      return runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
        ...payload,
        sessionRevision: revision,
        actionId,
      } as WorkshopPreviewWorkerRequest));
    },
    currentRevision: () => revision,
    async createTavernApplyPlan(
      snapshotId: string,
    ): Promise<readonly WorkshopTavernApplyWorkerResponse[]> {
      tavernApplyResponses.length = 0;
      await runtime.handleMessage(encodeWorkshopTavernApplyWorkerRequest({
        source: 'daoyuan-workshop-tavern-apply-worker',
        type: 'create-apply-plan',
        requestId: `tavern_apply_${revision}`,
        snapshotId,
        sessionRevision: revision,
      }));
      return [...tavernApplyResponses];
    },
    async detailNode(
      ownerId: string,
      nodeKind: 'core' | 'package' = 'core',
    ): Promise<readonly WorkshopLocalPreviewDetailResponse[]> {
      detailResponses.length = 0;
      await runtime.handleMessage(encodeWorkshopLocalPreviewDetailRequest({
        channel: 'local-preview-detail',
        requestId: `detail_${revision}`,
        sessionRevision: revision,
        kind: 'node',
        nodeKind,
        ownerId,
      }));
      return [...detailResponses];
    },
    async restoreChanges(
      target: Readonly<{ packageId: string; entryId: string }>,
    ): Promise<readonly WorkshopLocalPreviewDetailResponse[]> {
      detailResponses.length = 0;
      await runtime.handleMessage(encodeWorkshopLocalPreviewDetailRequest({
        channel: 'local-preview-detail',
        requestId: `detail_${revision}`,
        sessionRevision: revision,
        kind: 'restore-changes',
        target,
      }));
      return [...detailResponses];
    },
  };
}

type WorkerRequestPayload =
  WorkshopPreviewWorkerRequest extends infer Request
    ? Request extends WorkshopPreviewWorkerRequest
      ? Omit<Request, 'sessionRevision' | 'actionId'>
      : never
    : never;

/**
 * The responses as the page's projection reads them. A failure's exception
 * is local diagnostic text for the page's consented reporter; it is the only
 * field that may carry raw exception text.
 */
function withoutExceptions(responses: readonly WorkshopPreviewWorkerResponse[]) {
  return responses.map((response) => {
    if (response.kind !== 'error') return response;
    const { exception: _exception, ...failure } = response.failure;
    return { ...response, failure };
  });
}

function finalState(responses: readonly WorkshopPreviewWorkerResponse[]) {
  const response = [...responses].reverse().find(({ kind }) => kind === 'state');
  if (!response || response.kind !== 'state') throw new TypeError('Expected state');
  return response.state;
}

type WorkerViewState = ReturnType<typeof finalState>;

function packageIntentSelections(state: WorkerViewState) {
  return state.projection.packages.filter(({ intent }) => intent !== null);
}

function installedPackageSelections(state: WorkerViewState) {
  return state.projection.packages.filter(({ actual }) => actual);
}

function releaseDocumentFetchPlan(
  responses: readonly WorkshopPreviewWorkerResponse[],
) {
  const plan = responses.find(({ kind }) => kind === 'release-document-fetch-plan');
  if (!plan || plan.kind !== 'release-document-fetch-plan') {
    throw new TypeError('Expected ReleaseDocument hydration plan');
  }
  return plan;
}

function fixtureDocumentsForPlan(
  fixture: SignedFixture,
  plan: ReturnType<typeof releaseDocumentFetchPlan>,
) {
  return plan.resources.map(({ url }) => {
    const document = fixture.releaseDocumentResources.find((resource) => (
      resource.url === url
    ));
    if (!document) throw new TypeError('Missing ReleaseDocument resource fixture');
    return { bytes: document.bytes };
  });
}

type ReleaseDocumentFetchPlan = ReturnType<typeof releaseDocumentFetchPlan>;

/**
 * Commits a proposal-lane action. The Worker reuses the releases the session
 * already verified under the pinned Index, so its fetch plan lists only the
 * rest; with nothing left to fetch it commits in the action's own responses
 * and sends no plan. Returns the plan it completed, if any, with the
 * committing responses and their final state.
 */
async function commitProposalReleaseDocuments(
  harness: ReturnType<typeof createHarness>,
  responses: readonly WorkshopPreviewWorkerResponse[],
  documentsFor: (
    plan: ReleaseDocumentFetchPlan,
  ) => Extract<WorkerRequestPayload, {
    kind: 'complete-release-documents';
  }>['documents'] = () => [],
) {
  const plan = responses.find(({ kind }) => kind === 'release-document-fetch-plan');
  if (!plan || plan.kind !== 'release-document-fetch-plan') {
    return { plan: null, responses, state: finalState(responses) } as const;
  }
  expect(responses.some(({ kind }) => kind === 'state')).toBe(false);
  const completion = await harness.send({
    kind: 'complete-release-documents',
    requestId: plan.requestId,
    documents: documentsFor(plan),
  });
  return { plan, responses: completion, state: finalState(completion) } as const;
}

async function bootRegexWorker(packageCount = 1) {
  const card = await customRegexCardFixture();
  const fixture = await createSignedFixture(packageCount, '', false, card.manifest);
  const harness = createHarness({ fixture, resolverKernel });
  await harness.bootstrap();
  return { card, fixture, harness };
}

async function prepareInstalledPackageUpdate(
  snapshotId: string,
  withInstalledConflict = false,
) {
  const card = await customRegexCardFixture();
  const coreDependency = { 'daoyuan.core': '>=5.2.0 <6.0.0' };
  const fixture = await createSignedFixture(5, '', false, card.manifest, {
    releases: [{
      packageIndex: 0,
      version: '1.0.0',
    }, {
      packageIndex: 0,
      version: '1.0.1',
      artifactSha256: '7'.repeat(64),
      dependencies: { ...coreDependency, [fixturePackageId(1)]: '^1.0.0' },
    }, {
      packageIndex: 1,
      version: '1.0.0',
      dependencies: { ...coreDependency, [fixturePackageId(2)]: '^1.0.0' },
    }, {
      packageIndex: 2,
      version: '1.0.0',
    }, {
      packageIndex: 3,
      version: '1.0.0',
      conflicts: { [fixturePackageId(2)]: '^1.0.0' },
    }, {
      packageIndex: 4, version: '1.0.0', dependencies: { 'daoyuan.core': '>=5.7.0' },
    }],
  });
  const harness = createHarness({ fixture, resolverKernel });
  await harness.bootstrap();
  await harness.send({
    kind: 'import-tavern-snapshot',
    snapshotId,
    snapshotBytes: await installedPackageTavernSnapshotBytes(
      card,
      fixture,
      snapshotId,
      card.manifest.source.formalName,
      true,
      withInstalledConflict ? [0, 3] : [0],
    ),
  });
  const actualPlan = releaseDocumentFetchPlan(await harness.send({
    kind: 'prepare-actual-release-documents',
  }));
  const initialState = finalState(await harness.send({
    kind: 'complete-actual-release-documents',
    requestId: actualPlan.requestId,
    documents: fixtureDocumentsForPlan(fixture, actualPlan),
  }));
  const select = async (
    id: string,
    intent: Extract<WorkerRequestPayload, { kind: 'set-package-intent' }>['intent'],
  ) => {
    const responses = await harness.send({ kind: 'set-package-intent', packageId: id, intent });
    return (await commitProposalReleaseDocuments(harness, responses, (plan) => fixtureDocumentsForPlan(fixture, plan))).state;
  };
  return { card, fixture, harness, initialState, select };
}

async function prepareWithdrawnPackageRemoval(
  snapshotId: string,
  options: Readonly<{
    brokenMarker?: boolean;
    crossPackagePartialApply?: boolean;
    missingRetainedPackageMarker?: boolean;
  }> = {},
) {
  const card = await customRegexCardFixture();
  const withdrawnPackageIndex = 1;
  const withdrawnPackageId = fixturePackageId(withdrawnPackageIndex);
  const fixture = await createSignedFixture(
    2,
    '',
    false,
    card.manifest,
    { withdrawnPackageIndexes: [withdrawnPackageIndex] },
  );
  const physicalPackageIndexes = options.missingRetainedPackageMarker
    ? [withdrawnPackageIndex]
    : [0, withdrawnPackageIndex];
  let ledgerPackageIndexes: readonly number[] | undefined;
  if (options.crossPackagePartialApply) {
    ledgerPackageIndexes = [withdrawnPackageIndex];
  } else if (options.missingRetainedPackageMarker) {
    ledgerPackageIndexes = [0, withdrawnPackageIndex];
  }
  const harness = createHarness({ fixture, resolverKernel });
  await harness.bootstrap();
  await harness.send({
    kind: 'import-tavern-snapshot',
    snapshotId,
    snapshotBytes: await installedPackageTavernSnapshotBytes(
      card,
      fixture,
      snapshotId,
      card.manifest.source.formalName,
      true,
      physicalPackageIndexes,
      {
        ...(options.brokenMarker
          ? { unrecognizedLedgerEntryPackageIndex: withdrawnPackageIndex }
          : {}),
        ...(ledgerPackageIndexes
          ? { ledgerPackageIndexes }
          : {}),
      },
    ),
  });

  const actualPlanning = await harness.send({
    kind: 'prepare-actual-release-documents',
  });
  const actualPlan = actualPlanning.find(
    ({ kind }) => kind === 'release-document-fetch-plan',
  );
  if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
    throw new TypeError('Expected withdrawn source hydration plan');
  }
  const availableDocuments = [{ bytes: fixture.releaseDocumentBytesByPackage[0]! }];
  expect(actualPlan.resources).toHaveLength(availableDocuments.length);
  await harness.send({
    kind: 'complete-actual-release-documents',
    requestId: actualPlan.requestId,
    documents: availableDocuments,
  });

  const removing = await harness.send({
    kind: 'set-package-intent',
    packageId: withdrawnPackageId,
    intent: { operation: 'remove' },
  });
  // The retained target release was verified by the actual lane, so the
  // removal commits without another ReleaseDocument round trip.
  const { plan: removalPlan, state: removed } = await commitProposalReleaseDocuments(
    harness,
    removing,
  );
  expect(removalPlan).toBeNull();
  return { harness, removed, withdrawnPackageId } as const;
}

describe('Workshop preview Worker runtime', () => {
  function nativeBindings(card: Awaited<ReturnType<typeof loadVerifiedCardCoreSnapshot>>['card'],
    originals: ReturnType<typeof decodeCardOriginalsDocument>) {
    return {
      worldbookEntries: card.entries.flatMap(({ sourceBinding, entryId, defaultEnabled }) => {
        const original = originals.originals[entryId];
        if (sourceBinding.sourceType !== 'worldbook' || original?.status !== 'available') return [];
        const entry = projectWorkshopDymodWorldbookToTavernV2(
          original.content.worldbook as Parameters<typeof projectWorkshopDymodWorldbookToTavernV2>[0],
          sourceBinding.sourceName, defaultEnabled,
        );
        return [{ sourceId: 'primary_book_' + sourceBinding.sourceId, source: 'primary' as const, managed: null,
          entry: { ...entry, uid: sourceBinding.sourceId } }];
      }),
      regexes: card.entries.flatMap(({ sourceBinding, entryId, defaultEnabled }) => {
        const original = originals.originals[entryId];
        if (sourceBinding.sourceType !== 'regex' || original?.status !== 'available') return [];
        const regex = projectWorkshopDymodRegexToTavernV1(
          original.content as Parameters<typeof projectWorkshopDymodRegexToTavernV1>[0],
          sourceBinding.sourceName, sourceBinding.sourceId, defaultEnabled,
        );
        return [{ sourceId: 'regex_' + sourceBinding.sourceId, managed: null, regex }];
      }),
    };
  }

  /** A card with injection installed and local edits, as Tavern captures it. */
  async function importInstalledInjection(
    initial: typeof installedInjectionEdits[number] | Readonly<{
      bodies?: typeof directoryInjectionVectors[number]['bodies'];
      enabled?: readonly number[];
      padNames?: boolean;
    }>,
    available: (entryId: string) => boolean = () => true,
    /** `recorded` is the card version its Workshop book was last saved on. */
    { version = '5.7.0', recorded = version, records = 'all' }: Readonly<{
      version?: string; recorded?: string; records?: typeof directoryInjectionVectors[number]['records'];
    }> = {},
  ) {
    const { card } = await loadVerifiedCardCoreSnapshot(version);
    const originals = decodeCardOriginalsDocument((await buildRegisteredCardOriginalsDocument(
      version, await readRegisteredCardSourceFile(version))).json);
    const pool = buildWorkshopCharacterPoolDlcRelease(version);
    const fixture = await createSignedFixture(1, '', false, card);
    const harness = createHarness({ fixture, resolverKernel, readCoreOriginals: async ({ entries }) => {
      try {
        return new Map(entries.flatMap(({ entryId }) => {
          const original = originals.originals[entryId];
          return original?.status === 'available' && available(entryId) ? [[entryId, original.content] as const] : [];
        }));
      } catch (error) {
        if (error instanceof CardOriginalsLoadError) return { status: 'unavailable', error };
        throw error;
      }
    } });
    await harness.bootstrap();
    const native = nativeBindings(card, originals);
    const ids = new Map(card.entries.map(entry => [entry.entryId, entry.sourceBinding.sourceId]));
    const snapshotId = 'snapshot_installed_injection';
    const slots = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(member => ids.get(member.sourceEntryId));
    const read = (edit: typeof initial) => harness.send({ kind: 'import-tavern-snapshot', snapshotId, snapshotBytes: encodeWorkshopTavernSnapshotBytes({
      ...currentTavernSnapshot(), snapshotId, cardName: card.source.formalName,
      regexes: native.regexes.flatMap(row => {
        const index = slots.indexOf(row.regex.id);
        if (index < 0) return [row];
        const [find, replace] = workshopCharacterPoolSlotPatch(version, index);
        const slot = index === 0 && 'slot' in edit ? edit.slot : {};
        return slot === null ? [] : [{ ...row, regex: {
          ...row.regex, findRegex: find.value, replaceString: replace.value, ...slot,
          ...('padNames' in edit && edit.padNames && { scriptName: row.regex.scriptName + ' ' }),
        } }];
      }),
      worldbookEntries: native.worldbookEntries.map(row => {
        const { uid } = row.entry;
        const controller = workshopDirectoryController.controllers.find(item => ids.get(item.entryId) === uid);
        const content = controller?.reads.reduce((text, read) => text.replace(read.before, read.after), row.entry.content);
        const body = 'bodies' in edit ? edit.bodies?.[uid] : undefined;
        const change = body ? { content: body(content ?? row.entry.content) } : 'uid' in edit && uid === edit.uid ? edit.entry : {};
        return { ...row, entry: { ...row.entry, ...(content && { content }), ...change,
          ...('padNames' in edit && edit.padNames && (controller || uid === 5) && { name: '\t' + row.entry.name + '　\r\nNotes' }),
          ...('enabled' in edit && edit.enabled?.includes(uid) && { enabled: true }),
        } };
      }),
      installation: records === 'no-book' ? null : {
        installationId: '01890d57-02d8-4cc1-98a1-123456789777', revision: 2,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: fixture.descriptor.indexSha256 },
        planHash: '6'.repeat(64), packages: [], coreVersion: recorded,
        installedBuiltinDlcs: [...cardBundles(recorded).map(bundle => bundle.packageId), ...records === 'none' ? [] : [pool.packageId]].sort(),
        replacements: pool.entries.slice(0, { all: undefined, 'one-controller-missing': -1, none: 0 }[records]).map(({ target, type }) => ({
          target, kind: type, ownerVersion: recorded,
          declarations: [{ packageId: pool.packageId, version: recorded, entryId: target.entryId }],
        })),
      },
    }) });
    await read(initial);
    /** Add a MOD that has nothing to do with injection. */
    const addMod = async () => (await commitProposalReleaseDocuments(harness, await harness.send({
      kind: 'set-package-intent', packageId: fixturePackageId(0), intent: { operation: 'add-unlocked' },
    }), plan => fixtureDocumentsForPlan(fixture, plan))).state;
    return { harness, snapshotId, card, pool, ids, native, read, addMod, checked: finalState(await harness.send({ kind: 'repair' })) };
  }

  it.each(installedInjectionEdits)('blocks $name in Preview on the same installation as Tavern', async edit => {
    const { harness, snapshotId, card, pool, ids, checked } = await importInstalledInjection(edit);
    const code = 'uid' in edit && (edit.uid === 36 || edit.uid === 5)
      ? 'content' in edit.entry ? 'WORLDBOOK_DIRECTORY_INVALID' : 'WORLDBOOK_DIRECTORY_MISSING'
      : edit.failure === 'replacement-patch-invalid' ? 'CHARACTER_POOL_SLOT_INVALID'
      : 'slot' in edit ? 'REPLACEMENT_TARGET_INVALID' : 'TAVERN_APPLY_PLAN_INVALID';
    expect(checked.projection.graph.verdict).toMatchObject({
      verdict: 'invalid', diagnosticCodes: expect.arrayContaining([code]),
    });
    expect(checked.projection.capabilities.tavernApply).toBeNull();
    const target = 'slot' in edit && edit.slot && 'replaceString' in edit.slot ? pool.entries[0]!.target
      : 'uid' in edit && edit.uid === 93 ? pool.entries.find(item => ids.get(item.target.entryId) === edit.uid)!.target
      // A directory no patch writes returns to its own original, unless its title no longer identifies it.
      : 'uid' in edit && (edit.uid === 36 || edit.uid === 5) && 'content' in edit.entry
        ? { packageId: 'daoyuan.core', entryId: card.entries.find(item => item.sourceBinding.sourceId === edit.uid)!.entryId }
        : null;
    if (target) {
      const restored = finalState(await harness.send({ kind: 'restore-replacement-targets', targets: [target] }));
      expect(restored.projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
      // A patched target returns to its original with the active patch, not to the bare original.
      const expected = 'slot' in edit ? workshopCharacterPoolSlotPatch('5.7.0', 0)[1].value : expect.any(String);
      expect(await harness.restoreChanges(target)).toMatchObject([{ status: 'success', result: { detail: { changes: [
        { before: 'Local', after: expected },
      ] } } }]);
      expect(await harness.createTavernApplyPlan(snapshotId)).toMatchObject([{
        type: 'apply-plan', plan: { target: { replacements: expect.arrayContaining([expect.objectContaining({ target, write: 'restore' })]) } },
      }]);
      expect(finalState(await harness.send({ kind: 'undo' })).projection.capabilities.tavernApply).toBeNull();
    }
    harness.runtime.dispose();
  });

  it.each(directoryInjectionVectors)('reports $name as chat does', async ({ records, bodies, expected }) => {
    const { harness, checked } = await importInstalledInjection({ bodies }, undefined, { version: '5.7.1', records });
    const live = checked.card?.injection?.live;
    expect(live ? { reason: live.reason, recovery: live.recovery } : null)
      .toEqual(expected && { reason: expected.reason, recovery: expected.recovery });
    if (expected?.reason === null) {
      expect(checked.projection.graph.verdict.diagnosticCodes).not.toContain('CHARACTER_POOL_SLOT_INVALID');
      expect(checked.card?.injection?.resets).toEqual([]);
    } else if (expected?.reason === 'controller-incomplete') {
      expect(checked.projection.graph.verdict.diagnosticCodes).toContain('CHARACTER_POOL_SLOT_INVALID');
    }
    harness.runtime.dispose();
  });

  it('keeps injection available when only the padding around its native names changes', async () => {
    const { harness, pool, checked } = await importInstalledInjection({ padNames: true });
    expect(checked.projection.graph.nodes.find(node => node.ownerId === pool.packageId)?.attention).toBe('none');
    expect(checked.card?.injection?.live?.reason).toBeNull();
    expect(checked.projection.capabilities.tavernApply).not.toBeNull();
    harness.runtime.dispose();
  });

  it.each(['no-book', 'none', 'one-controller-missing'] as const)('plans the recovery of leftover reads on first open with %s', async records => {
    const { harness, snapshotId, pool, addMod, checked } = await importInstalledInjection({}, undefined, { records });
    const live = { reason: records === 'no-book' ? 'managed-worldbook-missing' : 'injection-unrecorded', recovery: 'record', affected: [] };
    const unfiltered = ({ projection }: typeof checked) => projection.overlay.items.find(({ code }) => code === 'DIRECTORY_FILTERING_UNAVAILABLE');
    // The plan repairs it, so it is an adjustment to review and not a finding too.
    expect(unfiltered(checked)).toBeUndefined();
    // An installed injection only gets its missing record back; the others are a suggestion to decline.
    const suggested = records !== 'one-controller-missing';
    expect(checked.card?.injection).toEqual({ live, pending: [{ kind: 'record' }], resets: [] });
    expect(checked.poolPlan).toBe(suggested ? 'suggested' : undefined);
    expect(checked.projection.graph.verdict.diagnosticCodes).not.toContain('MODIFIED_LOCAL_CONTENT');
    const targets = async () => {
      const [prepared] = await harness.createTavernApplyPlan(snapshotId);
      if (prepared?.type !== 'apply-plan') throw new Error('Expected an apply plan');
      return prepared.plan.target;
    };
    const recovery = pool.entries.map(({ target }) => [target.entryId, 'reconcile', 1]).sort();
    const writes = ({ replacements }: Awaited<ReturnType<typeof targets>>) =>
      replacements.map(({ target, write, declarations }) => [target.entryId, write, declarations.length]).sort();
    expect(writes(await targets())).toEqual(recovery);

    if (suggested) {
      const declined = finalState(await harness.send({ kind: 'set-package-intent', packageId: pool.packageId, intent: { operation: 'remove' } }));
      expect(declined.poolPlan).toBe('static');
      expect(declined.projection.diff.summary.hasChanges).toBe(false);
      expect(unfiltered(declined)).toMatchObject({ severity: 'warning', details: [{ kind: 'directory-injection', ...live }] });
    }
    // Saving an unrelated MOD keeps every record there is, and after a refusal claims none and writes no slot or controller.
    const withMod = await addMod();
    expect(withMod.card?.injection).toEqual({ live, pending: suggested ? [] : [{ kind: 'record' }], resets: [] });
    const target = await targets();
    expect(target.packages.map(({ release }) => release.packageId)).toEqual([fixturePackageId(0)]);
    expect(target.installedBuiltinDlcs?.includes(pool.packageId)).toBe(!suggested);
    expect(target.excludedBuiltinDlcs).toBeUndefined();
    expect(writes(target)).toEqual(suggested ? [] : recovery);
    if (suggested) {
      const accepted = finalState(await harness.send({ kind: 'set-package-intent', packageId: pool.packageId, intent: { operation: 'add-unlocked' } }));
      expect(accepted.card?.injection).toEqual({ live, pending: [{ kind: 'record' }], resets: [] });
      expect(writes(await targets())).toEqual(recovery);
    }
    harness.runtime.dispose();
  });

  it.each([
    ['still works', {}, null],
    ['was replaced with its originals', directoryInjectionVectors.find(({ name }) => name === 'both controllers back to the original')!.bodies, 'controller-original'],
  ] as const)('plans a version sync when injection in chat %s', async (_, bodies, reason) => {
    const { harness, checked } = await importInstalledInjection({ bodies }, undefined, { version: '5.7.1', recorded: '5.7.0' });
    expect(checked.card?.injection).toMatchObject({ live: { reason }, pending: [{ kind: 'sync', from: '5.7.0', to: '5.7.1' }], resets: [] });
    expect(checked.projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
    harness.runtime.dispose();
  });

  async function importResetControllers() {
    const { bodies } = directoryInjectionVectors.find(({ name }) => name === 'both controllers back to the original')!;
    const { harness, snapshotId, pool, ids, checked } = await importInstalledInjection({ bodies });
    const targets = pool.entries.flatMap(({ target }) => [93, 155].includes(ids.get(target.entryId) as number) ? [target] : []);
    return { harness, snapshotId, checked, targets, offered: checked.card!.injection! };
  }

  it('offers only the two controllers a reimport reset', async () => {
    const { harness, checked, targets, offered } = await importResetControllers();
    expect(offered).toMatchObject({ live: { reason: 'controller-original', recovery: 'restore' }, pending: [] });
    expect(offered.resets.map(({ target }) => target)).toEqual(expect.arrayContaining(targets));
    expect(offered.resets).toHaveLength(2);
    expect(checked.projection.overlay.items.find(item => item.code === 'CHARACTER_POOL_SLOT_INVALID')?.details)
      .toEqual(expect.arrayContaining(targets.map(target => expect.objectContaining({ ...target, canRestore: true }))));
    expect(checked.projection.capabilities.tavernApply).toBeNull();
    harness.runtime.dispose();
  });

  it('keeps the other controller blocked after a single restore and can undo it', async () => {
    const { harness, targets, offered } = await importResetControllers();
    const partial = finalState(await harness.send({ kind: 'restore-replacement-targets', targets: [targets[0]!] }));
    expect(partial.projection.capabilities.tavernApply).toBeNull();
    expect(partial.card?.injection).toMatchObject({ pending: [{ kind: 'restore', entries: 1 }], resets: [{ target: targets[1] }] });
    expect(partial.projection.overlay.items.find(item => item.code === 'CHARACTER_POOL_SLOT_INVALID')?.details).toMatchObject([targets[1]]);
    expect(finalState(await harness.send({ kind: 'undo' })).card?.injection).toEqual(offered);
    harness.runtime.dispose();
  });

  it('plans and undoes a single grouped restore of both reset controllers', async () => {
    const { harness, snapshotId, targets, offered } = await importResetControllers();
    const restored = finalState(await harness.send({ kind: 'restore-replacement-targets', targets: offered.resets.map(({ target }) => target) }));
    expect(restored.card?.injection).toMatchObject({ pending: [{ kind: 'restore', entries: 2 }], resets: [] });
    const [prepared] = await harness.createTavernApplyPlan(snapshotId);
    if (prepared?.type !== 'apply-plan') throw new Error('Expected an apply plan');
    expect(prepared.plan.target.replacements.filter(({ write }) => write === 'restore').map(({ target }) => target))
      .toEqual(expect.arrayContaining(targets));

    expect(finalState(await harness.send({ kind: 'undo' })).card?.injection).toEqual(offered);
    harness.runtime.dispose();
  });

  it.each(['xuantian', 'immortal'])('enables only ordinary resources in the %s group', async realm => {
    const { harness, ids } = await importInstalledInjection({}, undefined, { version: '5.7.1' });
    const groupId = 'daoyuan.realm.' + realm;
    const state = finalState(await harness.send({
      kind: 'apply-direct-switch', action: { kind: 'apply-entry-group', groupId, action: 'enable-all' },
    }));
    expect(state.projection.graph.verdict.diagnosticCodes).not.toContain('STATIC_DIRECTORY_ENABLED');
    const [response] = await harness.detailNode('daoyuan.core');
    if (response?.status !== 'success' || response.result.kind !== 'node') throw new Error('Expected the core node');
    const { entries, entryGroups } = response.result.node;
    const group = entryGroups.find(item => item.id === groupId)!;
    expect(group).toMatchObject({ canEnableAll: false, canDisableAll: true });
    const members = entries.filter(({ entryId }) => group.memberEntryIds.includes(entryId));
    const disabled = members.filter(({ enabled }) => !enabled.next).map(({ entryId }) => ids.get(entryId));
    expect(disabled.sort()).toEqual(realm === 'xuantian' ? [24, 36] : [5]);
    expect(members.some(({ enabled }) => enabled.installed === false && enabled.next === true)).toBe(true);
    harness.runtime.dispose();
  });

  async function importEditedDirectories() {
    const { after, before } = workshopDirectoryController.controllers[0].reads[1]!;
    const fixture = await importInstalledInjection({
      enabled: [24, 36],
      bodies: {
        93: body => body.replace(after, () => before),
        155: body => body + '\nLocal note',
        36: body => body + '\nAnother note',
      },
    }, undefined, { version: '5.7.1' });
    const { card, harness, checked } = fixture;
    const entry = (uid: number) => card.entries.find(item => item.sourceBinding.sourceType === 'worldbook'
      && item.sourceBinding.sourceId === uid)!;
    const direct = (state: typeof checked) => state.projection.overlay.items.find(item => item.code === 'STATIC_DIRECTORY_ENABLED');
    const target = { packageId: 'daoyuan.core', entryId: entry(93).entryId };
    const close = async () => finalState(await harness.send({
      kind: 'apply-direct-switch', action: {
        kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' }, entryId: entry(36).entryId, enabled: false,
      },
    }));
    const restore = async () => finalState(await harness.send({ kind: 'restore-replacement-targets', targets: [target] }));
    return { ...fixture, entry, direct, target, close, restore };
  }

  it('identifies both enabled directories and only the incomplete controller in Checks', async () => {
    const { harness, checked, direct, target, entry } = await importEditedDirectories();
    expect(direct(checked)?.severity).toBe('warning');
    expect(direct(checked)?.details).toHaveLength(2);
    expect(direct(checked)?.details).toEqual(expect.arrayContaining([24, 36].map(uid => ({
      kind: 'static-directory', entryId: entry(uid).entryId, uid, title: entry(uid).sourceBinding.sourceName, editable: true,
    }))));
    expect(checked.card?.injection?.live?.reason).toBe('controller-incomplete');
    const invalid = checked.projection.overlay.items.find(item => item.code === 'CHARACTER_POOL_SLOT_INVALID');
    expect(invalid?.details).toMatchObject([{ ...target, reason: 'template', source: { uid: 93 }, canRestore: true }]);
    expect(checked.card?.injection?.resets).toEqual([]);
    harness.runtime.dispose();
  });

  it('writes only the selected switch and controller beside other local edits', async () => {
    const { harness, ids, pool, snapshotId, checked, direct, close, restore } = await importEditedDirectories();
    await close();
    const repaired = await restore();
    expect(repaired.card?.injection?.live).toEqual(checked.card?.injection?.live);
    expect(repaired.card?.injection?.pending).toEqual([{ kind: 'restore', entries: 1 }]);
    expect(repaired.projection.graph.verdict.diagnosticCodes).not.toContain('CHARACTER_POOL_SLOT_INVALID');
    expect(direct(repaired)?.details).toMatchObject([{ uid: 24 }]);
    const [prepared] = await harness.createTavernApplyPlan(snapshotId);
    if (prepared?.type !== 'apply-plan') throw new Error('Expected an apply plan');
    const plan = prepared.plan.target;
    expect(plan.installedBuiltinDlcs).toContain(pool.packageId);
    expect(plan.primaryWorldbooks).toMatchObject([{ sourceId: 'primary_book_36', enabled: false }]);
    expect(plan.replacements.filter(({ write }) => write === 'restore').map(item => ids.get(item.target.entryId))).toEqual([93]);
    harness.runtime.dispose();
  });

  it('undoes the controller restore and directory switch separately, in order', async () => {
    const { harness, checked, direct, close, restore } = await importEditedDirectories();
    await close();
    await restore();
    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(direct(undone)?.details).toMatchObject([{ uid: 24 }]);
    expect(undone.card?.injection?.pending).toEqual([]);
    expect(undone.projection.graph.verdict.diagnosticCodes).toContain('CHARACTER_POOL_SLOT_INVALID');
    expect(direct(finalState(await harness.send({ kind: 'undo' })))?.details).toEqual(direct(checked)?.details);
    harness.runtime.dispose();
  });

  it('rechecks live injection and directory warnings on a fresh read with the same snapshot ID', async () => {
    const { harness, checked, direct, read } = await importEditedDirectories();
    expect(checked.card?.injection?.live?.reason).toBe('controller-incomplete');
    expect(direct(checked)?.details).toHaveLength(2);
    await read({});
    const refreshed = finalState(await harness.send({ kind: 'repair' }));
    expect(refreshed.card?.injection?.live).toEqual({ reason: null, recovery: null, affected: [] });
    expect(direct(refreshed)).toBeUndefined();
    const codes = refreshed.projection.graph.verdict.diagnosticCodes;
    for (const code of ['CHARACTER_POOL_SLOT_INVALID', 'DIRECTORY_FILTERING_UNAVAILABLE', 'INJECTION_ENTRIES_RESET']) expect(codes).not.toContain(code);
    harness.runtime.dispose();
  });

  it('never offers a reset for an edited controller', async () => {
    const { harness, checked } = await importInstalledInjection({ bodies: { 93: () => 'Local' } });
    expect(checked.card?.injection).toMatchObject({ live: { reason: 'controller-changed', recovery: null, affected: [{ uid: 24 }, { uid: 36 }] }, pending: [], resets: [] });
    harness.runtime.dispose();
  });

  it('previews, applies and undoes the restore of one unpatched directory beside another local edit', async () => {
    const row = /^.*桃幽.*\n/mu;
    const { harness, snapshotId, card, native, checked } = await importInstalledInjection({ bodies: {
      36: body => body.replace(row, ''), 293: body => body + '\nMy note',
    } });
    const original = native.worldbookEntries.find(({ entry }) => entry.uid === 36)!.entry.content;
    expect(original).toMatch(row);
    const target = { packageId: 'daoyuan.core', entryId: card.entries.find(item => item.sourceBinding.sourceId === 36)!.entryId };
    const entry = async () => {
      const [response] = await harness.detailNode('daoyuan.core');
      if (response?.status !== 'success' || response.result.kind !== 'node') throw new Error('Expected the core node');
      return response.result.node.entries.find(({ entryId }) => entryId === target.entryId)!;
    };
    expect(checked.projection.graph.verdict.diagnosticCodes).toContain('WORLDBOOK_DIRECTORY_INVALID');
    expect(checked.projection.overlay.items.find(item => item.code === 'WORLDBOOK_DIRECTORY_INVALID')?.details)
      .toMatchObject([{ ...target, reason: 'directory', canRestore: true }]);
    expect(await entry()).toMatchObject({ replacement: null, originalRestore: { target, pending: false } });

    const restored = finalState(await harness.send({ kind: 'restore-replacement-targets', targets: [target] }));
    expect(restored.projection.graph.verdict.diagnosticCodes).not.toContain('WORLDBOOK_DIRECTORY_INVALID');
    expect(restored.projection.diff.summary).toMatchObject({ hasChanges: true, changedEntries: 1 });
    expect(restored.undoDepth).toBe(checked.undoDepth + 1);
    expect(await entry()).toMatchObject({
      content: { installedStatus: 'modified', nextStatus: 'exact', changedFromInstalled: true },
      originalRestore: { target, pending: true },
    });
    expect(await harness.restoreChanges(target)).toMatchObject([{ status: 'success', result: { detail: {
      target, changes: [{ fieldId: 'worldbook.content', before: original.replace(row, ''), after: original }],
    } } }]);
    const [prepared] = await harness.createTavernApplyPlan(snapshotId);
    if (prepared?.type !== 'apply-plan') throw new Error('Expected an apply plan');
    // The restore is the only write without a provider, and no switch changes.
    expect(prepared.plan.target.replacements.filter(item => item.write === 'restore')).toEqual([
      expect.objectContaining({ target, kind: 'worldbook', declarations: [] }),
    ]);
    expect(prepared.plan.target).toMatchObject({ cardRegexes: [], primaryWorldbooks: [] });

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.projection.graph.verdict.diagnosticCodes).toContain('WORLDBOOK_DIRECTORY_INVALID');
    expect(undone.projection.diff.summary.hasChanges).toBe(false);
    expect(await harness.restoreChanges(target)).toMatchObject([{ status: 'error', code: 'ENTRY_NOT_FOUND' }]);
    harness.runtime.dispose();
  });

  it.each([
    ['original-unavailable', (): boolean => false],
    ['original-unreachable', (): boolean => { throw new CardOriginalsLoadError('timeout', 'Card originals timed out'); }],
  ] as const)('refuses a restore as %s and offers it again', async (reason, refuse) => {
    let available = false;
    const { harness, card, checked } = await importInstalledInjection(
      { bodies: { 36: () => 'Local' } }, () => available || refuse(),
    );
    // An unread document is not an edit, so the card says its originals are missing.
    const outage = reportedFailures.filter(({ context }) => context.operation === 'preview_card_originals').at(-1);
    expect(checked.card?.originalsUnavailable).toEqual(reason === 'original-unreachable'
      ? { reason: 'timeout', failureId: outage?.failureId } : undefined);
    // The replacement that needs the original already blocks on it, so the failed read is not a second finding.
    const unread = ({ projection }: typeof checked) => projection.graph.verdict.diagnosticCodes
      .filter(code => code === 'REPLACEMENT_ORIGINAL_UNAVAILABLE' || code === 'CARD_ORIGINALS_UNAVAILABLE');
    expect(unread(checked)).toEqual(['REPLACEMENT_ORIGINAL_UNAVAILABLE']);
    const target = { packageId: 'daoyuan.core', entryId: card.entries.find(item => item.sourceBinding.sourceId === 36)!.entryId };
    const refused = (await harness.send({ kind: 'restore-replacement-targets', targets: [target] }))
      .find(message => message.kind === 'error');
    expect(refused?.failure).toMatchObject({ code: 'PACKAGE_SELECTION_INVALID', reason });
    // The card keeps its earlier outage, so only the reply can name this attempt's record.
    const attempt = reportedFailures.filter(({ context }) => context.operation === 'preview_card_originals').at(-1);
    expect(attempt !== outage).toBe(reason === 'original-unreachable');
    expect(refused?.failure.failureId).toBe(attempt?.failureId);
    available = true;
    const restored = finalState(await harness.send({ kind: 'restore-replacement-targets', targets: [target] }));
    expect(restored.undoDepth).toBe(checked.undoDepth + 1);
    expect(restored.card?.originalsUnavailable).toBeUndefined();
    expect(unread(restored)).toEqual([]);
    harness.runtime.dispose();
  });

  it('imports a registered card predating character pools without requesting injection', async () => {
    const version = '5.1.0';
    const core = await loadVerifiedCardCoreSnapshot(version);
    const fixture = await createSignedFixture(1, '', false, core.published.data);
    const harness = createHarness({ fixture, resolverKernel, readCoreOriginals: async () => new Map() });
    await harness.bootstrap();
    const input = await readRegisteredCardSourceFile(version);
    const state = finalState(await harness.send({
      kind: 'import-card', cardBytes: new TextEncoder().encode(JSON.stringify(input)),
    }));
    expect(state.card).toMatchObject({ status: 'exact', coreVersion: version });
    expect(state.card?.bundleControls).toBeUndefined();
    harness.runtime.dispose();
  });

  async function bundleSession(
    coreVersion: string,
    releases: readonly FixtureRelease[],
    recorded?: BuiltinMembership,
  ) {
    const core = await loadVerifiedCardCoreSnapshot(coreVersion);
    const originals = decodeCardOriginalsDocument((await buildRegisteredCardOriginalsDocument(
      coreVersion, await readRegisteredCardSourceFile(coreVersion))).json);
    const fixture = await createSignedFixture(releases.length, '', false, core.card, { releases });
    const harness = createHarness({ fixture, resolverKernel, readCoreOriginals: async ({ entries }) =>
      new Map(entries.flatMap(({ entryId }) => {
        const original = originals.originals[entryId];
        return original?.status === 'available' ? [[entryId, original.content] as const] : [];
      })) });
    await harness.bootstrap();
    const snapshotId = 'snapshot_bundles';
    await harness.send({ kind: 'import-tavern-snapshot', snapshotId, snapshotBytes: encodeWorkshopTavernSnapshotBytes({
      ...currentTavernSnapshot(), snapshotId, cardName: core.card.source.formalName, ...nativeBindings(core.card, originals),
      installation: recorded ? {
        ...recorded, installationId: '01890d57-02d8-4cc1-98a1-123456789777', revision: 1,
        registry: { trustDomain: 'preview', generation: '1', indexSha256: fixture.descriptor.indexSha256 },
        planHash: '6'.repeat(64), packages: [], replacements: [],
      } : null,
    }) });
    const act = async (request: Parameters<typeof harness.send>[0]) => (await commitProposalReleaseDocuments(
      harness, await harness.send(request), plan => fixtureDocumentsForPlan(fixture, plan))).state;
    const set = (id: string, operation: 'add-unlocked' | 'remove' | 'clear') =>
      act({ kind: 'set-package-intent', packageId: id, intent: { operation } });
    await act({ kind: 'repair' });
    return { harness, set, act, snapshotId };
  }

  const statusBarId = 'dlc:daoyuan.qiyue_statusbar';
  function upgradedStatusBarSession(excludedBuiltinDlcs?: BuiltinMembership['excludedBuiltinDlcs']) {
    return bundleSession('5.7.1', [
      { packageIndex: 0, version, worldbook: 'Dependent', dependencies: { [statusBarId]: '5.7.1' } },
    ], {
      coreVersion: '5.7.0',
      installedBuiltinDlcs: cardBundles('5.7.0').map(bundle => bundle.packageId)
        .filter(id => id !== statusBarId && !excludedBuiltinDlcs?.includes(id)).sort(),
      ...(excludedBuiltinDlcs && { excludedBuiltinDlcs }),
    });
  }

  it('automatically proposes a compatible built-in missing from the previous card’s membership', async () => {
    const { harness, set, act, snapshotId } = await upgradedStatusBarSession();
    await set(fixturePackageId(0), 'add-unlocked');
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    if (result?.type !== 'apply-plan') throw new Error('Expected a plan with the required built-in');
    expect(result.plan.target.installedBuiltinDlcs).toContain(statusBarId);
    expect(result.plan.target.automaticBuiltinDlcs).toContain(statusBarId);
    expect(result.plan.target.cardRegexes).toEqual([]);
    expect(result.plan.evidence.map(release => release.packageId)).toEqual([fixturePackageId(0)]);

    const removed = await set(statusBarId, 'remove');
    expect(removed.projection.graph.verdict.diagnosticCodes).toContain('HARD_EXCLUSION_REQUIRED');
    const cleared = await set(statusBarId, 'clear');
    expect(cleared.projection.packages).toContainEqual(expect.objectContaining({ packageId: statusBarId, proposed: true }));
    expect((await act({ kind: 'undo' })).projection.graph.verdict.diagnosticCodes).toContain('HARD_EXCLUSION_REQUIRED');
    harness.runtime.dispose();
  });

  it('keeps a recorded explicit uninstall across upgrades until an explicit addition', async () => {
    const creator = 'dlc:daoyuan.character_creator';
    const { harness, set, snapshotId } = await upgradedStatusBarSession([creator, statusBarId]);
    const added = await set(fixturePackageId(0), 'add-unlocked');
    expect(added.projection.overlay.items.flatMap(item => item.explanations)).toContainEqual(expect.objectContaining({
      kind: 'dependency', targetRemoved: true, target: expect.objectContaining({ nodeId: 'package:' + statusBarId }),
    }));

    await set(statusBarId, 'add-unlocked');
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    if (result?.type !== 'apply-plan') throw new Error('Expected a plan after explicitly restoring the built-in');
    expect(result.plan.source.excludedBuiltinDlcs).toEqual([creator, statusBarId]);
    expect(result.plan.target.installedBuiltinDlcs).toContain(statusBarId);
    expect(result.plan.target.excludedBuiltinDlcs).toEqual([creator]);
    expect(result.plan.target.automaticBuiltinDlcs ?? []).not.toContain(statusBarId);
    const cleared = await set(statusBarId, 'clear');
    expect(cleared.projection.graph.verdict.diagnosticCodes).toContain('HARD_EXCLUSION_REQUIRED');
    harness.runtime.dispose();
  });

  it.each([
    // Production Index 1082 conflict shapes: one shared status bar component, one creator.
    ['5.6.0', 'daoyuan.regex.core.mvu.statusbar', ['dlc:daoyuan.chiyu_statusbar', 'dlc:daoyuan.mvu_statusbar']],
    ['5.7.0', 'daoyuan.regex.core.mvu.statusbar',
      ['dlc:daoyuan.chiyu_statusbar', 'dlc:daoyuan.mvu_statusbar', 'dlc:daoyuan.qiyue_statusbar']],
    ['5.6.0', 'daoyuan.character_creator', ['dlc:daoyuan.character_creator']],
  ])('removes every conflicting inherited bundle in one step on %s for %s', async (coreVersion, componentId, removed) => {
    const { harness, set } = await bundleSession(coreVersion, [
      { packageIndex: 0, version, worldbook: 'Replacement', conflicts: { [componentId]: '*' } },
    ]);
    const installed = await set(fixturePackageId(0), 'add-unlocked');
    expect(installed.projection.packages.filter(item => item.actual && !item.proposed).map(item => item.packageId).sort())
      .toEqual(removed);
    expect(installed.projection.packages).toContainEqual(expect.objectContaining({ packageId: fixturePackageId(0), proposed: true }));
    // The conflict alone set the bundles aside, so they return with its cause.
    const restored = await set(fixturePackageId(0), 'remove');
    expect(restored.projection.packages.filter(item => item.actual && !item.proposed)).toEqual([]);
    harness.runtime.dispose();
  });

  it('keeps both sides of a conflict visible when another root requires the inherited DLC', async () => {
    const creator = 'dlc:daoyuan.character_creator';
    const { harness, set } = await bundleSession('5.7.1', [
      { packageIndex: 0, version, worldbook: 'Replacement', conflicts: { [creator]: '*' } },
      { packageIndex: 1, version, worldbook: 'Dependent', dependencies: { [creator]: '*' } },
    ]);
    await set(fixturePackageId(0), 'add-unlocked');
    const blocked = await set(fixturePackageId(1), 'add-unlocked');
    expect(blocked.projection.graph.verdict.diagnosticCodes).not.toContain('HARD_EXCLUSION_REQUIRED');
    expect(blocked.projection.overlay.items.flatMap(item => item.explanations)).toContainEqual(expect.objectContaining({
      kind: 'conflict', source: expect.objectContaining({ nodeId: 'package:' + fixturePackageId(0) }),
      target: expect.objectContaining({ nodeId: 'package:' + creator }),
    }));
    const resolved = await set(fixturePackageId(0), 'remove');
    expect(resolved.projection.graph.verdict.diagnosticCodes).not.toContain('DEPENDENCY_UNSATISFIABLE');
    expect(resolved.projection.packages).toContainEqual(expect.objectContaining({ packageId: creator, proposed: true }));
    harness.runtime.dispose();
  });

  it('keeps a built-in the user added back a root when a later action conflicts with it', async () => {
    const { harness, set, act } = await bundleSession('5.7.0', [
      { packageIndex: 0, version, worldbook: 'Creator', conflicts: { 'daoyuan.character_creator': '*' } },
      { packageIndex: 1, version, worldbook: 'Independent lore' },
    ]);
    const creator = 'dlc:daoyuan.character_creator';
    await set(creator, 'remove');
    await set(creator, 'add-unlocked');

    const kept = {
      packageId: creator, actual: true, proposed: true, intent: { operation: 'add-unlocked', version: null },
    };
    // The same user choice holds for the conflicting install, for any action after it, and for a repair.
    for (const state of [
      await set(fixturePackageId(0), 'add-unlocked'),
      await set(fixturePackageId(1), 'add-unlocked'),
      await act({ kind: 'repair' }),
    ]) {
      expect(state.projection.packages).toContainEqual(expect.objectContaining(kept));
      expect(state.projection.graph.verdict.diagnosticCodes).toContain('DEPENDENCY_UNSATISFIABLE');
    }
    // Either side of the conflict resolves it.
    const resolved = await set(creator, 'remove');
    expect(resolved.projection.graph.verdict.diagnosticCodes).not.toContain('DEPENDENCY_UNSATISFIABLE');
    expect(resolved.projection.packages).toContainEqual(expect.objectContaining({
      packageId: creator, proposed: false, intent: { operation: 'remove', version: null },
    }));
    // Clearing the choice returns to an inherited root, which can yield to the conflict again.
    const inherited = await set(creator, 'clear');
    expect(inherited.projection.graph.verdict.diagnosticCodes).not.toContain('DEPENDENCY_CONFLICT');
    expect(inherited.projection.packages).toContainEqual(expect.objectContaining({ packageId: creator, proposed: false }));
    harness.runtime.dispose();
  });

  it.each(['5.7.0', '5.7.1'] as const)('plans %s bundles on the original book and adds unified injection on removal', async version => {
    const core = await loadVerifiedCardCoreSnapshot(version);
    const source = await readRegisteredCardSourceFile(version);
    const originals = decodeCardOriginalsDocument((await buildRegisteredCardOriginalsDocument(version, source)).json);
    const bundles = cardBundles(version);
    const pool = buildWorkshopCharacterPoolDlcRelease(version);
    const fixture = await createSignedFixture(2, '', false, core.card, {
      releases: [
        { packageIndex: 0, version, worldbook: 'Dependent', dependencies: { [fixturePackageId(1)]: version } },
        { packageIndex: 1, version, worldbook: 'Creator', conflicts: { 'daoyuan.character_creator': '*' } },
      ],
    });
    const harness = createHarness({ fixture, resolverKernel, readCoreOriginals: async ({ entries }) =>
      new Map(entries.flatMap(({ entryId }) => {
        const original = originals.originals[entryId];
        return original?.status === 'available' ? [[entryId, original.content] as const] : [];
      })) });
    await harness.bootstrap();
    const snapshotId = 'snapshot_bundled_core';
    const snapshot = {
      ...currentTavernSnapshot(), snapshotId, cardName: core.card.source.formalName,
      ...nativeBindings(core.card, originals),
    };
    await harness.send({ kind: 'import-tavern-snapshot', snapshotId, snapshotBytes: encodeWorkshopTavernSnapshotBytes(snapshot) });
    const accept = (responses: readonly WorkshopPreviewWorkerResponse[]) =>
      commitProposalReleaseDocuments(harness, responses, plan => fixtureDocumentsForPlan(fixture, plan));
    const imported = await accept(await harness.send({ kind: 'repair' }));
    expect(imported.state.card?.bundleControls?.bundles.map(bundle => bundle.installed)).toEqual([...bundles.map(() => true), false]);
    expect(imported.state.poolPlan).toBeUndefined();
    expect(imported.plan).toBeNull();
    expect(imported.state.projection.packages.filter(item => item.actual).map(item => item.packageId))
      .toEqual(bundles.map(bundle => bundle.packageId).sort());
    expect(imported.state.projection.diff.summary.hasChanges).toBe(false);
    const creator = bundles.find(bundle => bundle.packageId === 'dlc:daoyuan.character_creator')!;
    const replacement = await accept(await harness.send({
      kind: 'set-package-intent', packageId, intent: { operation: 'add-unlocked' },
    }));
    expect(replacement.state.projection.packages).toContainEqual(expect.objectContaining({
      packageId: creator.packageId, actual: true, proposed: false,
    }));
    expect(replacement.state.projection.packages).toContainEqual(expect.objectContaining({
      packageId: fixturePackageId(1), proposed: true,
    }));
    await harness.send({ kind: 'undo' });
    const statusBar = bundles.find(bundle => bundle.memberEntryIds.includes('daoyuan.regex.mvu_statusbar'))!;
    await accept(await harness.send({
      kind: 'set-package-intent', packageId: statusBar.packageId, intent: { operation: 'remove' },
    }));
    expect(await harness.createTavernApplyPlan(snapshotId)).toMatchObject([{
      type: 'apply-plan', plan: { target: {
        excludedBuiltinDlcs: [statusBar.packageId],
        cardRegexes: [{ entryId: 'daoyuan.regex.mvu_statusbar', enabled: false }],
        primaryWorldbooks: [], packages: [],
      } },
    }]);
    await harness.send({ kind: 'undo' });
    const selected = bundles.reduce((a, b) => a.uids.length >= b.uids.length ? a : b);
    expect(await harness.detailNode(selected.packageId, 'package')).toMatchObject([
      { status: 'success', result: { node: { canPinVersion: false, canChangeMembership: true } } },
    ]);
    const removed = await accept(await harness.send({
      kind: 'set-package-intent', packageId: selected.packageId, intent: { operation: 'remove' },
    }));
    expect(removed.state.poolPlan).toBe('suggested');
    const changes = new Map(removed.state.projection.diff.groups.map(({ groupId, items }) => [groupId, items.length]));
    expect([changes.get('added'), changes.get('removed')]).toEqual([1, 1]);
    expect(removed.state.projection.packages).toContainEqual(expect.objectContaining({
      packageId: selected.packageId, actual: true, proposed: false,
    }));
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    expect(result).toMatchObject({ type: 'apply-plan' });
    if (result?.type !== 'apply-plan') throw new Error('Expected a prepared installation');
    expect(result.plan.source.packages).toEqual([]);
    expect(result.plan.source.installedBuiltinDlcs).toBeUndefined();
    expect(result.plan.target.packages).toEqual([]);
    expect(result.plan.evidence).toEqual([]);
    expect(result.plan.target.installedBuiltinDlcs).toEqual(
      [...bundles.filter(bundle => bundle !== selected).map(bundle => bundle.packageId), pool.packageId].sort(),
    );
    expect([...result.plan.target.primaryWorldbooks].sort((a, b) => a.sourceId.localeCompare(b.sourceId))).toEqual(
      selected.uids.map(uid => ({ sourceId: 'primary_book_' + uid, enabled: false }))
        .sort((a, b) => a.sourceId.localeCompare(b.sourceId)),
    );
    expect(result.plan.target.replacements.map(item => item.target.entryId).sort()).toEqual(
      pool.entries.map(entry => entry.target.entryId).sort(),
    );

    // A membership-only change must survive even when every native member is already off.
    const disabled = new Set(bundles.flatMap(bundle => bundle.uids));
    const reloaded = finalState(await harness.send({
      kind: 'import-tavern-snapshot', snapshotId,
      snapshotBytes: encodeWorkshopTavernSnapshotBytes({
        ...snapshot,
        installation: {
          installationId: '01890d57-02d8-4cc1-98a1-123456789777', revision: 2,
          registry: { trustDomain: 'preview', generation: '1', indexSha256: fixture.descriptor.indexSha256 },
          planHash: '6'.repeat(64), packages: [], replacements: [], installedBuiltinDlcs: [selected.packageId], coreVersion: version,
        },
        worldbookEntries: snapshot.worldbookEntries.map(row => disabled.has(row.entry.uid)
          ? { ...row, entry: { ...row.entry, enabled: false } } : row),
      }),
    }));
    expect(reloaded.card?.bundleControls?.bundles.filter(bundle => bundle.installed)
      .map(bundle => bundle.packageId)).toEqual([selected.packageId]);
    await accept(await harness.send({
      kind: 'set-package-intent', packageId: selected.packageId, intent: { operation: 'remove' },
    }));
    await harness.send({ kind: 'set-package-intent', packageId: pool.packageId, intent: { operation: 'remove' } });
    expect(await harness.createTavernApplyPlan(snapshotId)).toMatchObject([{
      type: 'apply-plan', plan: {
        source: { installedBuiltinDlcs: [selected.packageId] },
        target: {
          installedBuiltinDlcs: [], excludedBuiltinDlcs: [selected.packageId], coreVersion: version,
          primaryWorldbooks: [], packages: [],
        },
        evidence: [],
      },
    }]);
    // Migration reads stable IDs from the old card and uses the target's bindings.
    const previous = await loadVerifiedCardCoreSnapshot('5.6.0');
    const switches = previous.card.entries.flatMap(({ entryId }) =>
      bundles.some(bundle => bundle.memberEntryIds.includes(entryId)) ? [{ entryId, enabled: true }] : []);
    await harness.send({ kind: 'undo' });
    await harness.send({ kind: 'undo' });
    const migrated = await accept(await harness.send({
      kind: 'apply-direct-switch', action: { kind: 'migrate-switches', switches },
    }));
    expect(migrated.state.card?.bundleControls?.bundles.filter(bundle => bundle.packageId !== pool.packageId).flatMap(bundle =>
      bundle.entries.filter(entry => entry.enabled).map(entry => entry.entryId)).sort())
      .toEqual([...selected.memberEntryIds].sort());
    const [migration] = await harness.createTavernApplyPlan(snapshotId);
    if (migration?.type !== 'apply-plan') throw new Error('Expected a migration plan');
    expect(migration.plan.target.installedBuiltinDlcs).toEqual([pool.packageId, selected.packageId].sort());
    expect(migration.plan.target.primaryWorldbooks.map(row => row.sourceId).sort())
      .toEqual(selected.uids.map(uid => 'primary_book_' + uid).sort());
    harness.runtime.dispose();
  });

  // The 5.6.0 card's own Regex DLCs are listed beside the packages these tests follow.
  const isPreinstalled = (id: string) => cardBundles('5.6.0').some(bundle => bundle.packageId === id);

  async function poolGroupFixture() {
    const coreVersion = '5.6.0';
    const manifest = await loadPublishedCardManifest(coreVersion);
    const pool = buildWorkshopCharacterPoolDlcRelease(coreVersion);
    const fixture = await createSignedFixture(1, '', false, manifest, {
      releases: [
        { packageIndex: 0, version, worldbook: 'Independent lore' },
      ],
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const cardBytes = encoder.encode(JSON.stringify(await readRegisteredCardSourceFile(coreVersion)));
    const imported = finalState(await harness.send({ kind: 'import-card', cardBytes }));
    const change = (action: 'disable-all' | 'restore-defaults' = 'disable-all') => harness.send({
      kind: 'apply-direct-switch', action: { kind: 'apply-entry-group', groupId: 'daoyuan.桃花灼灼', action },
    });
    const accept = async () => (await commitProposalReleaseDocuments(
      harness, await change(), plan => fixtureDocumentsForPlan(fixture, plan),
    )).state;
    return { imported, harness, pool, fixture, change, accept };
  }

  it('groups the suggested pool with its switch edit and drops it on restoring defaults', async () => {
    const { imported, harness, pool, change, accept } = await poolGroupFixture();
    expect(imported.poolPlan).toBeUndefined();
    expect(await accept()).toMatchObject({ poolPlan: 'suggested', undoDepth: 1 });
    expect(await harness.detailNode(pool.packageId, 'package')).toMatchObject([
      { status: 'success', result: { node: { notice: null } } },
    ]);
    const restored = finalState(await change('restore-defaults'));
    expect(restored.poolPlan).toBeUndefined();
    expect(restored.projection.diff.summary.hasChanges).toBe(false);
    harness.runtime.dispose();
  });

  it('keeps a user-selected pool after restoring the original roster', async () => {
    const { harness, pool, change, accept } = await poolGroupFixture();
    await accept();
    const unlocked = finalState(await harness.send({
      kind: 'set-package-intent', packageId: pool.packageId, intent: { operation: 'add-unlocked' },
    }));
    expect(unlocked.poolPlan).toBeUndefined();
    const restored = finalState(await change('restore-defaults'));
    expect(restored.projection.packages.filter(item => !isPreinstalled(item.packageId))).toMatchObject([
      { packageId: pool.packageId, proposed: true, hardPinned: false, intent: { operation: 'add-unlocked' } },
    ]);
    harness.runtime.dispose();
  });

  it('repairs without fetching a verified pool again or recording an idle undo step', async () => {
    const { harness, accept } = await poolGroupFixture();
    const accepted = await accept();
    const repaired = finalState(await harness.send({ kind: 'repair' }));
    expect(repaired.poolPlan).toBe('suggested');
    expect(repaired.undoDepth).toBe(accepted.undoDepth);
    harness.runtime.dispose();
  });

  it('reuses both the committed pool and the first pass when adding an unrelated package', async () => {
    const { harness, fixture, pool, accept } = await poolGroupFixture();
    await accept();
    const installing = await harness.send({ kind: 'set-package-intent', packageId, intent: { operation: 'add-unlocked' } });
    const { state, plan } = await commitProposalReleaseDocuments(harness, installing, batch => fixtureDocumentsForPlan(fixture, batch));
    expect(plan?.resources).toHaveLength(1);
    expect(state.projection.packages.map(item => item.packageId).filter(id => !isPreinstalled(id))).toEqual([packageId, pool.packageId]);
    expect(state.poolPlan).toBe('suggested');
    harness.runtime.dispose();
  });

  it('keeps the group edit when the pool is declined or unavailable', async () => {
    const { harness, pool, accept } = await poolGroupFixture();
    await accept();
    const declined = finalState(await harness.send({
      kind: 'set-package-intent', packageId: pool.packageId, intent: { operation: 'remove' },
    }));
    expect(declined).toMatchObject({ poolPlan: 'static', undoDepth: 2 });
    expect(finalState(await harness.send({ kind: 'undo' })).poolPlan).toBe('suggested');
    expect(finalState(await harness.send({ kind: 'undo' })).undoDepth).toBe(0);
    harness.runtime.dispose();
  });

  it('keeps a participating addition when the pool conflicts, but blocks an explicit conflicting install', async () => {
    const manifest = await loadPublishedCardManifest('5.6.0');
    const pool = buildWorkshopCharacterPoolDlcRelease(manifest.coreVersion);
    const fixture = await createSignedFixture(1, '', false, manifest, {
      releases: [
        { packageIndex: 0, version, worldbook: 'Snow', character: true, conflicts: { [pool.packageId]: '*' } },
      ],
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    await harness.send({ kind: 'import-card', cardBytes: encoder.encode(JSON.stringify(await readRegisteredCardSourceFile('5.6.0'))) });
    const install = (id: string) => harness.send({ kind: 'set-package-intent', packageId: id, intent: { operation: 'add-unlocked' } });
    const { state } = await commitProposalReleaseDocuments(harness, await install(packageId), plan => fixtureDocumentsForPlan(fixture, plan));
    expect(state.poolPlan).toBe('static');
    expect(state.projection.graph.nodes).toContainEqual(expect.objectContaining({ ownerId: packageId, attention: 'none' }));
    const explicit = finalState(await install(pool.packageId));
    expect(explicit.projection.graph.verdict.diagnosticCodes).toContain('DEPENDENCY_UNSATISFIABLE');
    harness.runtime.dispose();
  });

  it.each<[string, 'tampered' | 'unread' | 'unsolved']>([
    ['document-verification-failed', 'tampered'],
    ['request-timeout', 'unread'],
    ['resolution-incomplete', 'unsolved'],
  ])('keeps the first plan and names %s when the automatic pool is left out', async (reason, outcome) => {
    const manifest = await loadPublishedCardManifest('5.6.0');
    const pool = buildWorkshopCharacterPoolDlcRelease(manifest.coreVersion);
    // Only the earlier release admits the pool, so the second pass needs its document.
    const fixture = await createSignedFixture(1, '', false, manifest, {
      releases: [
        { packageIndex: 0, version, worldbook: 'Snow', character: true, conflicts: { [pool.packageId]: '*' } },
        { packageIndex: 0, version: '1.0.0', artifactSha256: '4'.repeat(64), worldbook: 'Snow', character: true },
      ],
    });
    let solves = 0;
    const harness = createHarness({ fixture, resolverKernel: { solve: async (input) => {
      solves += 1;
      return outcome === 'unsolved' && solves > 1
        ? await incompleteResolverKernel.solve(input) : await resolverKernel.solve(input);
    } } });
    await harness.bootstrap();
    await harness.send({ kind: 'import-card', cardBytes: encoder.encode(JSON.stringify(await readRegisteredCardSourceFile('5.6.0'))) });
    solves = 0;
    const first = releaseDocumentFetchPlan(await harness.send({
      kind: 'set-package-intent', packageId, intent: { operation: 'add-unlocked' },
    }));
    let responses = await harness.send({
      kind: 'complete-release-documents', requestId: first.requestId, documents: fixtureDocumentsForPlan(fixture, first),
    });
    if (outcome !== 'unsolved') {
      const second = releaseDocumentFetchPlan(responses);
      expect(second.optionalPool).toBe(true);
      responses = await harness.send(outcome === 'unread'
        ? { kind: 'release-document-load-failed', requestId: second.requestId, reason: 'request-timeout' }
        : {
          kind: 'complete-release-documents', requestId: second.requestId,
          documents: second.resources.map(({ byteLength }) => ({ bytes: new Uint8Array(byteLength) })),
        });
    }
    const state = finalState(responses);
    expect(state).toMatchObject({ poolPlan: 'static', poolFallback: { reason } });
    expect(state.projection.overlay.items).toContainEqual(expect.objectContaining({ code: 'CHARACTER_POOL_UPDATE_UNAVAILABLE', severity: 'warning' }));
    expect(state.projection.packages).toContainEqual(expect.objectContaining({ packageId, proposedVersion: version }));
    // Bytes that fail verification are recorded; the page already knows the other two.
    expect(state.poolFallback?.failureId).toBe(reportedFailures.at(-1)?.failureId);
    expect(reportedFailures).toHaveLength(outcome === 'tampered' ? 1 : 0);
    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.poolFallback).toBeUndefined();
    expect(undone.projection.graph.verdict.diagnosticCodes).not.toContain('CHARACTER_POOL_UPDATE_UNAVAILABLE');
    harness.runtime.dispose();
  });

  it('rejects direct installation and pinning of a pure preset without creating an installation proposal', async () => {
    const fixture = await createSignedFixture(1, '', false, null, {presetOnly: true});
    const harness = createHarness({fixture});
    await harness.bootstrap();
    for (const intent of [{operation: 'add-unlocked'} as const, {operation: 'pin', version} as const]) {
      const responses = await harness.send({kind: 'set-package-intent', packageId, intent});
      expect(responses).toContainEqual(expect.objectContaining({
        kind: 'error',
        failure: {
          category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null,
          reason: 'preset-only-package',
        },
      }));
      expect(responses.some(response => response.kind === 'release-document-fetch-plan')).toBe(false);
    }
  });

  it.each([
    [new Uint8Array([0xff]), 'LOCAL_SNAPSHOT_INVALID_UTF8'],
    [encoder.encode('{"private-content":'), 'LOCAL_SNAPSHOT_INVALID_JSON'],
    [encoder.encode('null'), 'LOCAL_SNAPSHOT_CARD_INVALID'],
    [encoder.encode('[' + '0,'.repeat(200_000) + '0]'), 'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED'],
    [encoder.encode(JSON.stringify('x'.repeat(6 * 1024 * 1024 + 1))), 'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED'],
    [encoder.encode(JSON.stringify({ data: { name: 'Card', character_book: { entries: Array(4097).fill(null) } } })), 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED'],
    [encoder.encode('['.repeat(33) + '0' + ']'.repeat(33)), 'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED'],
  ] as const)('retains safe input rejection %#', async (cardBytes, reason) => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    const responses = await harness.send({ kind: 'import-card', cardBytes });
    expect(responses.at(-1)).toMatchObject({
      kind: 'error', failure: { category: 'input', code: 'CARD_INVALID', reason },
    });
    if (reason === 'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED') {
      expect(responses.at(-1)).toMatchObject({ failure: {
        resourceViolation: { resource: 'json-depth', limit: 32, actual: 33, stage: 'json-structure' },
      } });
    }
    const terminal = responses.at(-1);
    if (terminal?.kind !== 'error') throw new Error('Expected input rejection');
    expect(reportedFailures).toContainEqual(expect.objectContaining({
      failureId: terminal.failure.failureId,
      error: expect.objectContaining({ code: reason }),
    }));
    expect(terminal.failure.exception).toMatchObject({ name: 'LocalSnapshotDecodeError' });
    expect(JSON.stringify(withoutExceptions(responses))).not.toMatch(/private-content|cause|stack/u);
  });

  it('keeps an explicit removal of a never-installed package in the install list', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.bootstrap();
    await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    });

    const removed = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));

    // The exclusion belongs to neither side of the diff, so the install list
    // keeps one entry the graph does not have: `packageSelections` is not a
    // shadow of `graphNodes` and keeps its own assertion.
    expect(removed.projection.packages).toEqual([
      expect.objectContaining({
        packageId,
        actual: false,
        proposed: false,
        intent: { operation: 'remove', version: null },
      }),
    ]);
    expect(removed.projection.graph.nodes).toEqual([]);
  });

  it('projects direct intent, preserves first-card intent, and resets only a committed replacement', async () => {
    const fixture = await createSignedFixture();
    const firstMerge = vi.fn();
    const harness = createHarness({ fixture, onFirstCardMerge: firstMerge });
    await harness.bootstrap();
    const stagedIntent = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    });
    expect(finalState(stagedIntent).projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({
          ownerId: packageId,
          versions: { actual: null, proposed: null },
          availability: { actual: null, proposed: 'unresolved' },
          attention: 'warning',
        })],
      },
      diff: { summary: { changedNodes: 1, changedEntries: 0 } },
    });
    const firstImport = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    });
    const firstState = finalState(firstImport);

    // The first card keeps the intents made before it, so it starts no new baseline.
    expect(firstState.baseline).toBe(finalState(stagedIntent).baseline);
    expect(packageIntentSelections(firstState)).toHaveLength(1);
    expect(installedPackageSelections(firstState)).toEqual([expect.objectContaining({
      packageId,
      actualVersion: version,
    })]);
    expect(firstState.projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({ ownerId: packageId })],
      },
    });
    const firstPlan = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    expect(firstPlan).toContainEqual(expect.objectContaining({
      kind: 'release-document-fetch-plan',
      resources: [expect.objectContaining({
        url: expect.stringContaining('/release-document.json'),
      })],
    }));
    expect(firstMerge).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(firstImport)).not.toContain('PRIVATE_');

    const failedReplacement = await harness.send({
      kind: 'import-card',
      cardBytes: encoder.encode('{'),
    });
    const replacementProgress = failedReplacement.find(
      ({ kind }) => kind === 'progress',
    );
    if (replacementProgress?.kind !== 'progress') throw new TypeError('Expected progress');
    // The page shows the last projection it was sent, so a check that starts sends the fields around it alone.
    expect(replacementProgress.state).toEqual({
      analysis: { status: 'checking', verdict: null, reason: 'checking' },
      readOnly: false,
      card: firstState.card,
      baseline: firstState.baseline,
      undoDepth: firstState.undoDepth,
      packageIntentDirection: null,
    });
    expect(failedReplacement.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ code: 'CARD_INVALID' }),
    }));

    const nextImport = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('BETA'),
    });
    const nextState = finalState(nextImport);
    expect(nextState).toEqual(expect.objectContaining({
      undoDepth: 0,
      baseline: firstState.baseline + 1,
    }));
    expect(packageIntentSelections(nextState)).toEqual([]);
    expect(firstMerge).toHaveBeenCalledTimes(1);
  });

  it('removes a pinned package that was never installed when its intent is cleared', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.bootstrap();

    const pinned = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    expect(finalState(pinned).projection.graph.nodes).toEqual(
      expect.arrayContaining([expect.objectContaining({
        ownerId: packageId,
        membership: { actual: false, proposed: true },
      })]),
    );
    expect(finalState(pinned).packageIntentDirection).toBe('install');

    // Repeating the committed intent is idempotent and carries no direction.
    const repeated = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    expect(finalState(repeated).packageIntentDirection).toBeNull();
    expect(finalState(repeated).projection).toBe(finalState(pinned).projection);

    const cleared = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'clear' },
    });
    const clearedState = finalState(cleared);
    expect(clearedState.packageIntentDirection).toBe('uninstall');
    expect(packageIntentSelections(clearedState)).toEqual([]);
    expect(clearedState.projection.packages).toEqual([]);
    expect(clearedState.projection.graph.nodes).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ ownerId: packageId })]),
    );
  });

  it('keeps an installed package and only drops the lock when a pin is cleared', async () => {
    const fixture = await createSignedFixture(1, '', true);
    const harness = createHarness({ fixture });
    await harness.bootstrap();
    await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('ALPHA', true),
    });

    const pinned = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    expect(finalState(pinned).projection.graph.nodes).toEqual(
      expect.arrayContaining([expect.objectContaining({
        ownerId: packageId,
        membership: { actual: true, proposed: true },
        hardPinned: true,
      })]),
    );
    expect(finalState(pinned).packageIntentDirection).toBe('install');

    const cleared = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'clear' },
    });
    const clearedState = finalState(cleared);
    // Unlocking keeps the package installed, so the direction stays 'install'.
    expect(clearedState.packageIntentDirection).toBe('install');
    expect(packageIntentSelections(clearedState)).toEqual([]);
    expect(clearedState.projection.packages).toEqual([
      expect.objectContaining({
        packageId,
        actual: true,
        proposed: true,
        hardPinned: false,
      }),
    ]);
    expect(clearedState.projection.graph.nodes).toEqual(
      expect.arrayContaining([expect.objectContaining({
        ownerId: packageId,
        membership: { actual: true, proposed: true },
        hardPinned: false,
      })]),
    );
  });

  it('rebuilds an installed core edit from the two published originals, ignoring a local change', async () => {
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.core_lore' };
    const fixture = await createSignedFixture(1, '', true, null, {
      priorCore: true, releases: [{
        packageIndex: 0, version, dependencies: { 'daoyuan.core': '>=5.1.0' },
        worldbook: { target, textPatch: createTestTextPatch('5.1.0') },
      }],
    });
    const original = (content: string) => ({
      displayName: 'Core Lore', worldbook: { ...createDymodTestWorldbook(), content, id: 7, comment: 'Core Lore' }, images: [],
    });
    const harness = createHarness({ fixture, resolverKernel, readCoreOriginals: async ({ coreVersion }) =>
      new Map([[target.entryId, original(coreVersion === '5.1.0'
        ? testTextBody : 'New preface\nAscension\n')]]) });
    await harness.bootstrap();
    const snapshotId = 'snapshot_rebased_core';
    await harness.send({
      kind: 'import-tavern-snapshot', snapshotId,
      snapshotBytes: encodeWorkshopTavernSnapshotBytes({
        ...currentTavernSnapshot(), snapshotId, cardName: 'PRIVATE_CARD_ALPHA',
        worldbookEntries: [{ sourceId: 'lore_test', source: 'primary', managed: null, entry: loreEntry('Core Lore', 'Local edit') }],
        installation: {
          installationId: '01890d57-02d8-4cc1-98a1-123456789777', revision: 2,
          registry: { trustDomain: 'preview', generation: '1', indexSha256: fixture.descriptor.indexSha256 },
          planHash: '6'.repeat(64),
          packages: [{ packageId, version, displayName: 'Lore', installationOwnership: 'manual',
            artifactSha256, releaseDocumentSha256: await sha256(fixture.releaseDocumentBytes), entries: [] }],
          replacements: [{ target, kind: 'worldbook', ownerVersion: '5.2.0', declarations: [{ packageId, version, entryId }] }],
        },
      }),
    });
    const fetch = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
    const preview = finalState(await harness.send({
      kind: 'complete-actual-release-documents', requestId: fetch.requestId, documents: fixtureDocumentsForPlan(fixture, fetch),
    }));
    expect(preview.projection.graph.replacements).toMatchObject([{
      status: 'merged', change: 'preserved', rebasedFrom: ['5.1.0'], observation: 'differs', canRestore: true,
    }]);
    await harness.send({ kind: 'restore-replacement-targets', targets: [target] });
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    expect(result).toMatchObject({ type: 'apply-plan', plan: { target: { replacements: [{
      write: 'restore', contentSha256: await workshopReplacementContentSha256({
        target, kind: 'worldbook', content: original('New preface\nAwakening\n'),
      }),
    }] } } });
    harness.runtime.dispose();
  });

  it('hydrates a changed text baseline without adding the historical owner to the installation', async () => {
    const card = await customRegexCardFixture();
    const target = { packageId, entryId };
    const baseVersion = '1.0.0';
    const fixture = await createSignedFixture(2, '', false, card.manifest, {
      releases: [
        { packageIndex: 0, version, worldbook: 'Preface\nAscension\nNew trials.\n' },
        { packageIndex: 0, version: baseVersion, artifactSha256: '4'.repeat(64),
          worldbook: testTextBody },
        { packageIndex: 1, version, dependencies: { [packageId]: '>=1.0.0' },
          worldbook: { target, textPatch: createTestTextPatch(baseVersion) } },
      ],
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const snapshotId = 'snapshot_text_history';
    await harness.send({
      kind: 'import-tavern-snapshot', snapshotId, snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });
    const selected = releaseDocumentFetchPlan(await harness.send({
      kind: 'set-package-intent', packageId: fixturePackageId(1), intent: { operation: 'add-unlocked' },
    }));
    const finish = (batch: ReleaseDocumentFetchPlan) => harness.send({
      kind: 'complete-release-documents', requestId: batch.requestId, documents: fixtureDocumentsForPlan(fixture, batch),
    });
    const history = releaseDocumentFetchPlan(await finish(selected));
    expect(history.resources.map(item => item.url)).toEqual([fixture.releaseDocumentResources[1]!.url]);
    const preview = finalState(await finish(history));
    expect(preview.projection.graph.replacements).toMatchObject([{ status: 'merged', ownerVersion: version, rebasedFrom: [baseVersion] }]);
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    if (result?.type !== 'apply-plan') throw new TypeError('Expected a plan');
    expect(result.plan.target.packages.map(pkg => pkg.release.version)).toEqual([version, version]);
    expect(result.plan.target.replacements[0]?.contentSha256).toBe(await workshopReplacementContentSha256({
      target, kind: 'worldbook', content: {
        displayName: 'Snow', images: [], worldbook: { ...createDymodTestWorldbook(), content: 'Preface\nAwakening\nNew trials.\n' },
      },
    }));
    expect(result.historicalDocuments).toEqual([{ packageId, version: baseVersion, bytes: fixture.releaseDocumentResources[1]!.bytes }]);
    expect(finalState(await harness.send({ kind: 'repair' })).projection.graph.replacements)
      .toMatchObject([{ status: 'merged', rebasedFrom: [baseVersion] }]);
    harness.runtime.dispose();
  });

  it('atomically commits a real WASM selection after document hydration', async () => {
    const fixture = await createSignedFixture(1, '', true);
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('ALPHA', true),
    });
    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      (response) => response.kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected actual hydration plan');
    }
    const actualCompletion = await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    const hydratedActual = finalState(actualCompletion);
    expect(hydratedActual.analysis.status).toBe('verdict');

    const resolving = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    // The pinned release was verified while hydrating the actual lane, so
    // the pin commits atomically in its own responses without a fetch plan.
    const { plan, state: committed } = await commitProposalReleaseDocuments(
      harness,
      resolving,
    );
    expect(plan).toBeNull();
    expect(committed).toMatchObject({
      analysis: {
        status: 'verdict',
        verdict: 'valid-with-warnings',
        reason: null,
      },
      undoDepth: 1,
      projection: {
        kind: 'resolved',
        packages: [expect.objectContaining({
          packageId,
          intent: { operation: 'pin', version },
          hardPinned: true,
        })],
        graph: {
          nodes: expect.arrayContaining([expect.objectContaining({
            ownerId: packageId,
            versions: { actual: version, proposed: version },
          })]),
        },
      },
    });

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(packageIntentSelections(undone)).toEqual([]);
    expect(undone.projection.graph.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ownerId: packageId,
        versions: { actual: version, proposed: version },
      }),
    ]));
  });

  it('fetches only release documents the session has not verified yet', async () => {
    const { fixture, harness } = await prepareInstalledPackageUpdate('snapshot_reuse');
    const releaseUrl = (packageIndex: number) => (
      `${contentBaseUrl}packages/${fixturePackageRecordId(packageIndex)}`
      + '/releases/1.0.0/release-document.json'
    );

    // The installed release was verified by the actual lane.
    const addLeaf = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(2),
      intent: { operation: 'add-unlocked' },
    });
    const leafPlan = releaseDocumentFetchPlan(addLeaf);
    expect(leafPlan.resources.map(({ url }) => url)).toEqual([releaseUrl(2)]);
    await harness.send({
      kind: 'complete-release-documents',
      requestId: leafPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, leafPlan),
    });

    const addParent = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(1),
      intent: { operation: 'add-unlocked' },
    });
    const parentPlan = releaseDocumentFetchPlan(addParent);
    expect(parentPlan.resources.map(({ url }) => url)).toEqual([releaseUrl(1)]);
    const added = finalState(await harness.send({
      kind: 'complete-release-documents',
      requestId: parentPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, parentPlan),
    }));
    expect(added.undoDepth).toBe(2);

    // Nothing new to verify: the removal commits without a fetch round trip.
    const removal = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(1),
      intent: { operation: 'clear' },
    });
    expect(removal.some(({ kind }) => kind === 'release-document-fetch-plan')).toBe(false);
    const removed = finalState(removal);
    expect(removed.undoDepth).toBe(3);
    expect(packageIntentSelections(removed).map(({ packageId: id }) => id))
      .toEqual([fixturePackageId(2)]);
  });

  it.each([false, true])('reuses verified documents after snapshot refresh, with new releases: %s', async (withNewRelease) => {
    const { card, fixture, harness } = await prepareInstalledPackageUpdate('snapshot_before_apply');
    const added = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(2),
      intent: { operation: 'add-unlocked' },
    });
    await commitProposalReleaseDocuments(harness, added, (plan) => fixtureDocumentsForPlan(fixture, plan));

    const packageIndexes = withNewRelease ? [0, 1, 2] : [0, 2];
    const snapshotId = 'snapshot_after_apply';
    const imported = finalState(await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, card.manifest.source.formalName, true, packageIndexes,
      ),
    }));
    expect(imported.undoDepth).toBe(0);
    expect(packageIntentSelections(imported)).toEqual([]);

    const plan = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
    expect(plan.resources.map(({ url }) => url)).toEqual(withNewRelease
      ? [`${contentBaseUrl}packages/${fixturePackageRecordId(1)}/releases/1.0.0/release-document.json`]
      : []);
    const refreshed = finalState(await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: plan.requestId,
      documents: fixtureDocumentsForPlan(fixture, plan),
    }));
    expect(installedPackageSelections(refreshed).map(({ packageId: id }) => id).sort())
      .toEqual(packageIndexes.map(fixturePackageId).sort());
    expect(refreshed.undoDepth).toBe(0);
    expect(packageIntentSelections(refreshed)).toEqual([]);
  });

  it('solves a batch of package intents once and leaves out rejected ones', async () => {
    const { fixture, harness, initialState } = await prepareInstalledPackageUpdate('snapshot_batch');

    const resolving = await harness.send({
      kind: 'set-package-intents',
      intents: [
        { packageId: fixturePackageId(1), intent: { operation: 'add-unlocked' } },
        { packageId: `${packageId}_unknown`, intent: { operation: 'add-unlocked' } },
        { packageId: fixturePackageId(4), intent: { operation: 'add-unlocked' } },
        { packageId: fixturePackageId(2), intent: { operation: 'add-unlocked' } },
      ],
    });
    const plan = releaseDocumentFetchPlan(resolving);
    expect(new Set(plan.resources.map(({ url }) => url))).toEqual(new Set([1, 2].map((packageIndex) => (
      `${contentBaseUrl}packages/${fixturePackageRecordId(packageIndex)}`
        + '/releases/1.0.0/release-document.json'
    ))));
    const committed = finalState(await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: fixtureDocumentsForPlan(fixture, plan),
    }));
    expect(committed.undoDepth).toBe(initialState.undoDepth + 1);
    expect(committed.packageIntentDirection).toBeNull();
    expect(committed.skippedIntents).toEqual([
      { packageId: `${packageId}_unknown`, reason: 'package-unknown' },
      { packageId: fixturePackageId(4), reason: 'core-incompatible' },
    ]);
    expect(packageIntentSelections(committed).map(({ packageId: id }) => id))
      .toEqual([fixturePackageId(1), fixturePackageId(2)]);
    expect(committed.projection.packages).toContainEqual(expect.objectContaining({
      packageId, actual: true, proposed: true, proposedVersion: '1.0.0',
    }));

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.undoDepth).toBe(initialState.undoDepth);
    expect(packageIntentSelections(undone)).toEqual([]);
  });

  it('allows cancelling a pinned dependency after cancelling its parent', async () => {
    const { select } = await prepareInstalledPackageUpdate('snapshot_pinned_dependency');
    const root = fixturePackageId(1);
    const dependency = fixturePackageId(2);
    const added = await select(root, { operation: 'add-unlocked' });
    expect(added.projection.graph.nodes.find(({ ownerId }) => ownerId === dependency))
      .toMatchObject({ canChangeMembership: false });

    await select(dependency, { operation: 'pin', version: '1.0.0' });
    const pinned = await select(root, { operation: 'clear' });
    expect(pinned.projection.graph.nodes.find(({ ownerId }) => ownerId === dependency))
      .toMatchObject({ hardPinned: true, canChangeMembership: true });

    const cancelled = await select(dependency, { operation: 'clear' });
    expect(cancelled.projection.packages.some(({ packageId }) => packageId === dependency)).toBe(false);
  });

  it('keeps a dependency selected when its parent is cancelled and its version is unlocked', async () => {
    const { select, harness } = await prepareInstalledPackageUpdate('snapshot_unlock_dependency');
    const parent = fixturePackageId(1);
    const dependency = fixturePackageId(2);
    await select(parent, { operation: 'add-unlocked' });
    await select(dependency, { operation: 'pin', version: '1.0.0' });
    await select(parent, { operation: 'clear' });
    const unlocked = await select(dependency, { operation: 'add-unlocked' });
    expect(unlocked.projection.graph.nodes.find(node => node.ownerId === dependency)).toMatchObject({
      provenance: 'user', canChangeMembership: true, hardPinned: false,
    });
    harness.runtime.dispose();
  });

  it('distinguishes excluding a dependency from cancelling its manual installation', async () => {
    const { select, harness } = await prepareInstalledPackageUpdate('snapshot_manual_dependency');
    const dependency = fixturePackageId(2);
    const root = fixturePackageId(1);
    await select(dependency, { operation: 'add-unlocked' });
    await select(root, { operation: 'add-unlocked' });
    const excluded = await select(dependency, { operation: 'remove' });
    expect(excluded.projection.capabilities.tavernApply).toBeNull();
    expect(excluded.projection.graph.verdict).toMatchObject({ verdict: 'invalid' });
    await harness.send({ kind: 'undo' });
    const cancelled = await select(dependency, { operation: 'clear' });
    expect(cancelled.projection.packages).toContainEqual(expect.objectContaining({
      packageId: dependency, proposed: true, intent: null,
    }));
    expect(cancelled.projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
  });

  it('updates an installed package and its full transitive closure only after real WASM hydration', async () => {
    const snapshotId = 'snapshot_package_update';
    const { fixture, harness, initialState } = await prepareInstalledPackageUpdate(
      snapshotId,
    );
    expect(installedPackageSelections(initialState)).toEqual([
      expect.objectContaining({ packageId, actualVersion: '1.0.0' }),
    ]);
    expect(initialState.projection.graph.nodes.find(({ ownerId }) => ownerId === packageId))
      .toMatchObject({ availableUpdateVersion: '1.0.1' });

    const resolving = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version: '1.0.1' },
    });
    const plan = releaseDocumentFetchPlan(resolving);
    expect(new Set(plan.resources.map(({ url }) => url))).toEqual(new Set([
      `${contentBaseUrl}packages/${fixturePackageRecordId(0)}`
        + '/releases/1.0.1/release-document.json',
      `${contentBaseUrl}packages/${fixturePackageRecordId(1)}`
        + '/releases/1.0.0/release-document.json',
      `${contentBaseUrl}packages/${fixturePackageRecordId(2)}`
        + '/releases/1.0.0/release-document.json',
    ]));
    expect(resolving.some(({ kind }) => kind === 'state')).toBe(false);

    const completion = await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents: fixtureDocumentsForPlan(fixture, plan),
    });
    const committed = finalState(completion);
    expect(committed.projection.graph.nodes.find(({ ownerId }) => ownerId === packageId))
      .toMatchObject({ availableUpdateVersion: null });
    expect(committed.projection).toMatchObject({
      kind: 'resolved',
      capabilities: { tavernApply: { mode: 'source-target' } },
      packages: [{
        packageId,
        actual: true,
        proposed: true,
        actualVersion: '1.0.0',
        proposedVersion: '1.0.1',
        hardPinned: true,
        intent: { operation: 'pin', version: '1.0.1' },
      }, ...[1, 2].map((packageIndex) => ({
        packageId: fixturePackageId(packageIndex),
        actual: false,
        proposed: true,
        actualVersion: null,
        proposedVersion: '1.0.0',
        hardPinned: false,
        intent: null,
      }))],
    });

    const applyResponses = await harness.createTavernApplyPlan(snapshotId);
    const applyPlan = applyResponses.find(({ type }) => type === 'apply-plan');
    if (!applyPlan || applyPlan.type !== 'apply-plan') {
      throw new TypeError('Expected complete package update apply plan');
    }
    expect(applyPlan.plan.source.packages).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ packageId, version: '1.0.0' }),
      }),
    ]);
    expect(new Set(applyPlan.plan.target.packages.map(({ release }) => ({
      packageId: release.packageId,
      version: release.version,
    })))).toEqual(new Set([
      { packageId, version: '1.0.1' },
      { packageId: fixturePackageId(1), version: '1.0.0' },
      { packageId: fixturePackageId(2), version: '1.0.0' },
    ]));
    expect(applyPlan.releaseDocuments).toHaveLength(3);

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.undoDepth).toBe(0);
    expect(undone.projection).toEqual(initialState.projection);
  });

  it('retains an unsatisfiable update intent without a partial solver closure or an apply plan', async () => {
    const snapshotId = 'snapshot_package_update_unsatisfiable';
    const { harness, initialState } = await prepareInstalledPackageUpdate(
      snapshotId,
      true,
    );
    const responses = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version: '1.0.1' },
    });
    expect(responses.some(({ kind }) => kind === 'release-document-fetch-plan'))
      .toBe(false);
    const unsatisfiable = finalState(responses);
    expect(unsatisfiable.projection).toMatchObject({
      kind: 'resolved',
      capabilities: { tavernApply: null },
      graph: {
        verdict: {
          status: 'verdict',
          verdict: 'invalid',
          diagnosticCodes: expect.arrayContaining(['DEPENDENCY_UNSATISFIABLE']),
        },
      },
      packages: [{
        packageId,
        actual: true,
        proposed: true,
        actualVersion: '1.0.0',
        proposedVersion: '1.0.1',
        hardPinned: true,
        intent: { operation: 'pin', version: '1.0.1' },
      }, {
        packageId: fixturePackageId(3),
        actual: true,
        proposed: true,
        actualVersion: '1.0.0',
        proposedVersion: '1.0.0',
        hardPinned: false,
        intent: null,
      }],
    });
    expect(await harness.createTavernApplyPlan(snapshotId)).toEqual([
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    ]);

    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.projection).toEqual(initialState.projection);
  });

  it.each([
    ['missing', { code: 'PACKAGE_SELECTION_INVALID', reason: 'document-reply-mismatched' }],
    ['tampered', {
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID', reason: 'document-verification-failed',
      failureId: expect.any(String), exception: { causes: [{ message: expect.stringContaining('sha256-mismatch') }] },
    }],
  ] as const)('restores an update checkpoint when a transitive ReleaseDocument is %s', async (
    failure,
    expected,
  ) => {
    const snapshotId = `snapshot_package_update_${failure}`;
    const { fixture, harness, initialState } = await prepareInstalledPackageUpdate(
      snapshotId,
    );
    const plan = releaseDocumentFetchPlan(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version: '1.0.1' },
    }));
    const documents = fixtureDocumentsForPlan(fixture, plan);
    const transitiveDocumentIndex = plan.resources.findIndex(({ url }) => (
      url === `${contentBaseUrl}packages/${fixturePackageRecordId(2)}`
        + '/releases/1.0.0/release-document.json'
    ));
    if (transitiveDocumentIndex < 0) {
      throw new TypeError('Expected transitive dependency ReleaseDocument');
    }
    if (failure === 'missing') {
      documents.splice(transitiveDocumentIndex, 1);
    } else {
      const transitiveDocument = documents[transitiveDocumentIndex]!;
      const tamperedBytes = Uint8Array.from(transitiveDocument.bytes);
      tamperedBytes[tamperedBytes.length - 1] = 0;
      documents[transitiveDocumentIndex] = { bytes: tamperedBytes };
    }
    const rejected = await harness.send({
      kind: 'complete-release-documents',
      requestId: plan.requestId,
      documents,
    });
    expect(rejected.at(-1)).toMatchObject({
      kind: 'error',
      failure: { ...expected, diagnostic: { stage: 'release-document-load' } },
    });
    expect(rejected.some(({ kind }) => kind === 'state')).toBe(false);

    // The next progress observes the restored checkpoint before the action runs, and an action that
    // changes nothing projects it, so neither can conceal a partial commit.
    const afterFailure = await harness.send({ kind: 'reset-changes' });
    expect(afterFailure[0]).toMatchObject({ kind: 'progress', state: { undoDepth: 0 } });
    expect(finalState(afterFailure)).toMatchObject({ undoDepth: 0, projection: initialState.projection });
    expect(await harness.createTavernApplyPlan(snapshotId)).toEqual([
      expect.objectContaining({
        type: 'apply-plan',
        plan: expect.objectContaining({
          target: expect.objectContaining({
            packages: [expect.objectContaining({
              release: expect.objectContaining({ packageId, version: '1.0.0' }),
            })],
          }),
        }),
        releaseDocuments: [],
      }),
    ]);

    const retryPlan = releaseDocumentFetchPlan(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version: '1.0.1' },
    }));
    const retried = finalState(await harness.send({
      kind: 'complete-release-documents',
      requestId: retryPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, retryPlan),
    }));
    expect(retried.projection.packages.map(({ packageId }) => packageId)).toEqual([
      packageId,
      fixturePackageId(1),
      fixturePackageId(2),
    ]);
    expect(installedPackageSelections(retried)).toEqual([
      expect.objectContaining({ packageId, actualVersion: '1.0.0' }),
    ]);
  });

  it('does not record an undo frame for a repair that re-solves to the same closure', async () => {
    const fixture = await createSignedFixture(1, '', true);
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('ALPHA', true),
    });
    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      (response) => response.kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected actual hydration plan');
    }
    const actualCompletion = await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    const prePinState = finalState(actualCompletion);

    const resolving = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'pin', version },
    });
    const { plan, state: committed } = await commitProposalReleaseDocuments(
      harness,
      resolving,
    );
    expect(plan).toBeNull();
    expect(committed.undoDepth).toBe(1);

    const { plan: repairPlan, state: repaired } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'repair' }),
    );
    expect(repairPlan).toBeNull();
    expect(repaired.undoDepth).toBe(1);
    expect(repaired.projection).toEqual(committed.projection);
    expect(repaired.analysis).toEqual(committed.analysis);

    // Undoing restores the full pre-pin state: a suppressed commit left no
    // frame between the pin and this undo.
    const undone = finalState(await harness.send({ kind: 'undo' }));
    expect(undone.undoDepth).toBe(0);
    expect(packageIntentSelections(undone)).toEqual([]);
    expect(undone.projection).toEqual(prePinState.projection);
  });

  it('does not record an undo frame for a repair that re-fails identically', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.bootstrap();
    const first = finalState(await harness.send({ kind: 'repair' }));
    expect(first.undoDepth).toBe(1);

    const second = finalState(await harness.send({ kind: 'repair' }));
    expect(second.undoDepth).toBe(1);
    expect(second.projection).toEqual(first.projection);
  });

  it('cancels a stale solve and coalesces a rapid clear to the committed intent', async () => {
    const fixture = await createSignedFixture();
    let rejectSolve: ((reason: Error) => void) | null = null;
    let markSolveEntered!: () => void;
    const solveEntered = new Promise<void>((resolve) => {
      markSolveEntered = resolve;
    });
    let terminatedSolves = 0;
    const cancelCurrent = vi.fn(() => {
      if (rejectSolve) terminatedSolves += 1;
      rejectSolve?.(new Error('superseded solve'));
      rejectSolve = null;
    });
    const slowKernel: LocalPreviewSolverKernelV1 = Object.freeze({
      solve: vi.fn(() => new Promise<unknown>((_resolve, reject) => {
        rejectSolve = reject;
        markSolveEntered();
      })),
      cancelCurrent,
    });
    const harness = createHarness({ fixture, resolverKernel: slowKernel });
    await harness.bootstrap();
    cancelCurrent.mockClear();

    const stalePin = harness.request({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    }, 'stale_pin');
    await solveEntered;
    harness.responses.length = 0;
    const latestClear = harness.request({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'clear' },
    }, 'latest_clear');

    await latestClear;
    await stalePin;

    expect(cancelCurrent).toHaveBeenCalledTimes(2);
    expect(terminatedSolves).toBe(1);
    expect(slowKernel.solve).toHaveBeenCalledOnce();
    const latestState = finalState(harness.responses);
    expect(packageIntentSelections(latestState)).toEqual([]);
    expect(harness.responses).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'error' }),
    ]));
  });

  it('reports resolver infrastructure failures separately from domain diagnostics', async () => {
    const fixture = await createSignedFixture(1, '', true);
    const resolverError = new LocalPreviewSolverFailureError(
      'wasm-initialization',
    );
    const harness = createHarness({
      fixture,
      resolverKernel: {
        solve: async () => {
          throw resolverError;
        },
      },
    });
    await harness.bootstrap();
    await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('ALPHA', true),
    });

    const responses = await harness.send({ kind: 'repair' });

    expect(responses.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({
        category: 'resolver',
        code: 'RESOLVER_FAILED',
        stage: 'wasm-initialization',
      }),
    }));
    expect(reportedFailures).toEqual([expect.objectContaining({
      error: resolverError,
      context: { subsystem: 'session', operation: 'preview_worker_action' },
    })]);
  });

  it('keeps direct removal package-level until ReleaseDocument verification', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.bootstrap();
    const imported = finalState(await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    }));
    expect(imported.projection).toMatchObject({
      kind: 'actual-only',
      graph: {
        verdict: { status: 'no-verdict' },
        nodes: [expect.objectContaining({ ownerId: packageId })],
      },
      diff: { summary: { hasChanges: false, changedEntries: 0 } },
    });

    const removed = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));
    const removedItem = removed.projection.diff.groups
      .flatMap(({ items }) => items)
      .find(({ ownerId }) => ownerId === packageId);

    expect(removed.projection.kind).toBe('intent-overlay');
    expect(removed.projection.graph.verdict.status).toBe('no-verdict');
    expect(removedItem).toMatchObject({
      groupId: 'removed',
      entryGroups: [],
    });
    expect(removed.projection.diff.summary.changedEntries).toBe(0);
  });

  it.each([
    { physical: [0, 1], ledgerBound: true },
    { physical: [0], ledgerBound: true },
    { physical: [], ledgerBound: true },
    { physical: [0, 1], ledgerBound: false },
  ])('reads a historical character-injection dependency as one on the official DLC: $physical, ledger=$ledgerBound', async ({ physical, ledgerBound }) => {
    const card = await customRegexCardFixture();
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const dlcId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
    const fixture = await createSignedFixture(2, '', false, card.manifest, {
      releases: [0, 1].map((packageIndex) => ({
        packageIndex, version,
        dependencies: { 'daoyuan.core': '^5.2.0', [workshopId]: '^5.2.0' },
      })),
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const snapshotId = 'snapshot_reimport_original_injection';
    await harness.send({
      kind: 'import-tavern-snapshot', snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(card, fixture, snapshotId, undefined, true, physical, {
        ledgerBound, ledgerPackageIndexes: [0, 1],
      }),
    });
    const actualPlan = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
    const before = finalState(await harness.send({
      kind: 'complete-actual-release-documents', requestId: actualPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, actualPlan),
    }));
    // Import preserves the missing dependency until repair is requested.
    expect(before.projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
    expect(JSON.stringify(before.projection.graph)).toContain(dlcId);
    expect(JSON.stringify(before.projection.graph)).not.toContain(`component:${workshopId}`);

    const repaired = finalState(await harness.send({ kind: 'repair' }));
    expect(repaired.projection.packages).toContainEqual(expect.objectContaining({ packageId: dlcId, proposed: true }));
    expect(repaired.projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'valid-with-warnings' });
    const [result] = await harness.createTavernApplyPlan(snapshotId);
    expect(result).toMatchObject({ type: 'apply-plan', plan: { target: { installedBuiltinDlcs: [dlcId] } } });
    harness.runtime.dispose();
  });

  it('keeps an incompatible Mod blocking until it is removed, with no built-in writes', async () => {
    const baseCard = await customRegexCardFixture();
    const card = {
      ...baseCard,
      manifest: {
        ...baseCard.manifest,
        coreVersion: '5.5.5',
        source: { ...baseCard.manifest.source, catalogVersion: 'v55' as const },
      },
    };
    const fixture = await createSignedFixture(2, '', false, card.manifest, {
      releases: [{
        packageIndex: 0, version,
        dependencies: { 'daoyuan.core': '^5.5.0' },
      }, {
        packageIndex: 1, version,
        dependencies: { 'daoyuan.core': '=5.5.4' },
      }],
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const snapshotId = 'snapshot_replaced_card_with_incompatible_mod';
    // Reopen the same capture: the second read reuses the verified documents.
    for (const read of [0, 1]) {
      const snapshotBytes = await installedPackageTavernSnapshotBytes(card, fixture, snapshotId, undefined, true, [0, 1]);
      await harness.send({ kind: 'import-tavern-snapshot', snapshotId, snapshotBytes });
      const fetchPlan = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
      expect(fetchPlan.resources).toHaveLength(read === 0 ? 2 : 0);
      finalState(await harness.send({
        kind: 'complete-actual-release-documents', requestId: fetchPlan.requestId,
        documents: fixtureDocumentsForPlan(fixture, fetchPlan),
      }));
      const repaired = finalState(await harness.send({ kind: 'repair' }));
      expect(repaired.projection.graph.verdict).toMatchObject({ status: 'verdict', verdict: 'invalid' });
      expect(repaired.projection.capabilities.tavernApply).toBeNull();
    }

    const { state: applicable } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'set-package-intent', packageId: fixturePackageId(1), intent: { operation: 'remove' } }),
      (plan) => fixtureDocumentsForPlan(fixture, plan),
    );
    expect(applicable.projection.capabilities.tavernApply).not.toBeNull();
    const plans = await harness.createTavernApplyPlan(snapshotId);
    const plan = plans[0]!;
    if (plan.type !== 'apply-plan') throw new Error('Expected apply plan');
    // Observed built-in Regex are kept exactly: no switch or body changes.
    expect(plan.plan.target.cardRegexes).toEqual([]);
    expect(plan.plan.target.replacements).toEqual([]);
    expect(plan.plan.target.packages.map(({ release }) => release.packageId)).toEqual([packageId]);
    harness.runtime.dispose();
  });

  it.each(['snapshot-decode', 'snapshot-import', 'card-import'] as const)('reports the failing %s boundary without leaking its cause', async (stage) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const privateError = new Error('private import content');
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest);
    const harness = createHarness({ fixture, resolverKernel, onFirstCardMerge: () => { throw privateError; } });
    try {
      await harness.bootstrap();
      const snapshotId = 'snapshot_stage_diagnostic';
      const responses = await harness.send(stage === 'card-import' ? {
        kind: 'import-card', cardBytes: createCardBytes(),
      } : {
        kind: 'import-tavern-snapshot', snapshotId,
        snapshotBytes: stage === 'snapshot-decode' ? encoder.encode('{') : customRegexSnapshotBytes(card, snapshotId),
      });
      expect(responses.at(-1)).toMatchObject({ kind: 'error', failure: {
        category: 'internal', code: 'INTERNAL',
        ...(stage === 'card-import' ? {} : {
          diagnostic: { stage, code: stage === 'snapshot-decode' ? 'TAVERN_SNAPSHOT_DECODE_FAILED' : 'TAVERN_SNAPSHOT_IMPORT_FAILED' },
        }),
      } });
      if (stage === 'card-import') {
        const failure = responses.at(-1);
        expect(failure?.kind === 'error' && failure.failure.diagnostic).toBeUndefined();
      }
      const terminal = responses.at(-1);
      // Only the exception channel carries the thrown text, for local diagnostics.
      expect(terminal?.kind === 'error' && terminal.failure.exception).toMatchObject({
        message: stage === 'snapshot-decode'
          ? 'Workshop Tavern snapshot bytes are invalid'
          : privateError.message,
      });
      expect(JSON.stringify(withoutExceptions(responses))).not.toContain(privateError.message);
    } finally {
      harness.runtime.dispose();
      consoleError.mockRestore();
    }
  });

  it('bootstraps the Registry and imports Tavern snapshots without native SubtleCrypto', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest);
    // The signed fixtures use the independent native signer, so they exist before the stub.
    const snapshots = await Promise.all(([
      ['snapshot_http_matched', card.manifest.source.formalName, true],
      ['snapshot_http_unmatched', 'PRIVATE_UNSUPPORTED_CARD', false],
    ] as const).map(async ([snapshotId, name, packageEnabled]) => ({
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(card, fixture, snapshotId, name, packageEnabled),
    })));
    const importAll = async () => {
      const harness = createHarness({ fixture, resolverKernel });
      await harness.bootstrap();
      const states: unknown[] = [];
      for (const { snapshotId, snapshotBytes } of snapshots) {
        const responses = await harness.send({
          kind: 'import-tavern-snapshot',
          snapshotId,
          snapshotBytes: snapshotBytes.slice(),
        });
        expect(responses).not.toContainEqual(expect.objectContaining({ kind: 'error' }));
        states.push(JSON.parse(JSON.stringify(responses)));
      }
      return states;
    };
    const native = await importAll();
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      await expect(importAll()).resolves.toEqual(native);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a native crypto fault during snapshot import identifiable to the page', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest);
    const snapshotId = 'snapshot_native_digest_fault';
    const snapshotBytes = await installedPackageTavernSnapshotBytes(card, fixture, snapshotId);
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest')
      .mockRejectedValue(new DOMException('private device error', 'OperationError'));
    try {
      const responses = await harness.send({ kind: 'import-tavern-snapshot', snapshotId, snapshotBytes });
      expect(responses).toContainEqual(expect.objectContaining({
        kind: 'error',
        failure: expect.objectContaining({
          category: 'internal',
          diagnostic: expect.objectContaining({
            stage: 'snapshot-import', code: 'TAVERN_SNAPSHOT_IMPORT_FAILED',
          }),
          crypto: { reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'SHA-256', operation: 'digest' },
        }),
      }));
    } finally {
      digest.mockRestore();
    }
  });

  it('creates a ledger-bound removal plan for an unsupported Tavern card', async () => {
    const { card, fixture, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_unsupported_package_removal';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
        'PRIVATE_UNSUPPORTED_CARD',
      ),
    });

    const removed = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));
    expect(removed).toMatchObject({
      card: { status: 'unsupported-card' },
      projection: {
        kind: 'intent-overlay',
        capabilities: {
          tavernApply: {
            mode: 'package-removal',
            removePackageIds: [packageId],
          },
        },
      },
    });

    const responses = await harness.createTavernApplyPlan(snapshotId);
    expect(responses).toContainEqual(expect.objectContaining({
      type: 'apply-plan',
      plan: {
        kind: 'source-target',
        snapshotId,
        registry: expect.any(Object),
        evidence: [],
        source: expect.objectContaining({
          packages: [expect.objectContaining({
            release: expect.objectContaining({ packageId }),
          })],
        }),
        target: expect.objectContaining({ packages: [] }),
      },
      releaseDocuments: [],
    }));
  });

  it('derives the replacement view again when a repeated removal supersedes the first', async () => {
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.core_lore' };
    const removal = { kind: 'set-package-intent', packageId, intent: { operation: 'remove' } } as const;
    async function capabilityAfter(remove: (harness: ReturnType<typeof createHarness>) => Promise<WorkshopPreviewWorkerResponse[]>) {
      const { card, fixture, harness } = await bootRegexWorker();
      const snapshotId = 'snapshot_repeated_removal';
      const captured = decodeWorkshopTavernSnapshotBytes(
        await installedPackageTavernSnapshotBytes(card, fixture, snapshotId, 'PRIVATE_UNSUPPORTED_CARD'),
      );
      await harness.send({
        kind: 'import-tavern-snapshot', snapshotId, snapshotBytes: encodeWorkshopTavernSnapshotBytes({
          ...captured, installation: {
            ...captured.installation!,
            replacements: [{ target, kind: 'worldbook', ownerVersion: '5.2.0', declarations: [{ packageId, version, entryId }] }],
          },
        }),
      });
      const { projection } = finalState(await remove(harness));
      return { apply: projection.capabilities.tavernApply, verdict: projection.graph.verdict };
    }

    const single = await capabilityAfter((harness) => harness.send(removal));
    const repeated = await capabilityAfter(async (harness) => {
      const superseded = harness.send(removal);
      const answer = await harness.send(removal);
      await superseded;
      return answer;
    });

    // The restore of what the package patched cannot be planned here, so no removal may be offered.
    expect(single.apply).toBeNull();
    expect(repeated).toEqual(single);
  });

  it('withholds unsupported-card removal when a physical source is outside the ledger', async () => {
    const { card, fixture, harness } = await bootRegexWorker(2);
    const snapshotId = 'snapshot_unsupported_unrecorded_source';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, 'PRIVATE_UNSUPPORTED_CARD', true, [0, 1], { ledgerPackageIndexes: [0] },
      ),
    });
    const plan = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: plan.requestId,
      documents: fixtureDocumentsForPlan(fixture, plan),
    });
    const { projection } = finalState(await harness.send({
      kind: 'set-package-intent', packageId, intent: { operation: 'remove' },
    }));
    expect(projection.capabilities.tavernApply).toBeNull();
    expect(projection.overlay.items).toContainEqual(expect.objectContaining({
      code: 'TAVERN_APPLY_PLAN_INVALID',
      details: expect.arrayContaining([expect.objectContaining({ reason: 'removal-target-not-ledger-bound' })]),
    }));
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    );
  });

  it('prepares signed recovery for a retained package when removing another on an unsupported card', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(2, '', false, card.manifest, {
      missingEntryKind: 'regex',
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const snapshotId = 'snapshot_unsupported_retained_recovery';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, 'PRIVATE_UNSUPPORTED_CARD', false, [0, 1],
      ),
    });
    const actualPlan = releaseDocumentFetchPlan(await harness.send({
      kind: 'prepare-actual-release-documents',
    }));
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, actualPlan),
    });
    await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(1),
      intent: { operation: 'remove' },
    });

    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({
        type: 'apply-plan',
        plan: expect.objectContaining({
          target: expect.objectContaining({
            packages: [expect.objectContaining({
              release: expect.objectContaining({ packageId, version }),
              installationOwnership: 'manual',
              entries: [
                { entryId, kind: 'regex', enabled: false, body: { mode: 'preserve-current' } },
                { entryId: missingEntryId, kind: 'regex', enabled: true, body: { mode: 'restore-signed' } },
              ],
            })],
          }),
          evidence: [expect.objectContaining({ packageId, version })],
        }),
        releaseDocuments: [expect.objectContaining({
          release: expect.objectContaining({ packageId, version }),
        })],
      }),
    );
  });

  it('rejects unsupported removal while a retained package is changing', async () => {
    const { card, fixture, harness } = await bootRegexWorker(2);
    const snapshotId = 'snapshot_unsupported_mixed_package_change';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
        'PRIVATE_UNSUPPORTED_CARD',
        false,
        [0, 1],
      ),
    });
    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected actual hydration plan');
    }
    expect(actualPlan.resources).toHaveLength(2);
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: fixture.releaseDocumentBytesByPackage.map((bytes) => ({
        bytes,
      })),
    });

    const removedPackageId = fixturePackageId(1);
    const removal = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId: removedPackageId,
      intent: { operation: 'remove' },
    }));
    expect(removal.projection.capabilities.tavernApply).toEqual({
      mode: 'package-removal',
      removePackageIds: [removedPackageId],
    });

    const mixed = finalState(await harness.send({
      kind: 'apply-package-content',
      packageId,
      version,
      operation: { kind: 'restore-entry-original', entryId },
    }));
    expect(mixed.projection.capabilities.tavernApply).toBeNull();
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    );

    // The only modified entry has already been restored. A redundant bulk
    // request must leave the next undo pointing at the effective edit.
    await harness.send({
      kind: 'apply-package-content',
      packageId,
      version,
      operation: { kind: 'restore-package-original' },
    });
    const restoredRemoval = finalState(await harness.send({ kind: 'undo' }));
    expect(restoredRemoval.projection.capabilities.tavernApply).toEqual({
      mode: 'package-removal',
      removePackageIds: [removedPackageId],
    });

    const mixedSwitch = finalState(await harness.send({
      kind: 'apply-direct-switch',
      action: {
        kind: 'reset-entry-switch-default',
        owner: { kind: 'package', id: packageId },
        entryId,
      },
    }));
    expect(mixedSwitch.projection.capabilities.tavernApply).toBeNull();
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    );

    const restoredSwitch = finalState(await harness.send({ kind: 'undo' }));
    expect(restoredSwitch.projection.capabilities.tavernApply).toEqual({
      mode: 'package-removal',
      removePackageIds: [removedPackageId],
    });
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({
        type: 'apply-plan',
        plan: {
          kind: 'source-target',
          snapshotId,
          registry: expect.any(Object),
          evidence: [],
          source: expect.objectContaining({
            packages: expect.arrayContaining([
              expect.objectContaining({
                release: expect.objectContaining({
                  packageId: removedPackageId,
                }),
              }),
            ]),
          }),
          target: expect.objectContaining({
            packages: [expect.objectContaining({
              release: expect.objectContaining({ packageId }),
            })],
          }),
        },
        releaseDocuments: [],
      }),
    );
  });

  it('cancels an uninstall without changing the captured package switch', async () => {
    const { card, fixture, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_cancel_package_removal';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
        card.manifest.source.formalName,
        false,
      ),
    });
    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected actual hydration plan');
    }
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });

    const removalPlanning = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    const { plan: removalPlan, state: removed } = await commitProposalReleaseDocuments(
      harness,
      removalPlanning,
    );
    expect(removalPlan).toBeNull();
    expect(removed.projection.packages).toEqual([
      expect.objectContaining({
        packageId,
        actual: true,
        proposed: false,
      }),
    ]);

    const restorePlanning = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'clear' },
    });
    // The evidence closure keeps the actual release while it is removed from
    // the proposal, so restoring it needs no second read.
    const { plan: restorePlan, state: restored } = await commitProposalReleaseDocuments(
      harness,
      restorePlanning,
    );
    expect(restorePlan).toBeNull();
    expect(restored.projection.diff.summary).toMatchObject({
      hasChanges: false,
      changedEntries: 0,
    });
    expect(restored.projection.packages).toEqual([
      expect.objectContaining({
        packageId,
        actual: true,
        proposed: true,
      }),
    ]);

    const responses = await harness.createTavernApplyPlan(snapshotId);
    const planned = responses.find(({ type }) => type === 'apply-plan');
    if (planned?.type !== 'apply-plan') {
      throw new TypeError('Expected restored source-target plan');
    }
    expect(planned.plan.target.packages[0]?.entries).toEqual([
      expect.objectContaining({ entryId, enabled: false }),
    ]);
  });

  it('resets every local change in one action', async () => {
    const fixture = await createSignedFixture(2);
    const harness = createHarness({ fixture });
    await harness.bootstrap();

    const first = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(0),
      intent: { operation: 'add-unlocked' },
    }));
    expect(first.undoDepth).toBe(1);
    const second = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(1),
      intent: { operation: 'add-unlocked' },
    }));
    expect(second.undoDepth).toBe(2);

    const reset = finalState(await harness.send({ kind: 'reset-changes' }));
    expect(packageIntentSelections(reset)).toEqual([]);
    expect(reset.undoDepth).toBe(0);

  });

  it('fails an empty one-step undo without mutating the stable state', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    const bootstrapped = finalState(await harness.bootstrap());

    const rejected = await harness.send({ kind: 'undo' });

    expect(rejected.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ code: 'UNDO_UNAVAILABLE' }),
    }));
    const accepted = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    }));
    expect(bootstrapped.undoDepth).toBe(0);
    expect(accepted.undoDepth).toBe(1);
  });

  it('expires from the stable state after an over-profile candidate is rolled back', async () => {
    const fixture = await createSignedFixture(129);
    let expiryCheck = 0;
    let armExpiry = false;
    const harness = createHarness({
      fixture,
      now: () => {
        if (!armExpiry) return Date.parse(createdAt);
        expiryCheck += 1;
        return expiryCheck >= 3 ? Date.parse(expiresAt) : Date.parse(createdAt);
      },
    });
    await harness.bootstrap();
    for (let packageIndex = 0; packageIndex < 128; packageIndex += 1) {
      await harness.send({
        kind: 'set-package-intent',
        packageId: fixturePackageId(packageIndex),
        intent: { operation: 'add-unlocked' },
      });
    }

    armExpiry = true;
    const rejected = await harness.send({
      kind: 'set-package-intent',
      packageId: fixturePackageId(128),
      intent: { operation: 'add-unlocked' },
    });
    const expired = rejected.find(({ kind }) => kind === 'snapshot-expired');
    if (!expired || expired.kind !== 'snapshot-expired') {
      throw new TypeError('Expected snapshot expiry');
    }
    expect(packageIntentSelections(expired.state)).toHaveLength(128);
    expect(expired.state.projection).toMatchObject({
      kind: 'intent-overlay',
      graph: {
        nodes: expect.arrayContaining([
          expect.objectContaining({ ownerId: fixturePackageId(127) }),
        ]),
        verdict: { status: 'no-verdict', reason: 'snapshot-expired' },
      },
    });
    expect(expired.state.projection.graph.nodes).toHaveLength(128);
    expect(rejected.at(-1)).toEqual(expired);
  });

  it('restores the previous card when a replacement exceeds the projection profile', async () => {
    const selectionLimit = localPreviewViewModelProfileV1.packageSelections;
    const fixture = await createSignedFixture(selectionLimit + 1);
    const harness = createHarness({ fixture });
    await harness.bootstrap();
    const initial = finalState(await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    }));
    expect(installedPackageSelections(initial)).toHaveLength(1);

    const rejected = await harness.send({
      kind: 'import-card',
      cardBytes: createManyPackageCardBytes(selectionLimit + 1),
    });
    expect(rejected.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({
        code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
        // The diagnostic names the dimension and the numbers it measured. The
        // card declares packages only, and the graph is assembled before the
        // install list, so a package-only installation trips the graph bound —
        // the install list shares that ceiling and is checked one step later.
        diagnostic: expect.objectContaining({
          profileViolation: expect.objectContaining({
            budget: 'graphNodes',
            actual: selectionLimit + 1,
            limit: localPreviewViewModelProfileV1.graphNodes,
          }),
        }),
      }),
    }));

    // A rejected replacement restores the previous card, and later changes
    // still apply to that restored state.
    const afterRemoval = finalState(await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    }));
    expect(afterRemoval.baseline).toBe(initial.baseline);
    expect(installedPackageSelections(afterRemoval)).toEqual([
      expect.objectContaining({
        packageId,
        actual: true,
        proposed: false,
        intent: { operation: 'remove', version: null },
      }),
    ]);
  });

  it('keeps a solver rejection incomplete and records its reason in the Worker', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest);
    const solve = vi.fn(async () => ({ schemaVersion: 1, status: 'rejected', reason: 'unsupported-schema' }));
    // The solver refuses input the adapter's schema accepted.
    const harness = createHarness({ fixture, resolverKernel: { solve } });
    await harness.bootstrap();
    const snapshotId = 'snapshot_solver_rejection';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });
    const responses = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'add-unlocked' },
    });

    // The outcome is unchanged: no action failure, only an incomplete check.
    expect(responses.at(-1)?.kind).toBe('state');
    expect(finalState(responses).projection.graph.verdict.diagnosticCodes)
      .toContain('RESOLUTION_RESULT_INVALID');
    expect(reportedFailures).toContainEqual(expect.objectContaining({
      context: { subsystem: 'session', operation: 'preview_resolver_input' },
      error: expect.objectContaining({
        name: 'LocalPreviewSolverRejectionError',
        reason: 'unsupported-schema',
      }),
    }));
    // The page reports the same record, and a later action does not repeat it.
    expect(responses.at(-1)).toMatchObject({ incompleteCheck: {
      failureId: reportedFailures.at(-1)?.failureId, reason: 'unsupported-schema',
      exception: { name: 'LocalPreviewSolverRejectionError' },
    } });
    expect((await harness.send({ kind: 'undo' })).at(-1)).not.toHaveProperty('incompleteCheck');
    harness.runtime.dispose();
  });

  it('keeps generic local preview available when Registry acceptance fails', async () => {
    const fixture = await createSignedFixture();
    const original = new SyntaxError('Registry descriptor JSON is invalid');
    const harness = createHarness({
      fixture,
      acceptance: async () => {
        throw new RegistrySnapshotUnavailableError('DESCRIPTOR_RESPONSE_INVALID', { cause: original });
      },
    });
    const bootstrap = await harness.bootstrap();
    expect(bootstrap.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({
        code: 'REGISTRY_INVALID',
        exception: expect.objectContaining({
          name: 'RegistryAcceptanceError',
          causes: [
            expect.objectContaining({
              name: 'RegistrySnapshotUnavailableError',
              message: expect.stringContaining('DESCRIPTOR_RESPONSE_INVALID'),
            }),
            expect.objectContaining({ name: 'SyntaxError', message: original.message }),
          ],
        }),
      }),
    }));

    const imported = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes(),
    });
    const importedState = finalState(imported);
    expect(importedState).toEqual(expect.objectContaining({
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'check-incomplete',
      },
      card: expect.objectContaining({ status: 'generic' }),
    }));
    expect(installedPackageSelections(importedState)).toEqual([]);
    expect(importedState.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      reason: 'network-incomplete',
    });
    expect(JSON.stringify(imported)).not.toContain('PRIVATE_');
  });

  it.each([true, false])(
    'imports structured Tavern snapshots with regex execution captured: %s',
    async (regexExecutionCaptured) => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
      ...emptyTavernSnapshot(),
      snapshotId: 'snapshot_0123456789',
      cardName: 'Character',
      coverage: {
        primaryWorldbook: true,
        managedWorldbooks: true,
        characterRegexes: true,
        globalRegexes: true,
        presetRegexes: true,
        runtime: true,
        extensions: true,
        regexExecution: regexExecutionCaptured,
      },
      environment: {
        runtime: {
          sillyTavernVersion: '1.18.0',
          tavernHelperVersion: '4.8.19',
        },
        regexExecution: regexExecutionCaptured
          ? {
              extensionEnabled: true,
              characterAllowed: true,
              activePreset: null,
            }
          : null,
        extensions: [],
      },
    });

    const imported = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId: 'snapshot_0123456789',
      snapshotBytes,
    });

    expect(finalState(imported).card).toEqual({
      status: 'generic',
      coreVersion: null,
    });
    expect(JSON.stringify(imported)).not.toContain('snapshot_0123456789');
    },
  );

  it('rejects a Tavern request whose identity differs from its canonical bytes', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    const snapshotBytes = encodeWorkshopTavernSnapshotBytesV1({
      ...emptyTavernSnapshot(),
      snapshotId: 'snapshot_inner_0123456789',
      cardName: 'Character',
      environment: {
        runtime: null,
        regexExecution: {
          extensionEnabled: true,
          characterAllowed: true,
          activePreset: null,
        },
        extensions: [],
      },
    });

    const rejected = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId: 'snapshot_outer_0123456789',
      snapshotBytes,
    });

    expect(rejected.at(-1)).toMatchObject({
      kind: 'error',
      failure: { category: 'input', code: 'CARD_INVALID' },
    });
  });

  it('imports an exact card without downloading originals when no core entry is patched', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest);
    const reads: Parameters<WorkshopPreviewCoreOriginalsReader>[0][] = [];
    const harness = createHarness({
      fixture,
      resolverKernel,
      readCoreOriginals: (input) => {
        reads.push(input);
        return Promise.resolve(new Map());
      },
    });
    await harness.bootstrap();
    const importCard = (snapshotId: string) => harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });

    await importCard('snapshot_without_replacements');
    expect(reads).toEqual([]);
  });

  /** A card whose one built-in script is `script`; `read` captures it with `fields` changed. */
  async function scriptCardHarness(entryId: string, { id, ...original }: WorkshopTavernObservedScriptV1) {
    const contentHash = `sha256:${await sha256(encoder.encode(canonicalizeJson({ id, ...original })))}` as const;
    const manifest: CardManifestDataV1 = {
      coreVersion: '5.2.0',
      contentVersion: 2,
      source: { catalogVersion: 'v52', formalName: 'Worker Script Card', aliases: [], contentHash: `sha256:${'f'.repeat(64)}` },
      components: [manifestComponent({ id: 'daoyuan.core', displayName: 'Core', required: true, memberEntryIds: [entryId] })],
      entries: [{
        entryId, kind: 'script', provenance: 'source-backed', defaultEnabled: true,
        sourceBinding: { sourceType: 'script', sourceId: id, sourceName: original.name, contentHash },
      }],
    };
    const fixture = await createSignedFixture(1, '', false, manifest);
    let available = true;
    const reads: string[][] = [];
    const harness = createHarness({
      fixture, resolverKernel,
      readCoreOriginals: async ({ entries }) => {
        reads.push(entries.map((entry) => entry.entryId));
        return available ? new Map([[entryId, original]]) : new Map();
      },
    });
    await harness.bootstrap();
    let captures = 0;
    return {
      harness, reads,
      /** Whether the page warns of changed content, and the status its details show. */
      async read(fields: Partial<WorkshopTavernObservedScriptV1>, originals: 'available' | 'unavailable' = 'available') {
        available = originals === 'available';
        const snapshotId = `snapshot_worker_script_${captures += 1}`;
        const state = finalState(await harness.send({
          kind: 'import-tavern-snapshot', snapshotId,
          snapshotBytes: encodeWorkshopTavernSnapshotBytes({
            ...currentTavernSnapshot(), snapshotId, cardName: manifest.source.formalName,
            scripts: [{ sourceId: 'worker-script', managed: null, script: { id, ...original, ...fields } }],
          }),
        }));
        const [detail] = await harness.detailNode('daoyuan.core');
        if (detail?.status !== 'success' || !('node' in detail.result)) throw new Error('Expected the core node');
        return {
          warns: state.projection.graph.verdict.diagnosticCodes.includes('CARD_MANIFEST_ENTRY_CONTENT_MODIFIED'),
          status: detail.result.node.entries.find(entry => entry.entryId === entryId)?.content.installedStatus,
          changed: state.projection.diff.summary.hasChanges,
        };
      },
    };
  }

  it('distinguishes live script data from a built-in edit only with a verified original', async () => {
    const entryId = 'daoyuan.script.worker';
    const { harness, reads, read } = await scriptCardHarness(entryId, {
      id: '01890d57-02d8-4cc1-98a1-000000000001',
      name: 'Worker', content: 'console.info("worker")', enabled: true, info: '',
      data: { round: 1 }, button: { enabled: true, buttons: [] }, export_with: { data: true, button: true },
    });
    const running = { data: { round: 7 }, info: 'Started', button: { enabled: true, buttons: [{ name: 'Run', visible: true }] } };

    expect(await read(running)).toMatchObject({ warns: false, status: 'exact' });
    expect(await read({ ...running, content: 'console.info("changed")' })).toMatchObject({ warns: true, status: 'modified' });
    expect(await read(running, 'unavailable')).toMatchObject({ warns: false, status: 'unverified' });
    expect(reads).toEqual([[entryId], [entryId], [entryId]]);
    harness.runtime.dispose();
  });

  it('reads the shipped 5.5.4 Phone as unchanged after its startup enables its buttons', async () => {
    const phone = await registeredCardScript('5.5.4', 'a1cfc26d-6a2b-479c-b341-e7c220c936a0');
    const { harness, read } = await scriptCardHarness('daoyuan.script.phone', phone);
    const started = { button: { enabled: true, buttons: ['開啟小手機', '鯨魚娘開關'].map(name => ({ name, visible: true })) } };

    for (let capture = 0; capture < 2; capture += 1) {
      expect(await read(started)).toEqual({ warns: false, status: 'exact', changed: false });
    }
    expect(await read({ ...started, content: `${phone.content}\nvoid 0;` })).toMatchObject({ warns: true, status: 'modified' });
    expect(await read({ ...started, export_with: { data: false, button: true } })).toMatchObject({ warns: true, status: 'modified' });
    expect(await read(started, 'unavailable')).toMatchObject({ warns: false, status: 'unverified' });
    harness.runtime.dispose();
  });

  it('applies an Entry Group batch as ordinary switch edits with one undo frame', async () => {
    const { card, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_entry_group_batch';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });

    // A shipped component is read as an Entry Group of the core: nothing to
    // install or remove, and no solve or ReleaseDocument round trip.
    const switched = await harness.send({
      kind: 'apply-direct-switch',
      action: { kind: 'apply-entry-group', groupId: card.unrelatedComponentId, action: 'disable-all' },
    });
    expect(switched.some(({ kind }) => kind === 'release-document-fetch-plan')).toBe(false);
    expect(finalState(switched).undoDepth).toBe(1);
    expect(await harness.detailNode('daoyuan.core')).toContainEqual(expect.objectContaining({
      status: 'success',
      result: expect.objectContaining({
        node: expect.objectContaining({
          entries: expect.arrayContaining([expect.objectContaining({
            entryId: card.unrelatedEntryId,
            enabled: expect.objectContaining({ installed: true, next: false }),
          })]),
        }),
      }),
    }));

    // Repeating the batch changes no switch, so the projection is reused; the edit still takes one undo.
    const repeated = finalState(await harness.send({
      kind: 'apply-direct-switch',
      action: { kind: 'apply-entry-group', groupId: card.unrelatedComponentId, action: 'disable-all' },
    }));
    expect(repeated.undoDepth).toBe(2);
    expect(repeated.projection).toBe(finalState(switched).projection);
    expect(finalState(await harness.send({ kind: 'undo' })).projection).toBe(repeated.projection);

    const restored = finalState(await harness.send({ kind: 'undo' }));
    expect(restored.undoDepth).toBe(0);
    expect(await harness.detailNode('daoyuan.core')).toContainEqual(expect.objectContaining({
      result: expect.objectContaining({
        node: expect.objectContaining({
          entries: expect.arrayContaining([expect.objectContaining({
            entryId: card.unrelatedEntryId,
            enabled: expect.objectContaining({ next: true }),
          })]),
        }),
      }),
    }));
  });

  it('refuses to restore an entry without a local edit, without changing state', async () => {
    const { card, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_restore_unedited';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });

    const refused = await harness.send({
      kind: 'restore-replacement-targets',
      targets: [{ packageId: 'daoyuan.core', entryId: card.unrelatedEntryId }],
    });
    expect(refused).toContainEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ category: 'action', code: 'PACKAGE_SELECTION_INVALID' }),
    }));
    const unchanged = finalState(await harness.send({ kind: 'expire' }));
    expect(unchanged.undoDepth).toBe(0);
  });

  async function importModifiedRegexCard() {
    const { card, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_custom_regex';
    const imported = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, snapshotId),
    });

    return { harness, card, imported };
  }

  it('imports a modified reviewed Regex as editable with a warning', async () => {
    const { harness, card, imported } = await importModifiedRegexCard();
    expect(imported).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'error' }),
    ]));
    const state = finalState(imported);
    expect(state.card).toMatchObject({
      status: 'exact',
      coreVersion: '5.2.0',
    });
    expect(state.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      diagnosticCodes: expect.arrayContaining([
        'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      ]),
    });
    // The card is one core that owns every built-in entry, the edited one included.
    expect(state.projection.graph.nodes.map(({ ownerId }) => ownerId)).toContain('daoyuan.core');
    expect(state.projection.graph.nodes.map(({ ownerId }) => ownerId)).not.toContain(card.legacyComponentId);
    expect(await harness.detailNode('daoyuan.core')).toContainEqual(
      expect.objectContaining({
        status: 'success',
        result: expect.objectContaining({
          kind: 'node',
          node: expect.objectContaining({
            entries: expect.arrayContaining([expect.objectContaining({
              entryId: card.modifiedEntryId,
              title: 'Worker pool 1',
              editable: true,
              content: expect.objectContaining({
                installedStatus: 'modified',
                nextStatus: 'modified',
              }),
            })]),
          }),
        }),
      }),
    );
  });

  async function disableModifiedRegex() {
    const { harness, card } = await importModifiedRegexCard();
    const checking = await harness.send({
      kind: 'apply-direct-switch',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: card.modifiedEntryId,
        enabled: false,
      },
    });
    return { harness, card, locallyEdited: finalState(checking) };
  }

  it('keeps undo and the committed baseline when a repeat capture claims the wrong ID', async () => {
    const { harness, card } = await bootRegexWorker();
    const snapshotId = 'snapshot_repeat_original';
    const large = { ...card, regexes: card.regexes.map((regex, i) => (
      i === 0 ? { ...regex, replaceString: '原文😀'.repeat(10_000) } : regex
    )) };
    const capture = (id: string) => harness.send({
      kind: 'import-tavern-snapshot', snapshotId: id, snapshotBytes: customRegexSnapshotBytes(large, snapshotId),
    });
    const initial = finalState(await capture(snapshotId));
    await harness.send({
      kind: 'apply-direct-switch',
      action: {
        kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: card.modifiedEntryId, enabled: false,
      },
    });

    expect((await capture('snapshot_repeat_wrong')).at(-1)).toMatchObject({ kind: 'error', failure: { code: 'CARD_INVALID' } });
    expect(finalState(await harness.send({ kind: 'undo' }))).toMatchObject({ baseline: initial.baseline, undoDepth: 0 });
    expect(finalState(await capture(snapshotId))).toMatchObject({ baseline: initial.baseline + 1, undoDepth: 0 });
    harness.runtime.dispose();
  });

  it('checks a local Regex edit as an ordinary switch change of the core', async () => {
    const { harness, card, locallyEdited } = await disableModifiedRegex();
    expect(locallyEdited.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      diagnosticCodes: expect.arrayContaining([
        'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      ]),
    });
    // No package release is selected, so the check commits without a
    // ReleaseDocument round trip.
    const { plan, state: checked } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'repair' }),
    );
    expect(plan).toBeNull();
    expect(checked.projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'valid-with-warnings',
      diagnosticCodes: expect.arrayContaining([
        'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
      ]),
    });
    expect(checked.projection.overlay).toMatchObject({
      state: 'warning',
      items: expect.arrayContaining([expect.objectContaining({
        code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED',
        severity: 'warning',
      })]),
    });
    expect(checked.projection.diff.summary.changedEntries).toBe(1);
    expect(await harness.detailNode('daoyuan.core')).toContainEqual(
      expect.objectContaining({
        status: 'success',
        result: expect.objectContaining({
          kind: 'node',
          node: expect.objectContaining({
            entries: expect.arrayContaining([expect.objectContaining({
              entryId: card.modifiedEntryId,
              enabled: expect.objectContaining({ next: false }),
            })]),
          }),
        }),
      }),
    );
  });

  it('resets a modified Regex switch against a freshly imported applied baseline', async () => {
    const { harness, card } = await disableModifiedRegex();
    await commitProposalReleaseDocuments(harness, await harness.send({ kind: 'repair' }));
    const appliedSnapshotId = 'snapshot_custom_regex_applied';
    const appliedBaseline = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId: appliedSnapshotId,
      snapshotBytes: customRegexSnapshotBytes(card, appliedSnapshotId, false),
    });
    expect(appliedBaseline).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'error' }),
    ]));
    expect(finalState(appliedBaseline).undoDepth).toBe(0);
    const appliedActualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const appliedActualPlan = releaseDocumentFetchPlan(appliedActualPlanning);
    expect(appliedActualPlan.resources).toEqual([]);
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: appliedActualPlan.requestId,
      documents: [],
    });

    const resetToDefault = await harness.send({
      kind: 'apply-direct-switch',
      action: {
        kind: 'reset-entry-switch-default',
        owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: card.modifiedEntryId,
      },
    });
    expect(resetToDefault).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'error' }),
    ]));
    expect(finalState(resetToDefault).undoDepth).toBe(1);

    const { plan: recheckPlan, state: rechecked } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'repair' }),
    );
    expect(recheckPlan).toBeNull();
    expect(rechecked.projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'valid-with-warnings',
    });
    const nextPlan = await harness.createTavernApplyPlan(appliedSnapshotId);
    expect(nextPlan).toContainEqual(expect.objectContaining({
      type: 'apply-plan',
      plan: expect.objectContaining({ snapshotId: appliedSnapshotId }),
    }));
  });

  it.each(['worldbook', 'regex'] as const)(
    'prepares initial recovery of a deleted managed %s without resetting switches',
    async (missingEntryKind) => {
      const card = await customRegexCardFixture();
      const fixture = await createSignedFixture(1, '', false, card.manifest, {
        missingEntryKind,
      });
      const harness = createHarness({ fixture, resolverKernel });
      await harness.bootstrap();
      const snapshotId = `snapshot_deleted_managed_${missingEntryKind}`;
      await harness.send({
        kind: 'import-tavern-snapshot',
        snapshotId,
        snapshotBytes: await installedPackageTavernSnapshotBytes(
          card, fixture, snapshotId, card.manifest.source.formalName, false,
        ),
      });
      const actualPlan = releaseDocumentFetchPlan(await harness.send({
        kind: 'prepare-actual-release-documents',
      }));
      await harness.send({
        kind: 'complete-actual-release-documents',
        requestId: actualPlan.requestId,
        documents: fixtureDocumentsForPlan(fixture, actualPlan),
      });

      expect(await harness.detailNode(packageId, 'package')).toContainEqual(
        expect.objectContaining({
          status: 'success',
          result: expect.objectContaining({
            kind: 'node',
            node: expect.objectContaining({
              entries: expect.arrayContaining([
                expect.objectContaining({
                  entryId: missingEntryId,
                  title: missingEntryKind === 'worldbook'
                    ? 'Deleted managed Worldbook'
                    : 'Deleted managed Regex',
                  enabled: { installed: null, next: true, default: true },
                  editable: true,
                  content: expect.objectContaining({
                    installedStatus: 'missing',
                    nextStatus: 'exact',
                    detailAvailable: false,
                    canRestoreOriginal: false,
                  }),
                }),
                expect.objectContaining({
                  entryId,
                  enabled: { installed: false, next: false, default: true },
                }),
              ]),
            }),
          }),
        }),
      );
      const responses = await harness.createTavernApplyPlan(snapshotId);
      expect(responses).toContainEqual(expect.objectContaining({
        type: 'apply-plan',
        plan: expect.objectContaining({
          source: expect.objectContaining({
            packages: [expect.objectContaining({
              entries: [expect.objectContaining({ entryId })],
            })],
          }),
          target: expect.objectContaining({
            packages: [expect.objectContaining({
              release: expect.objectContaining({ packageId, version }),
              installationOwnership: 'manual',
              entries: expect.arrayContaining([
                { entryId, kind: 'regex', enabled: false, body: { mode: 'preserve-current' } },
                { entryId: missingEntryId, kind: missingEntryKind, enabled: true, body: { mode: 'restore-signed' } },
              ]),
            })],
          }),
          evidence: [expect.objectContaining({ packageId, version })],
        }),
        releaseDocuments: [expect.objectContaining({
          release: expect.objectContaining({ packageId, version }),
        })],
      }));
    },
  );

  it('shows signed titles and ready recovery when all managed package entries are missing', async () => {
    const card = await customRegexCardFixture();
    const fixture = await createSignedFixture(1, '', false, card.manifest, {
      missingEntryKind: 'worldbook',
    });
    const harness = createHarness({ fixture, resolverKernel });
    await harness.bootstrap();
    const snapshotId = 'snapshot_all_managed_package_entries_missing';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, card.manifest.source.formalName, false, [],
        { ledgerPackageIndexes: [0] },
      ),
    });
    const actualPlan = releaseDocumentFetchPlan(await harness.send({
      kind: 'prepare-actual-release-documents',
    }));
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, actualPlan),
    });

    expect(await harness.detailNode(packageId, 'package')).toContainEqual(
      expect.objectContaining({
        status: 'success',
        result: expect.objectContaining({
          kind: 'node',
          node: expect.objectContaining({
            entries: expect.arrayContaining([
              expect.objectContaining({
                entryId,
                title: 'Worker fixture entry',
                enabled: { installed: null, next: true, default: true },
                editable: true,
                content: expect.objectContaining({
                  installedStatus: 'missing',
                  nextStatus: 'exact',
                  detailAvailable: false,
                  canRestoreOriginal: false,
                }),
              }),
              expect.objectContaining({
                entryId: missingEntryId,
                title: 'Deleted managed Worldbook',
                enabled: { installed: null, next: true, default: true },
                editable: true,
                content: expect.objectContaining({
                  installedStatus: 'missing',
                  nextStatus: 'exact',
                  detailAvailable: false,
                  canRestoreOriginal: false,
                }),
              }),
            ]),
          }),
        }),
      }),
    );
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({
        type: 'apply-plan',
        plan: expect.objectContaining({
          source: expect.objectContaining({
            packages: [],
          }),
          target: expect.objectContaining({
            packages: [expect.objectContaining({
              release: expect.objectContaining({ packageId, version }),
              installationOwnership: 'manual',
              entries: expect.arrayContaining([
                { entryId, kind: 'regex', enabled: true, body: { mode: 'restore-signed' } },
                { entryId: missingEntryId, kind: 'worldbook', enabled: true, body: { mode: 'restore-signed' } },
              ]),
            })],
          }),
          evidence: [expect.objectContaining({ packageId, version })],
        }),
        releaseDocuments: [expect.objectContaining({
          release: expect.objectContaining({ packageId, version }),
        })],
      }),
    );
  });

  it('carries Worker-owned package body provenance into Tavern planning', async () => {
    const { card, fixture, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_installed_package_body';
    const imported = await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
      ),
    });
    expect(imported).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'error' }),
    ]));

    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected installed package hydration plan');
    }
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });

    await harness.send({
      kind: 'apply-direct-switch',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: packageId },
        entryId,
        enabled: false,
      },
    });
    const { plan: checkPlan } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'repair' }),
    );
    expect(checkPlan).toBeNull();

    const preservedResponses = await harness.createTavernApplyPlan(snapshotId);
    const preserved = preservedResponses.find(({ type }) => type === 'apply-plan');
    if (preserved?.type !== 'apply-plan') {
      throw new TypeError('Expected a preserved package apply plan');
    }
    expect(preserved.plan.target.packages).toContainEqual(expect.objectContaining({
      release: expect.objectContaining({ packageId, version }),
      entries: [{
        entryId,
        kind: 'regex',
        enabled: false,
        body: { mode: 'preserve-current' },
      }],
    }));
    expect(preserved.releaseDocuments).toEqual([]);
    expect(preserved.plan).not.toHaveProperty('worldbookEntries');
    expect(preserved.plan).not.toHaveProperty('regexes');
    expect(JSON.stringify(preserved.plan)).not.toContain(
      'LOCALLY_MODIFIED_PACKAGE_REGEX_BODY',
    );
    expect(JSON.stringify(preserved.plan)).not.toContain('PRIVATE_RELEASE_BODY');

    await harness.send({
      kind: 'apply-package-content',
      packageId,
      version,
      operation: { kind: 'restore-entry-original', entryId },
    });
    const restoredResponses = await harness.createTavernApplyPlan(snapshotId);
    const restored = restoredResponses.find(({ type }) => type === 'apply-plan');
    if (restored?.type !== 'apply-plan') {
      throw new TypeError('Expected a restored package apply plan');
    }
    expect(restored.plan.target.packages[0]?.entries[0]?.body).toEqual({
      mode: 'restore-signed',
    });
    expect(restored.releaseDocuments).toHaveLength(1);
  });

  it.each([
    {
      reason: 'release-identity-conflict',
      snapshotId: 'snapshot_ledger_release_document_mismatch',
      ledger: { ledgerReleaseDocumentSha256: 'f'.repeat(64) },
      diagnostic: 'TAVERN_APPLY_PLAN_INVALID',
      details: [{
        kind: 'tavern-apply-rejection', reason: 'release-identity-conflict',
        code: 'WORKSHOP_TAVERN_APPLY_PLAN_RELEASE_IDENTITY_CONFLICT', packageId, entryId: null, entryTitle: null,
      }],
    },
    {
      reason: 'unrecorded-regex-not-signed',
      snapshotId: 'snapshot_unrecorded_regex_edited',
      ledger: { ledgerRegexId: '00000000-0000-4000-8000-000000000098' },
      diagnostic: 'TAVERN_APPLY_SOURCE_UNVERIFIED',
      details: [{
        kind: 'tavern-apply-rejection', reason: 'unrecorded-regex-not-signed',
        code: 'WORKSHOP_TAVERN_APPLY_PLAN_UNRECORDED_REGEX_NOT_SIGNED', packageId, entryId, entryTitle: 'Worker fixture entry',
        evidence: expect.objectContaining({ kind: 'regex-identity' }),
      }, {
        kind: 'tavern-apply-evidence', fact: expect.objectContaining({ type: 'ledger-regex' }),
      }, {
        kind: 'tavern-apply-evidence', fact: expect.objectContaining({ type: 'observed-regex' }),
      }],
    },
  ] as const)('blocks Tavern apply with $reason', async ({ reason, snapshotId, ledger, diagnostic, details }) => {
    const { card, fixture, harness } = await bootRegexWorker();
    await harness.send({
      kind: 'import-tavern-snapshot', snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, card.manifest.source.formalName, true, [0], ledger,
      ),
    });
    const actualPlan = releaseDocumentFetchPlan(await harness.send({ kind: 'prepare-actual-release-documents' }));
    await harness.send({
      kind: 'complete-actual-release-documents', requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    if (reason === 'release-identity-conflict') {
      await harness.send({
        kind: 'apply-direct-switch',
        action: { kind: 'set-entry-enabled', owner: { kind: 'package', id: packageId }, entryId, enabled: false },
      });
    }
    const { plan, state: checked } = await commitProposalReleaseDocuments(harness, await harness.send({ kind: 'repair' }));
    expect(plan).toBeNull();
    expect(checked.projection.graph.verdict).toMatchObject({
      status: 'verdict', verdict: 'invalid', diagnosticCodes: expect.arrayContaining([diagnostic]),
    });
    if (reason === 'release-identity-conflict') {
      expect(checked.projection.graph.verdict.diagnosticCodes).not.toContain('TAVERN_APPLY_SOURCE_UNVERIFIED');
    }
    expect(checked.projection.overlay).toMatchObject({
      state: 'blocked', items: expect.arrayContaining([expect.objectContaining({ code: diagnostic, severity: 'blocked', details })]),
    });
    expect(checked.projection.capabilities.tavernApply).toBeNull();
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    );
  });

  it('removes a ledger-owned withdrawn package from an exact Tavern card', async () => {
    const snapshotId = 'snapshot_withdrawn_package_removal';
    const {
      harness,
      removed,
      withdrawnPackageId,
    } = await prepareWithdrawnPackageRemoval(
      snapshotId,
    );
    expect(removed.projection.capabilities.tavernApply).toEqual({
      mode: 'source-target',
    });
    const withdrawnDiff = removed.projection.diff.groups
      .flatMap(({ items }) => items)
      .find(({ ownerId }) => ownerId === withdrawnPackageId);
    expect(withdrawnDiff).toMatchObject({
      groupId: 'removed',
      entryGroups: [],
    });

    const responses = await harness.createTavernApplyPlan(snapshotId);
    const applyPlan = responses.find(({ type }) => type === 'apply-plan');
    if (applyPlan?.type !== 'apply-plan') {
      throw new TypeError('Expected a withdrawn package removal apply plan');
    }
    expect(applyPlan.plan.source.packages).toHaveLength(2);
    expect(applyPlan.plan.source.packages).toEqual(expect.arrayContaining([
      expect.objectContaining({
        release: expect.objectContaining({ packageId }),
      }),
      expect.objectContaining({
        release: expect.objectContaining({ packageId: withdrawnPackageId }),
      }),
    ]));
    expect(applyPlan.plan.target.packages).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ packageId }),
      }),
    ]);
    expect(applyPlan.plan.evidence).not.toContainEqual(
      expect.objectContaining({ packageId: withdrawnPackageId }),
    );
    expect(applyPlan.releaseDocuments).not.toContainEqual(
      expect.objectContaining({
        release: expect.objectContaining({ packageId: withdrawnPackageId }),
      }),
    );
  });

  it('rejects withdrawn removal when Ledger source inventory has a broken marker', async () => {
    const snapshotId = 'snapshot_withdrawn_package_marker_drift';
    const { harness, removed } = await prepareWithdrawnPackageRemoval(
      snapshotId,
      { brokenMarker: true },
    );

    expect(removed.projection.capabilities.tavernApply).toBeNull();
    expect(removed.projection.graph.verdict).toMatchObject({
      status: 'verdict',
      verdict: 'invalid',
      diagnosticCodes: expect.arrayContaining(['TAVERN_APPLY_SOURCE_UNVERIFIED']),
    });
    expect(removed.projection.overlay.items).toContainEqual(expect.objectContaining({
      code: 'TAVERN_APPLY_SOURCE_UNVERIFIED',
      details: expect.arrayContaining([expect.objectContaining({ reason: 'withdrawn-source-inventory-mismatch' })]),
    }));
    expect(await harness.createTavernApplyPlan(snapshotId)).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'not-valid' }),
    );
  });

  it('plans withdrawn removal alongside independently signed partial-apply source content', async () => {
    const snapshotId = 'snapshot_withdrawn_cross_package_partial_apply';
    const { harness, removed } = await prepareWithdrawnPackageRemoval(
      snapshotId,
      { crossPackagePartialApply: true },
    );

    expect(removed.projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
    const responses = await harness.createTavernApplyPlan(snapshotId);
    expect(responses).toContainEqual(expect.objectContaining({
      type: 'apply-plan',
      plan: expect.objectContaining({
        evidence: [expect.objectContaining({ packageId })],
      }),
    }));
  });

  it('restores a retained Ledger package while removing a withdrawn source', async () => {
    const snapshotId = 'snapshot_withdrawn_with_retained_recovery';
    const {
      harness,
      removed,
      withdrawnPackageId,
    } = await prepareWithdrawnPackageRemoval(
      snapshotId,
      { missingRetainedPackageMarker: true },
    );

    expect(removed.projection.capabilities.tavernApply).toEqual({
      mode: 'source-target',
    });
    const responses = await harness.createTavernApplyPlan(snapshotId);
    const applyPlan = responses.find(({ type }) => type === 'apply-plan');
    if (applyPlan?.type !== 'apply-plan') {
      throw new TypeError('Expected a retained package recovery apply plan');
    }
    expect(applyPlan.plan.source.packages).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ packageId: withdrawnPackageId }),
      }),
    ]);
    expect(applyPlan.plan.target.packages).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ packageId }),
        entries: [expect.objectContaining({
          body: { mode: 'restore-signed' },
        })],
      }),
    ]);
    expect(applyPlan.releaseDocuments).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ packageId }),
      }),
    ]);
  });

  it('hydrates an unrecorded physical source in the actual batch and shows its cleanup', async () => {
    const { card, fixture, harness } = await bootRegexWorker(3);
    const snapshotId = 'snapshot_partial_source_evidence';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card, fixture, snapshotId, card.manifest.source.formalName, true, [0, 1],
        { ledgerPackageIndexes: [0] },
      ),
    });

    const actualPlan = releaseDocumentFetchPlan(await harness.send({
      kind: 'prepare-actual-release-documents',
    }));
    expect(actualPlan.resources.map(({ url }) => url)).toEqual([0, 1].map((index) => (
      `${contentBaseUrl}packages/${fixturePackageRecordId(index)}/releases/${version}/release-document.json`
    )));
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, actualPlan),
    });

    const { plan: removalPlan, state: removed } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({ kind: 'set-package-intent', packageId, intent: { operation: 'remove' } }),
    );
    expect(removalPlan).toBeNull();
    expect(removed.projection.capabilities.tavernApply).toEqual({ mode: 'source-target' });
    expect(removed.projection.diff.groups).toContainEqual({
      groupId: 'removed',
      items: expect.arrayContaining([0, 1].map((index) => expect.objectContaining({
        ownerId: fixturePackageId(index),
      }))),
    });
    expect(await harness.detailNode(fixturePackageId(1), 'package')).toContainEqual(
      expect.objectContaining({
        status: 'success',
        result: expect.objectContaining({
          kind: 'node',
          node: expect.objectContaining({
            membership: { installed: true, next: false },
            entries: [expect.objectContaining({ entryId: fixtureEntryId(1), editable: false })],
          }),
        }),
      }),
    );
    expect(removed.projection.graph.nodes).toContainEqual(expect.objectContaining({
      ownerId: fixturePackageId(1),
      membership: { actual: true, proposed: false },
    }));
    const applyPlan = (await harness.createTavernApplyPlan(snapshotId)).find(
      ({ type }) => type === 'apply-plan',
    );
    if (applyPlan?.type !== 'apply-plan') throw new TypeError('Expected an interrupted-install cleanup plan');
    expect(applyPlan.plan.source.packages.map(({ release }) => release.packageId))
      .toEqual([fixturePackageId(0), fixturePackageId(1)]);
    expect(applyPlan.plan.target.packages).toEqual([]);
  });

  it.each(['remove', 'pin'] as const)(
    'plans a partial-upgrade %s from the physical source release',
    async (operation) => {
      const card = await customRegexCardFixture();
      const upgradedArtifactSha256 = '7'.repeat(64);
      const fixture = await createSignedFixture(1, '', false, card.manifest, {
        releases: [
          { packageIndex: 0, version: '1.0.0' },
          {
            packageIndex: 0,
            version: '1.0.1',
            artifactSha256: upgradedArtifactSha256,
          },
        ],
      });
      const harness = createHarness({ fixture, resolverKernel });
      await harness.bootstrap();
      const snapshotId = `snapshot_partial_upgrade_${operation}`;
      await harness.send({
        kind: 'import-tavern-snapshot',
        snapshotId,
        snapshotBytes: await installedPackageTavernSnapshotBytes(
          card,
          fixture,
          snapshotId,
          card.manifest.source.formalName,
          true,
          [0],
          {
            physicalRelease: {
              version: '1.0.1',
              artifactSha256: upgradedArtifactSha256,
            },
          },
        ),
      });

      const actualPlan = releaseDocumentFetchPlan(await harness.send({
        kind: 'prepare-actual-release-documents',
      }));
      expect(actualPlan.resources.map(({ url }) => url)).toEqual(
        ['1.0.0', '1.0.1'].map((releaseVersion) => (
          `${contentBaseUrl}packages/${fixturePackageRecordId(0)}`
            + `/releases/${releaseVersion}/release-document.json`
        )),
      );
      await harness.send({
        kind: 'complete-actual-release-documents',
        requestId: actualPlan.requestId,
        documents: fixtureDocumentsForPlan(fixture, actualPlan),
      });

      // Both releases were verified by the actual lane, so the change reuses
      // the physical source release instead of fetching it again.
      const { plan: changePlan, state: changed } = await commitProposalReleaseDocuments(
        harness,
        await harness.send({
          kind: 'set-package-intent',
          packageId,
          intent: operation === 'remove'
            ? { operation: 'remove' }
            : { operation: 'pin', version: '1.0.1' },
        }),
      );
      expect(changePlan).toBeNull();
      expect(changed.projection.capabilities.tavernApply).toEqual({
        mode: 'source-target',
      });

      const applyPlan = (await harness.createTavernApplyPlan(snapshotId)).find(
        ({ type }) => type === 'apply-plan',
      );
      if (applyPlan?.type !== 'apply-plan') {
        throw new TypeError(`Expected a partial-upgrade ${operation} apply plan`);
      }
      expect(applyPlan.plan.source.packages).toEqual([{
        release: expect.objectContaining({
          packageId,
          version: '1.0.1',
          artifactSha256: upgradedArtifactSha256,
        }),
        contentVersion: 1,
        entries: [expect.objectContaining({ entryId, kind: 'regex' })],
        // A physical release the Ledger does not record has no installed patches.
      }]);
      expect(applyPlan.plan.target.packages.map(({ release }) => release.version))
        .toEqual(operation === 'remove' ? [] : ['1.0.1']);
    },
  );

  it('reuses an unrecorded physical release across install and removal intents', async () => {
    const { card, fixture, harness } = await bootRegexWorker(2);
    const snapshotId = 'snapshot_interrupted_second_install';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
        card.manifest.source.formalName,
        true,
        [0, 1],
        { ledgerPackageIndexes: [0] },
      ),
    });
    const actualPlan = releaseDocumentFetchPlan(await harness.send({
      kind: 'prepare-actual-release-documents',
    }));
    expect(actualPlan.resources).toHaveLength(2);
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: fixtureDocumentsForPlan(fixture, actualPlan),
    });

    const { plan: pinPlan, state: pinned } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({
        kind: 'set-package-intent',
        packageId: fixturePackageId(1),
        intent: { operation: 'pin', version },
      }),
    );
    expect(pinPlan).toBeNull();
    expect(pinned.projection.capabilities.tavernApply).toEqual({
      mode: 'source-target',
    });

    const applyPlan = (await harness.createTavernApplyPlan(snapshotId)).find(
      ({ type }) => type === 'apply-plan',
    );
    if (applyPlan?.type !== 'apply-plan') {
      throw new TypeError('Expected an interrupted-install recovery apply plan');
    }
    expect(applyPlan.plan.target.packages).toContainEqual(expect.objectContaining({
      release: expect.objectContaining({ packageId: fixturePackageId(1), version }),
      entries: [expect.objectContaining({
        entryId: fixtureEntryId(1),
        body: { mode: 'preserve-current' },
      })],
    }));

    const { plan: removalPlan, state: removed } = await commitProposalReleaseDocuments(
      harness,
      await harness.send({
        kind: 'set-package-intent',
        packageId: fixturePackageId(1),
        intent: { operation: 'remove' },
      }),
    );
    expect(removalPlan).toBeNull();
    expect(removed.projection.diff.groups).toContainEqual({
      groupId: 'removed',
      items: [expect.objectContaining({ ownerId: fixturePackageId(1) })],
    });
    const cleanup = (await harness.createTavernApplyPlan(snapshotId)).find(
      ({ type }) => type === 'apply-plan',
    );
    if (cleanup?.type !== 'apply-plan') throw new TypeError('Expected retained physical source evidence');
    expect(cleanup.plan.source.packages.map(({ release }) => release.packageId))
      .toEqual([fixturePackageId(0), fixturePackageId(1)]);
    expect(cleanup.plan.target.packages.map(({ release }) => release.packageId)).toEqual([packageId]);
  });

  it('retains actual ReleaseDocuments while an unmanaged package is removed from the proposal', async () => {
    const { card, fixture, harness } = await bootRegexWorker();
    const snapshotId = 'snapshot_unmanaged_package_removal';
    await harness.send({
      kind: 'import-tavern-snapshot',
      snapshotId,
      snapshotBytes: await installedPackageTavernSnapshotBytes(
        card,
        fixture,
        snapshotId,
        card.manifest.source.formalName,
        true,
        [0],
        { ledgerBound: false },
      ),
    });

    const actualPlanning = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const actualPlan = actualPlanning.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!actualPlan || actualPlan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected unmanaged package hydration plan');
    }
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: actualPlan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });

    const removing = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    const { plan: removalPlan, state: removed } = await commitProposalReleaseDocuments(
      harness,
      removing,
    );
    expect(removalPlan).toBeNull();
    expect(removed.projection.capabilities.tavernApply).toEqual({
      mode: 'source-target',
    });

    const responses = await harness.createTavernApplyPlan(snapshotId);
    const applyPlan = responses.find(({ type }) => type === 'apply-plan');
    if (applyPlan?.type !== 'apply-plan') {
      throw new TypeError('Expected an unmanaged removal apply plan');
    }
    expect(applyPlan.plan.target.packages).toEqual([]);
    expect(applyPlan.plan.source.packages).toEqual([{
      release: expect.objectContaining({ packageId, version }),
      contentVersion: 1,
      entries: [expect.objectContaining({ entryId, kind: 'regex' })],
    }]);
    expect(applyPlan.plan.evidence).toEqual([
      expect.objectContaining({ packageId, version }),
    ]);
    expect(applyPlan.releaseDocuments).toHaveLength(1);
    expect(applyPlan.releaseDocuments[0]?.bytes).toEqual(
      fixture.releaseDocumentBytes,
    );

    const retryResponses = await harness.createTavernApplyPlan(snapshotId);
    const retryPlan = retryResponses.find(({ type }) => type === 'apply-plan');
    if (retryPlan?.type !== 'apply-plan') {
      throw new TypeError('Expected a retryable unmanaged removal apply plan');
    }
    expect(retryPlan.plan.source).toEqual(applyPlan.plan.source);
    expect(retryPlan.plan.target).toEqual(applyPlan.plan.target);
    expect(retryPlan.plan.evidence).toEqual(applyPlan.plan.evidence);
    expect(retryPlan.releaseDocuments[0]?.bytes).toEqual(
      fixture.releaseDocumentBytes,
    );
  });

  it('issues one-use authenticated ReleaseDocument fetch plans and keeps state on expiry', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const timers = createVirtualTimers();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timers: timers.port,
    });
    await harness.bootstrap();
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });
    const planResponses = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const plan = planResponses.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!plan || plan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected fetch plan');
    }
    expect(plan.resources).toEqual([{
      url: `${contentBaseUrl}packages/${packageRecordId}/releases/${version}`
        + '/release-document.json',
      byteLength: fixture.releaseDocumentBytes.byteLength,
    }]);
    const hydrated = await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    expect(hydrated.at(-1)).toEqual(expect.objectContaining({ kind: 'state' }));

    const replay = await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });
    expect(replay.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ code: 'PACKAGE_SELECTION_INVALID' }),
    }));

    observedAt = Date.parse(expiresAt);
    harness.responses.length = 0;
    timers.advance(SNAPSHOT_LIFETIME_MS);
    const expired = harness.responses.at(-1);
    if (expired?.kind !== 'snapshot-expired') throw new TypeError('Expected expiry');
    expect(expired.state.readOnly).toBe(true);
    expect(expired.state.card).not.toBeNull();
    expect(expired).toMatchObject({
      sessionRevision: harness.currentRevision(),
      actionId: expect.any(String),
    });
    expect(expired.state.projection.graph.verdict).toMatchObject({
      status: 'no-verdict',
      reason: 'snapshot-expired',
    });

    observedAt = Date.parse(createdAt);
    const afterClockRollback = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    expect(afterClockRollback.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ code: 'READ_ONLY' }),
    }));
  });

  it('keeps the expired projection stable when the clock crosses expiry after progress', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse(createdAt);
    let expireAfterProgress = false;
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      onResponse(response) {
        if (expireAfterProgress && response.kind === 'progress') {
          expireAfterProgress = false;
          observedAt = Date.parse(expiresAt);
        }
      },
    });
    await harness.bootstrap();
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });

    expireAfterProgress = true;
    const crossedExpiry = await harness.send({
      kind: 'set-package-intent',
      packageId,
      intent: { operation: 'remove' },
    });
    expect(crossedExpiry).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'snapshot-expired' }),
      expect.objectContaining({
        kind: 'error',
        failure: expect.objectContaining({ code: 'READ_ONLY' }),
      }),
    ]));

    observedAt = Date.parse(createdAt);
    const afterClockRollback = await harness.send({ kind: 'undo' });
    const progress = afterClockRollback.find(({ kind }) => kind === 'progress');
    if (!progress || progress.kind !== 'progress') {
      throw new TypeError('Expected progress');
    }
    expect(progress.state).toMatchObject({
      readOnly: true,
      analysis: { reason: 'snapshot-expired' },
    });
  });

  it('drops stale async imports and invalidates in-flight results at expiry', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const timers = createVirtualTimers();
    let releaseFirst!: () => void;
    const firstBarrier = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let hookCalls = 0;
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timers: timers.port,
      onFirstCardMerge: () => {
        hookCalls += 1;
        return hookCalls === 1 ? firstBarrier : undefined;
      },
    });
    await harness.bootstrap();

    const first = harness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('SLOW'),
    }, 'slow_action');
    await Promise.resolve();
    const second = harness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('FAST'),
    }, 'fast_action');
    await second;
    const committed = finalState(harness.responses);
    expect(committed.card).not.toBeNull();
    releaseFirst();
    await first;
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toHaveLength(1);

    let releaseExpiryAction!: () => void;
    const expiryBarrier = new Promise<void>((resolve) => {
      releaseExpiryAction = resolve;
    });
    const expiryHarness = createHarness({
      fixture,
      now: () => observedAt,
      timers: timers.port,
      onFirstCardMerge: () => expiryBarrier,
    });
    await expiryHarness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    });
    const inFlight = expiryHarness.request({
      kind: 'import-card',
      cardBytes: createCardBytes('EXPIRES'),
    });
    await Promise.resolve();
    observedAt = Date.parse(expiresAt);
    expiryHarness.responses.length = 0;
    timers.advance(SNAPSHOT_LIFETIME_MS);
    releaseExpiryAction();
    await inFlight;
    expect(expiryHarness.responses).toEqual([
      expect.objectContaining({
        kind: 'snapshot-expired',
        state: expect.objectContaining({ card: null, readOnly: true }),
      }),
    ]);
  });

  it('advances the async commit fence for a higher revision with a reused action ID', async () => {
    const fixture = await createSignedFixture();
    let releaseImport!: () => void;
    let markImportEntered!: () => void;
    const importEntered = new Promise<void>((resolve) => {
      markImportEntered = resolve;
    });
    const importBarrier = new Promise<void>((resolve) => {
      releaseImport = resolve;
    });
    const harness = createHarness({
      fixture,
      onFirstCardMerge: () => {
        markImportEntered();
        return importBarrier;
      },
    });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    }, 'bootstrap_once');

    harness.responses.length = 0;
    const slowImport = harness.runtime.handleMessage(
      encodeWorkshopPreviewWorkerRequest({
        kind: 'import-card',
        sessionRevision: 2,
        actionId: 'slow_import',
        cardBytes: createCardBytes('SLOW_REPLAY_FENCE'),
      }),
    );
    await importEntered;
    await harness.runtime.handleMessage(encodeWorkshopPreviewWorkerRequest({
      kind: 'undo',
      sessionRevision: 3,
      actionId: 'bootstrap_once',
    }));
    expect(harness.responses.at(-1)).toEqual(expect.objectContaining({
      kind: 'stale',
      sessionRevision: 3,
      actionId: 'bootstrap_once',
    }));

    releaseImport();
    await slowImport;
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toEqual([]);
  });

  it('preserves the last committed preview when replacement observes expiry first', async () => {
    const fixture = await createSignedFixture();
    let observedAt = Date.parse('2026-07-21T00:00:00.000Z');
    const timers = createVirtualTimers();
    const harness = createHarness({
      fixture,
      now: () => observedAt,
      timers: timers.port,
    });
    await harness.bootstrap();
    await harness.send({ kind: 'import-card', cardBytes: createCardBytes() });
    const planResponses = await harness.send({
      kind: 'prepare-actual-release-documents',
    });
    const plan = planResponses.find(
      ({ kind }) => kind === 'release-document-fetch-plan',
    );
    if (!plan || plan.kind !== 'release-document-fetch-plan') {
      throw new TypeError('Expected fetch plan');
    }
    await harness.send({
      kind: 'complete-actual-release-documents',
      requestId: plan.requestId,
      documents: [{ bytes: fixture.releaseDocumentBytes }],
    });

    observedAt = Date.parse(expiresAt);
    const replacement = await harness.send({
      kind: 'import-card',
      cardBytes: createCardBytes('EXPIRED_REPLACEMENT'),
    });
    const expired = replacement.find(({ kind }) => kind === 'snapshot-expired');
    const progress = replacement.find(({ kind }) => kind === 'progress');
    if (expired?.kind !== 'snapshot-expired' || progress?.kind !== 'progress') {
      throw new TypeError('Expected expiry and progress states');
    }
    expect(expired.state.card).not.toBeNull();
    expect(progress.state.card).toEqual(expired.state.card);
    expect(replacement.at(-1)).toEqual(expect.objectContaining({
      kind: 'error',
      failure: expect.objectContaining({ code: 'READ_ONLY' }),
    }));
  });

  it('rejects replayed revisions and action IDs without repeating side effects', async () => {
    const fixture = await createSignedFixture();
    const harness = createHarness({ fixture });
    await harness.send({
      kind: 'bootstrap-registry',
      descriptorBytes: fixture.descriptorBytes,
      indexBytes: fixture.indexBytes,
    }, 'bootstrap_once');
    const replayRequest = encodeWorkshopPreviewWorkerRequest({
      kind: 'set-package-intent',
      sessionRevision: 2,
      actionId: 'intent_once',
      packageId,
      intent: { operation: 'add-unlocked' },
    });
    harness.responses.length = 0;
    await harness.runtime.handleMessage(replayRequest);
    await harness.runtime.handleMessage(replayRequest);
    expect(harness.responses.filter(({ kind }) => kind === 'state')).toHaveLength(1);
    expect(harness.responses.at(-1)).toEqual(expect.objectContaining({ kind: 'stale' }));

    const reusedActionId = encodeWorkshopPreviewWorkerRequest({
      kind: 'undo',
      sessionRevision: 3,
      actionId: 'intent_once',
    });
    harness.responses.length = 0;
    await harness.runtime.handleMessage(reusedActionId);
    expect(harness.responses).toEqual([
      expect.objectContaining({ kind: 'stale' }),
    ]);
  });
});

beforeEach(() => {
  reportedFailures = [];
  reportedFailureIds = new WeakMap();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
