import { injectionId } from '@daoyuan/content/workshop-identity';
import { matchesPublishedInjection } from '@daoyuan/domain/resolution/historical-relations';
import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
} from '@daoyuan/rule-engine/engine';
import { selectedRegistryCardManifest } from '@daoyuan/domain/registry/card-manifest';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { releaseOwnedBytes, viewsWholeBuffer } from '@daoyuan/schema/owned-bytes';
import { assertStrictJson, sameParsedJson } from '@daoyuan/schema/canonical-json';

import { workshopTextBaseReleases } from '@daoyuan/domain/entry-patch';
import { registryDocumentBudgetViolation } from '@daoyuan/domain/registry/snapshot-budgets';
import { CryptoOperationError } from '@daoyuan/crypto/errors';

import {
  workshopTavernApplyPlanSchemaV3,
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
import { portStep } from '@daoyuan/effect-kit/ports';
import { readDymodZip } from '../dymod-archive/zip/read';
import {
  WorkshopDymodVerificationError,
  workshopDymodVerificationFailure,
  type WorkshopDymodVerificationStage,
} from './errors';
import {
  archiveFilesRuleset,
  manifestSignatureRuleset,
  matchesReleaseDocumentBytes,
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
  type WorkshopTavernVerifiedPlanSelection,
} from './support';

export {
  WorkshopDymodVerificationError,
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

/** Local failure context; never serialized into a Tavern message. */
export class WorkshopDymodCryptoError extends CryptoOperationError {
  constructor(
    readonly stage: WorkshopDymodVerificationStage,
    cause: CryptoOperationError,
  ) {
    super(cause.reason, cause.algorithm, cause.operation, { cause });
    this.name = 'WorkshopDymodCryptoError';
  }
}

function requireRules<Input>(
  ruleset: Ruleset<Input, TransportFinding>,
  input: Input,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Effect.Effect<void, unknown> {
  return Effect.flatMap(
    portStep(() => runRuleset(ruleset, input, { stopOnError: true })),
    (result) => (result.summary.gate === 'blocked'
      ? Effect.fail(workshopDymodVerificationFailure(undefined, stage))
      : Effect.void),
  );
}

// The MessagePort gives the host exclusive ownership of complete buffers.
// Move them out of the long-lived frame while each release is verified.
// Borrowed views and shared memory must always get a private snapshot.
function takeBytes(bytes: Uint8Array): Uint8Array {
  return viewsWholeBuffer(bytes)
    ? structuredClone(bytes, { transfer: [bytes.buffer] })
    : Uint8Array.from(bytes);
}

// Limit retention to one release per controller. The byte budget refers to the
// source document, not its heap footprint. Neither input buffer is retained.
const MAX_REUSABLE_DOCUMENT_BYTES = 8 * 1024 * 1024;

type ReleaseCache = {
  last?: {
    release: WorkshopDymodVerifiedRegistryRelease;
    manifest: WorkshopDymodManifestWire;
    contentVersion: WorkshopReleaseDocument['contentVersion'];
    material: Omit<WorkshopDymodVerifiedReleaseMaterial, 'release'>;
  };
};

const verifiedDocument = Effect.fn('rules.verify-release-document')(function* (
  release: WorkshopDymodVerifiedRegistryRelease, bytes: Uint8Array,
) {
  const document = normalizeWorkshopReleaseDocument(decodeCanonicalJson(bytes, workshopReleaseDocumentPersistedSchema));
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
): Effect.fn.Return<WorkshopDymodVerifiedReleaseMaterial, unknown> {
  const input = receiver ? {
    release: transfer.release,
    releaseDocumentBytes: takeBytes(transfer.releaseDocumentBytes),
    artifactBytes: takeBytes(transfer.artifactBytes),
  } : transfer;
  yield* requireRules(releaseBytesRuleset, { release, transfer: input });
  const prior = receiver?.last;
  if (prior && sameParsedJson(prior.release, release)) {
    releaseOwnedBytes(input.releaseDocumentBytes);
    releaseOwnedBytes(input.artifactBytes);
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
    (bytes) => decodeCanonicalJson(bytes, workshopDymodManifestWireSchema),
  );
  yield* requireRules(manifestSignatureRuleset, {
    manifest: archive.manifest,
    registry,
  });
  yield* requireRules(archiveFilesRuleset, { document, ...archive });
  const contents = decodeArchiveContents(archive.manifest, archive.files, document);
  // The archive's file views end here; only decoded contents are read below.
  releaseOwnedBytes(artifactBytes);
  yield* requireRules(signedContentsRuleset, {
    document,
    manifest: archive.manifest,
    ...contents,
  });
  const { entries, replacements } = createVerifiedReleaseInventory(document);
  if (selection) {
    yield* requireRules(planInventoryRuleset, { selection, contentVersion: document.contentVersion, entries, replacements });
  }
  if (receiver && documentByteLength <= MAX_REUSABLE_DOCUMENT_BYTES) {
    deepFreeze(document);
    receiver.last = {
      release: structuredClone(release),
      manifest: archive.manifest,
      contentVersion: document.contentVersion,
      material: { package: document.package, entries, replacements },
    };
  }
  return Object.freeze({ release, package: document.package, entries, replacements });
});

function parsePublicKeyRegistry(input: unknown): WorkshopDymodPublicKeyRegistryEnvelopeV1 {
  assertStrictJson(input);
  return workshopDymodPublicKeyRegistryEnvelopeSchemaV1.parse(input);
}

function verificationFailure(error: unknown, stage: WorkshopDymodVerificationStage): Error {
  const cause = error instanceof RuleExecutionError ? error.cause : error;
  if (cause instanceof CryptoOperationError) {
    return new WorkshopDymodCryptoError(stage, cause);
  }
  if (cause instanceof WorkshopDymodVerificationError) return cause;
  return workshopDymodVerificationFailure(error, stage);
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
    const registry = parsePublicKeyRegistry(publicKeyRegistryInput);
    const transfer = workshopTavernArtifactTransferSchemaV1.parse(rawInput);
    return yield* verifyReleaseBytes(transfer.release, transfer, registry);
  }).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => verificationFailure(error, 'artifacts')),
  ));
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
  const cache: ReleaseCache = {};
  const now = options.now ?? Date.now;
  type Input = Parameters<WorkshopDymodTransportVerifier['verify']>[0];
  const verify = (
    readProof: () => Omit<Input, 'artifacts'>,
    readArtifacts: () => Input['artifacts'],
    ownership?: 'transfer',
  ) => Effect.suspend(() => {
    let stage: WorkshopDymodVerificationStage = 'registry-snapshot';
    return Effect.gen(function* () {
      const { plan, registrySnapshot, historicalDocuments = [] } = readProof();
      const registry = parsePublicKeyRegistry(publicKeyRegistryInput);
      const descriptor = decodeCanonicalJson(
        registrySnapshot.descriptorBytes,
        registrySnapshotDescriptorWireSchemaV1,
        stage,
      );
      yield* requireRules(registryDescriptorRuleset, {
        descriptor,
        registry,
        plan,
        transfer: registrySnapshot,
        observedAtEpochMilliseconds: now(),
      }, stage);
      const index = decodeRegistryIndex(registrySnapshot.indexBytes);
      const legacy = plan.source.packages.find(pkg => pkg.release.packageId === injectionId);
      if (legacy && plan.target.installedBuiltinDlcs?.includes(injectionId)
        && (legacy.entries.length
          || plan.source.installedBuiltinDlcs?.includes(injectionId)
          || !matchesPublishedInjection(legacy.release.version, legacy.release.artifactSha256))) {
        throw workshopDymodVerificationFailure();
      }
      const selections = createPlanSelections(plan);
      const { memberships, history } = selectRegistryMemberships(
        index, selections, plan.target, new Set(historicalDocuments.map(releaseKey)), descriptor.trustDomain,
      );
      if (history.size !== historicalDocuments.length) throw workshopDymodVerificationFailure();
      yield* requireRules(registryMembershipRuleset, { memberships, evidence: plan.evidence }, stage);

      const cards = { schemaVersion: index.schemaVersion, cardManifests: index.cardManifests };
      const historicalCard = (version: string) => selectedRegistryCardManifest(cards, version);
      const cardManifest = plan.target.coreVersion === undefined ? undefined : historicalCard(plan.target.coreVersion);

      // This boundary also applies when preservation/removal needs no artifact.
      stage = 'artifacts';
      const artifacts = readArtifacts();
      yield* requireRules(transferSelectionRuleset, { memberships, artifacts });
      const documentBytes = artifacts.reduce((n, item) => n + item.releaseDocumentBytes.byteLength, 0)
        + historicalDocuments.reduce((n, item) => n + item.bytes.byteLength, 0);
      if (registryDocumentBudgetViolation(artifacts.length + historicalDocuments.length, documentBytes)) {
        throw workshopDymodVerificationFailure();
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
      for (const item of historicalDocuments) {
        const key = releaseKey(item);
        const { release, releaseDocumentByteLength } = history.get(key)!;
        if (!baseReleases.has(key) || item.bytes.byteLength !== releaseDocumentByteLength) throw workshopDymodVerificationFailure();
        const bytes = ownership === 'transfer' ? takeBytes(item.bytes) : Uint8Array.from(item.bytes);
        if (!(yield* matchesReleaseDocumentBytes(bytes, release))) throw workshopDymodVerificationFailure();
        const document = yield* verifiedDocument(release, bytes);
        releaseOwnedBytes(bytes);
        historicalEntries.set(key, verifiedReleaseEntries(document));
      }
      return Object.freeze({
        ...(cardManifest && { cardManifest }),
        historicalCard,
        ...(historicalEntries.size && { historicalEntries }),
        registry: createVerifiedRegistryAuthority(descriptor, plan.evidence, memberships),
        materials: Object.freeze(materials),
      });
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => verificationFailure(error, stage)),
    );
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
