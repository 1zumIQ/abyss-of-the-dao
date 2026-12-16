import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
} from '@daoyuan/rule-engine/engine';
import { assertStrictJson } from '@daoyuan/schema/canonical-json';

import { CryptoOperationError } from '@daoyuan/crypto/errors';

import {
  workshopTavernApplyPlanSchemaV3,
  workshopTavernArtifactTransferSchemaV1,
  workshopTavernArtifactTransfersSchemaV1,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  workshopReleaseDocumentPersistedSchema,
  normalizeWorkshopReleaseDocument,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  WorkshopDymodVerificationError,
  workshopDymodVerificationFailure,
  type WorkshopDymodVerificationStage,
} from './errors';
import {
  archiveFilesRuleset,
  manifestSignatureRuleset,
  planInventoryRuleset,
  registryDescriptorRuleset,
  registryIndexRuleset,
  registryMembershipRuleset,
  releaseBytesRuleset,
  releaseIdentityRuleset,
  signedContentsRuleset,
  transferSelectionRuleset,
  type TransportFinding,
} from './rules';
import {
  createPlanSelections,
  createVerifiedRegistrySnapshot,
  createVerifiedReleaseEntries,
  createVerifiedReleaseReplacements,
  decodeArchiveContents,
  decodeCanonicalJson,
  decodeRegistryIndex,
  decodeRegistryPackages,
  verifyReplacementOrder,
  indexMemberships,
  readArchive,
  releaseKey,
  type RegistryReleaseMembership,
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

/**
 * The signed-release steps shared by every verifier: the bytes against their
 * recorded Registry identity, the manifest signature, the archive files and
 * the signed contents. It returns the decoded document for caller rules.
 */
const verifyReleaseBytes = Effect.fn('rules.verify-release-bytes')(function* (
  membership: RegistryReleaseMembership,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Effect.fn.Return<Readonly<{
  document: WorkshopReleaseDocument;
  material: WorkshopDymodVerifiedReleaseMaterial;
}>, unknown> {
  yield* requireRules(releaseBytesRuleset, { membership, transfer });
  const document = normalizeWorkshopReleaseDocument(decodeCanonicalJson(
    transfer.releaseDocumentBytes,
    workshopReleaseDocumentPersistedSchema,
  ));
  yield* requireRules(releaseIdentityRuleset, { document, membership });

  // Bounded ZIP decoding supplies untrusted bytes. No content interpretation
  // or signed material escapes this stage until its manifest signature passes.
  const archive = yield* portStep(() => readArchive(transfer.artifactBytes));
  yield* requireRules(manifestSignatureRuleset, {
    manifest: archive.manifest,
    registry,
  });
  yield* requireRules(archiveFilesRuleset, { document, ...archive });
  const contents = decodeArchiveContents(archive.manifest, archive.files);
  yield* requireRules(signedContentsRuleset, {
    document,
    manifest: archive.manifest,
    ...contents,
  });
  return Object.freeze({
    document,
    material: Object.freeze({
      release: membership.release,
      package: document.package,
      entries: createVerifiedReleaseEntries(document),
      replacements: createVerifiedReleaseReplacements(document),
    }),
  });
});

const verifyArtifact = Effect.fn('rules.verify-artifact')(function* (
  selection: WorkshopTavernVerifiedPlanSelection,
  membership: RegistryReleaseMembership,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Effect.fn.Return<WorkshopDymodVerifiedReleaseMaterial, unknown> {
  const { document, material } = yield* verifyReleaseBytes(membership, transfer, registry);
  yield* requireRules(planInventoryRuleset, { selection, document });
  return material;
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
    const membership: RegistryReleaseMembership = Object.freeze({
      release: transfer.release,
      releaseDocument: Object.freeze({
        sha256: transfer.release.releaseDocumentSha256,
        byteLength: transfer.releaseDocumentBytes.byteLength,
        mediaType: 'application/json' as const,
      }),
    });
    return (yield* verifyReleaseBytes(membership, transfer, registry)).material;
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
  const now = options.now ?? Date.now;
  type Input = Parameters<WorkshopDymodTransportVerifier['verify']>[0];
  const verify = (
    readProof: () => Pick<Input, 'plan' | 'registrySnapshot'>,
    readArtifacts: () => Input['artifacts'],
  ) => Effect.suspend(() => {
    let stage: WorkshopDymodVerificationStage = 'registry-snapshot';
    return Effect.gen(function* () {
      const { plan, registrySnapshot } = readProof();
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
      yield* requireRules(registryIndexRuleset, index, stage);
      const packages = decodeRegistryPackages(index);
      verifyReplacementOrder(plan.target, packages);
      const memberships = indexMemberships(packages);
      yield* requireRules(registryMembershipRuleset, {
        packages,
        memberships,
        evidence: plan.evidence,
      }, stage);
      const verifiedRegistry = createVerifiedRegistrySnapshot(
        descriptor,
        plan.evidence,
        memberships,
      );

      // This boundary also applies when preservation/removal needs no artifact.
      stage = 'artifacts';
      const artifacts = readArtifacts();
      const selections = createPlanSelections(plan);
      yield* requireRules(transferSelectionRuleset, {
        plan,
        selections,
        memberships: verifiedRegistry.memberships,
        artifacts,
      });
      const materials: WorkshopDymodVerifiedReleaseMaterial[] = [];
      for (const artifact of artifacts) {
        const key = releaseKey(artifact.release);
        materials.push(yield* verifyArtifact(
          selections.get(key)!,
          verifiedRegistry.memberships.get(key)!,
          artifact,
          registry,
        ));
      }
      return Object.freeze({
        registry: verifiedRegistry.authority,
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
      }), () => workshopTavernArtifactTransfersSchemaV1.parse(input.artifacts)));
    },
    verifyDecoded(input) {
      return verify(() => input, () => input.artifacts);
    },
  });
}
