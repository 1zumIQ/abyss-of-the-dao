import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
} from '@daoyuan/rule-engine/engine';
import { selectedRegistryCardManifest } from '@daoyuan/domain/registry/card-manifest';
import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { releaseOwnedBytes, viewsWholeBuffer } from '@daoyuan/schema/owned-bytes';
import { assertStrictJson, sameParsedJson } from '@daoyuan/schema/canonical-json';

import { workshopTextBaseReleases } from '@daoyuan/domain/entry-patch';
import { registryDocumentBudgetViolation } from '@daoyuan/domain/registry/snapshot-budgets';
import { CryptoOperationError } from '@daoyuan/crypto/errors';

import {
  workshopTavernApplyPlanSchemaV3,
  workshopTavernEvidenceReleaseKeyV1,
  workshopTavernPlanReleaseKeyV1,
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernArtifactTransfersSchemaV1,
  workshopTavernHistoricalDocumentsSchema,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  workshopDymodManifestWireSchema,
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  workshopReleaseDocumentPersistedSchema,
  normalizeWorkshopReleaseDocument,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopDymodManifestWire,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { declareFailures, portStep } from '@daoyuan/effect-kit/ports';
import { readDymodZip } from '../dymod-archive/zip/read';
import {
  WorkshopDymodCryptoError,
  WorkshopDymodVerificationError,
  type WorkshopDymodRejectionReason,
  type WorkshopDymodVerificationStage,
} from './errors';
import {
  archiveFilesRuleset,
  historicalDocumentRuleset,
  manifestSignatureRuleset,
  planInventoryRuleset,
  registryDescriptorRuleset,
  registryMembershipRuleset,
  releaseBytesRuleset,
  releaseIdentityRuleset,
  signedContentsRuleset,
  transferSelectionRuleset,
  type TransportFinding,
} from './rules';
import {
  createPlanSelections,
  createVerifiedRegistryAuthority,
  createVerifiedReleaseInventory,
  verifiedReleaseEntries,
  decodeArchiveContents,
  decodeCanonicalJson,
  decodeRegistryIndex,
  selectRegistryMemberships,
  releaseKey,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodTransportVerifier,
  type WorkshopDymodTransportVerifierOptions,
  type WorkshopDymodVerifiedReleaseMaterial,
  type WorkshopDymodVerifiedTransport,
  type WorkshopTavernVerifiedPlanSelection,
} from './support';

export {
  WorkshopDymodCryptoError,
  WorkshopDymodVerificationError,
  type WorkshopDymodRejectionReason,
  type WorkshopDymodVerificationStage,
} from './errors';
export type {
  WorkshopDymodTransportVerifier,
  WorkshopDymodTransportVerifierOptions,
  WorkshopDymodVerifiedRegistryAuthority,
  WorkshopDymodVerifiedRegistryRelease,
  WorkshopDymodVerifiedReleaseEntry,
  WorkshopDymodVerifiedReleaseMaterial,
  WorkshopDymodVerifiedReleaseReplacement,
  WorkshopDymodVerifiedTransport,
} from './support';

type VerificationFailure = WorkshopDymodVerificationError | WorkshopDymodCryptoError;

/**
 * Runs a ruleset that must find nothing. The first finding is the refusal. A
 * rule that threw could not decide: either the platform's cryptography failed,
 * or the rule has a bug.
 */
function requireRules<Input>(
  ruleset: Ruleset<Input, TransportFinding>,
  input: Input,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Effect.Effect<void, VerificationFailure> {
  return Effect.flatMap(
    portStep(
      () => runRuleset(ruleset, input, { stopOnError: true }),
      (raised) => (raised instanceof RuleExecutionError && raised.cause instanceof CryptoOperationError
        ? new WorkshopDymodCryptoError(stage, raised.cause)
        : undefined),
    ),
    ({ results }) => {
      const refused = results.find(({ findings }) => findings.length > 0);
      return refused === undefined ? Effect.void : Effect.fail(new WorkshopDymodVerificationError(
        refused.findings[0]!.reason,
        { stage, ruleId: refused.ruleId },
      ));
    },
  );
}

/** A synchronous check as one step. It throws its refusal; anything else it throws is a bug. */
function checked<A>(check: () => A): Effect.Effect<A, WorkshopDymodVerificationError> {
  return declareFailures(
    Effect.try({ try: check, catch: (raised) => raised }),
    (raised) => (raised instanceof WorkshopDymodVerificationError ? raised : undefined),
  );
}

/** Decodes an input whose schema or strict-JSON check throws; every throw refuses it. */
function decoded<A>(
  decode: () => A,
  reason: WorkshopDymodRejectionReason,
  stage: WorkshopDymodVerificationStage,
): Effect.Effect<A, WorkshopDymodVerificationError> {
  return Effect.try({ try: decode, catch: (cause) => new WorkshopDymodVerificationError(reason, { stage, cause }) });
}

// The MessagePort gives the host exclusive ownership of complete buffers.
// Move them out of the long-lived frame while each release is verified.
// Borrowed views and shared memory must always get a private snapshot.
function takeBytes(bytes: Uint8Array): Uint8Array {
  return viewsWholeBuffer(bytes)
    ? structuredClone(bytes, { transfer: [bytes.buffer] })
    : Uint8Array.from(bytes);
}

// Bound retention per controller by the source documents it reuses, the
// Registry Index and each release's ReleaseDocument, not their heap
// footprint. The Index every apply reads stays while it fits; a plan with
// several releases keeps each one that fits beside it, so a small release
// does not evict a large one on every installation. The least recently
// verified release leaves first. No input buffer is retained.
const MAX_REUSABLE_DOCUMENT_BYTES = 8 * 1024 * 1024;

type CachedRelease = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  documentByteLength: number;
  manifest: WorkshopDymodManifestWire;
  contentVersion: WorkshopReleaseDocument['contentVersion'];
  material: Omit<WorkshopDymodVerifiedReleaseMaterial, 'release'>;
}>;

type ReleaseCache = {
  releases: Map<string, CachedRelease>;
  index?: DecodedIndex;
  /** Source bytes of the retained Index and releases. */
  documentBytes: number;
};

type DecodedIndex = Readonly<{
  sha256: string;
  byteLength: number;
  index: ReturnType<typeof decodeRegistryIndex>;
  // Each selected CardManifest is parsed once per decoded Index and frozen.
  cards: Map<string, PublishedCardManifest | undefined>;
}>;

/** Evicts the least recently verified releases until `byteLength` more fits. */
function makeRoom(cache: ReleaseCache, byteLength: number): boolean {
  for (const [oldest, cached] of cache.releases) {
    if (cache.documentBytes + byteLength <= MAX_REUSABLE_DOCUMENT_BYTES) break;
    cache.releases.delete(oldest);
    cache.documentBytes -= cached.documentByteLength;
  }
  return cache.documentBytes + byteLength <= MAX_REUSABLE_DOCUMENT_BYTES;
}

function rememberRelease(cache: ReleaseCache, key: string, entry: CachedRelease): void {
  forgetRelease(cache, key);
  if (!makeRoom(cache, entry.documentByteLength)) return;
  cache.releases.set(key, entry);
  cache.documentBytes += entry.documentByteLength;
}

function forgetRelease(cache: ReleaseCache, key: string): void {
  const cached = cache.releases.get(key);
  if (!cached) return;
  cache.releases.delete(key);
  cache.documentBytes -= cached.documentByteLength;
}

const verifiedDocument = Effect.fn('rules.verify-release-document')(function* (
  release: WorkshopDymodVerifiedRegistryRelease, bytes: Uint8Array,
) {
  const document = normalizeWorkshopReleaseDocument(
    yield* checked(() => decodeCanonicalJson(bytes, workshopReleaseDocumentPersistedSchema)),
  );
  yield* requireRules(releaseIdentityRuleset, { document, release });
  return document;
});

// Only the receiving controller reuses the last immutable inventory. Check both
// incoming hashes, current key authority and current plan even on a hit.
// Private byte snapshots are released at their last read, not at the next
// collection, so consecutive installs do not stack them.
const verifyReleaseBytes = Effect.fn('rules.verify-release-bytes')(function* (
  release: WorkshopDymodVerifiedRegistryRelease,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
  selection?: WorkshopTavernVerifiedPlanSelection,
  receiver?: ReleaseCache,
): Effect.fn.Return<WorkshopDymodVerifiedReleaseMaterial, VerificationFailure> {
  const input = receiver ? {
    release: transfer.release,
    releaseDocumentBytes: takeBytes(transfer.releaseDocumentBytes),
    artifactBytes: takeBytes(transfer.artifactBytes),
  } : transfer;
  yield* requireRules(releaseBytesRuleset, { release, transfer: input });
  const key = releaseKey(release);
  const prior = receiver?.releases.get(key);
  if (prior && sameParsedJson(prior.release, release)) {
    releaseOwnedBytes(input.releaseDocumentBytes);
    releaseOwnedBytes(input.artifactBytes);
    // Refresh recency before the checks: a refusal below concerns this plan
    // or key authority, not the immutable material.
    rememberRelease(receiver!, key, prior);
    yield* requireRules(manifestSignatureRuleset, { manifest: prior.manifest, registry });
    if (selection) {
      const { entries, replacements } = prior.material;
      yield* requireRules(planInventoryRuleset, { selection, contentVersion: prior.contentVersion, entries, replacements });
    }
    return Object.freeze({ release, ...prior.material });
  }
  const documentByteLength = input.releaseDocumentBytes.byteLength;
  const document = yield* verifiedDocument(release, input.releaseDocumentBytes);
  if (receiver) releaseOwnedBytes(input.releaseDocumentBytes);

  // Bounded ZIP decoding supplies untrusted bytes. No content interpretation
  // or signed material escapes this stage until its manifest signature passes.
  const artifactBytes = receiver ? input.artifactBytes : Uint8Array.from(input.artifactBytes);
  const archive = yield* readDymodZip(
    artifactBytes,
    (bytes) => checked(() => decodeCanonicalJson(bytes, workshopDymodManifestWireSchema)),
  ).pipe(Effect.mapError((cause) => (
    cause instanceof WorkshopDymodVerificationError ? cause : new WorkshopDymodVerificationError('archive-invalid', { cause })
  )));
  yield* requireRules(manifestSignatureRuleset, {
    manifest: archive.manifest,
    registry,
  });
  yield* requireRules(archiveFilesRuleset, { document, ...archive });
  const contents = yield* checked(() => decodeArchiveContents(archive.manifest, archive.files, document));
  // The archive's file views end here; only decoded contents are read below.
  releaseOwnedBytes(artifactBytes);
  yield* requireRules(signedContentsRuleset, {
    document,
    manifest: archive.manifest,
    ...contents,
  });
  const { entries, replacements } = yield* checked(() => createVerifiedReleaseInventory(document));
  if (selection) {
    yield* requireRules(planInventoryRuleset, { selection, contentVersion: document.contentVersion, entries, replacements });
  }
  if (receiver && documentByteLength <= MAX_REUSABLE_DOCUMENT_BYTES) {
    deepFreeze(document);
    rememberRelease(receiver, key, {
      release: structuredClone(release),
      documentByteLength,
      manifest: archive.manifest,
      contentVersion: document.contentVersion,
      material: { package: document.package, entries, replacements },
    });
  } else if (receiver) forgetRelease(receiver, key);
  return Object.freeze({ release, package: document.package, entries, replacements });
});

function publicKeyRegistry(
  input: unknown,
  stage: WorkshopDymodVerificationStage,
): Effect.Effect<WorkshopDymodPublicKeyRegistryEnvelopeV1, WorkshopDymodVerificationError> {
  return decoded(() => {
    assertStrictJson(input);
    return workshopDymodPublicKeyRegistryEnvelopeSchemaV1.parse(input);
  }, 'key-registry-invalid', stage);
}

/**
 * Verifies one release's ReleaseDocument and signed `.dymod` bytes against the
 * release identity its Registry authority recorded, without an apply plan.
 * The caller vouches for `release`: it must come from the Registry, never
 * from the bytes being verified.
 */
export function verifyWorkshopDymodRelease(
  publicKeyRegistryInput: unknown,
  rawInput: WorkshopTavernArtifactTransferV1,
): Promise<WorkshopDymodVerifiedReleaseMaterial> {
  return runPromise(Effect.gen(function* () {
    const registry = yield* publicKeyRegistry(publicKeyRegistryInput, 'artifacts');
    const transfer = yield* decoded(
      () => workshopTavernArtifactTransferSchemaV1.parse(rawInput), 'input-invalid', 'artifacts',
    );
    return yield* verifyReleaseBytes(transfer.release, transfer, registry);
  }));
}

/**
 * Verifies transport bytes without any Workshop session, Blob, or Tavern API
 * capability. Every apply independently proves its signed RegistrySnapshot;
 * the iframe's generation and Index hash declarations are never accepted as
 * ledger provenance on their own.
 */
export function createWorkshopDymodTransportVerifier(
  publicKeyRegistryInput: unknown,
  options: WorkshopDymodTransportVerifierOptions = {},
): WorkshopDymodTransportVerifier {
  const cache: ReleaseCache = { releases: new Map(), documentBytes: 0 };
  const now = options.now ?? Date.now;
  // Call only after the descriptor rules bind these exact bytes, by length and
  // SHA-256, to the signed descriptor. Decoding is a pure function of those
  // bytes, so the receiving controller reuses its last frozen decode while the
  // Index hash is unchanged. Membership is still selected from it per plan.
  const decodeIndex = (indexBytes: Uint8Array, sha256: string, reuse: boolean): DecodedIndex => {
    if (reuse && cache.index?.sha256 === sha256) return cache.index;
    const decoded = { sha256, byteLength: indexBytes.byteLength, index: decodeRegistryIndex(indexBytes), cards: new Map() };
    if (!reuse) return decoded;
    if (cache.index) cache.documentBytes -= cache.index.byteLength;
    cache.index = undefined;
    if (!makeRoom(cache, decoded.byteLength)) return decoded;
    cache.index = { ...decoded, index: deepFreeze(decoded.index) };
    cache.documentBytes += decoded.byteLength;
    return cache.index;
  };
  type Input = Parameters<WorkshopDymodTransportVerifier['verify']>[0];
  const verify = Effect.fn('rules.verify-dymod-transport')(function* (
    readProof: () => Omit<Input, 'artifacts'>,
    readArtifacts: () => Input['artifacts'],
    ownership?: 'transfer',
  ): Effect.fn.Return<WorkshopDymodVerifiedTransport, VerificationFailure> {
    const { plan, registrySnapshot, historicalDocuments = [] } = yield* decoded(readProof, 'input-invalid', 'registry-snapshot');
    const registry = yield* publicKeyRegistry(publicKeyRegistryInput, 'registry-snapshot');
    const descriptor = yield* checked(() => decodeCanonicalJson(
      registrySnapshot.descriptorBytes,
      registrySnapshotDescriptorWireSchemaV1,
      'registry-snapshot',
    ));
    yield* requireRules(registryDescriptorRuleset, {
      descriptor,
      registry,
      plan,
      transfer: registrySnapshot,
      observedAtEpochMilliseconds: now(),
    }, 'registry-snapshot');
    const { index, cards: indexCards } = yield* checked(
      () => decodeIndex(registrySnapshot.indexBytes, descriptor.indexSha256, ownership === 'transfer'),
    );
    const historyKeys = new Set(historicalDocuments.map(releaseKey));
    const selections = createPlanSelections(plan, historyKeys);
    const { memberships, history } = yield* checked(() => selectRegistryMemberships(
      index, selections, plan.target, historyKeys,
    ));
    if (history.size !== historicalDocuments.length) {
      return yield* Effect.fail(new WorkshopDymodVerificationError('release-not-in-index'));
    }
    yield* requireRules(registryMembershipRuleset, { memberships, evidence: plan.evidence }, 'registry-snapshot');

    const cards = { schemaVersion: index.schemaVersion, cardManifests: index.cardManifests };
    const historicalCard = (version: string) => {
      if (indexCards.has(version)) return indexCards.get(version);
      const card = selectedRegistryCardManifest(cards, version);
      indexCards.set(version, card && deepFreeze(card));
      return card;
    };
    const cardManifest = plan.target.coreVersion === undefined ? undefined : historicalCard(plan.target.coreVersion);

    // This boundary also applies when preservation/removal needs no artifact.
    const artifacts = yield* decoded(readArtifacts, 'input-invalid', 'artifacts');
    yield* requireRules(transferSelectionRuleset, { memberships, artifacts });
    const documentBytes = artifacts.reduce((n, item) => n + item.releaseDocumentBytes.byteLength, 0)
      + historicalDocuments.reduce((n, item) => n + item.bytes.byteLength, 0);
    if (registryDocumentBudgetViolation(artifacts.length + historicalDocuments.length, documentBytes)) {
      return yield* Effect.fail(new WorkshopDymodVerificationError('over-limit'));
    }
    const materials: WorkshopDymodVerifiedReleaseMaterial[] = [];
    for (const artifact of artifacts) {
      const key = releaseKey(artifact.release);
      materials.push(yield* verifyReleaseBytes(
        memberships.get(key)!.release,
        artifact,
        registry,
        selections.get(key),
        ownership === 'transfer' ? cache : undefined,
      ));
    }
    // Only a signed text patch can name a historical owner. Reuse the
    // signed inventory when this version also participates in the plan.
    const baseReleases = new Set(materials.flatMap(({ replacements }) => [...workshopTextBaseReleases(replacements)].map(releaseKey)));
    const historicalEntries = new Map<string, WorkshopDymodVerifiedReleaseMaterial['entries']>();
    for (const { release, entries } of materials) {
      const key = releaseKey(release);
      if (baseReleases.has(key)) historicalEntries.set(key, entries);
    }
    const removalSources = new Map<string, WorkshopDymodVerifiedReleaseMaterial>();
    for (const item of historicalDocuments) {
      const key = releaseKey(item);
      const { release, releaseDocumentByteLength, yanked } = history.get(key)!;
      const selection = selections.get(key)!;
      const evidenceKey = workshopTavernEvidenceReleaseKeyV1(release);
      const removing = yanked && selection.source && !selection.target
        && workshopTavernPlanReleaseKeyV1(selection.source.release) === evidenceKey;
      if (!baseReleases.has(key) && !removing) {
        return yield* Effect.fail(new WorkshopDymodVerificationError('historical-document-unused'));
      }
      if (item.bytes.byteLength !== releaseDocumentByteLength) {
        return yield* Effect.fail(new WorkshopDymodVerificationError('byte-length-mismatch'));
      }
      const bytes = ownership === 'transfer' ? takeBytes(item.bytes) : Uint8Array.from(item.bytes);
      yield* requireRules(historicalDocumentRuleset, { release, transfer: { releaseDocumentBytes: bytes } });
      const document = yield* verifiedDocument(release, bytes);
      releaseOwnedBytes(bytes);
      if (removing) {
        const inventory = yield* checked(() => createVerifiedReleaseInventory(document));
        yield* requireRules(planInventoryRuleset, { selection, contentVersion: document.contentVersion, ...inventory });
        removalSources.set(evidenceKey, { release, package: document.package, ...inventory });
      }
      if (baseReleases.has(key)) historicalEntries.set(key, yield* checked(() => verifiedReleaseEntries(document)));
    }
    return Object.freeze({
      ...(cardManifest && { cardManifest }),
      historicalCard,
      ...(removalSources.size && { removalSources }),
      ...(historicalEntries.size && { historicalEntries }),
      registry: createVerifiedRegistryAuthority(descriptor, plan.evidence, memberships),
      materials: Object.freeze(materials),
    });
  });
  return Object.freeze({
    verify(input) {
      return runPromise(verify(() => ({
        plan: workshopTavernApplyPlanSchemaV3.parse(input.plan),
        registrySnapshot: workshopTavernRegistrySnapshotTransferSchemaV1.parse(input.registrySnapshot),
        historicalDocuments: workshopTavernHistoricalDocumentsSchema.optional().parse(input.historicalDocuments),
      }), () => workshopTavernArtifactTransfersSchemaV1.parse(input.artifacts)));
    },
    verifyDecoded(input, ownership) {
      return verify(() => input, () => input.artifacts, ownership);
    },
  });
}
