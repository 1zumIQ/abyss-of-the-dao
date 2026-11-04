import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
} from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { CryptoOperationError } from '@daoyuan/crypto/errors';

import {
  workshopTavernApplyPlanSchemaV2,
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
  decodeArchiveContents,
  decodeCanonicalJson,
  decodeRegistryIndex,
  decodeRegistryPackages,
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

async function requireRules<Input>(
  ruleset: Ruleset<Input, TransportFinding>,
  input: Input,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Promise<void> {
  const result = await runRuleset(ruleset, input, { stopOnError: true });
  if (result.summary.gate === 'blocked') {
    throw workshopDymodVerificationFailure(undefined, stage);
  }
}

/**
 * The signed-release steps shared by every verifier: the bytes against their
 * recorded Registry identity, the manifest signature, the archive files and
 * the signed contents. It returns the decoded document for caller rules.
 */
async function verifyReleaseBytes(
  membership: RegistryReleaseMembership,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<Readonly<{
  document: WorkshopReleaseDocument;
  material: WorkshopDymodVerifiedReleaseMaterial;
}>> {
  await requireRules(releaseBytesRuleset, { membership, transfer });
  const document = normalizeWorkshopReleaseDocument(decodeCanonicalJson(
    transfer.releaseDocumentBytes,
    workshopReleaseDocumentPersistedSchema,
  ));
  await requireRules(releaseIdentityRuleset, { document, membership });

  // Bounded ZIP decoding supplies untrusted bytes. No content interpretation
  // or signed material escapes this stage until its manifest signature passes.
  const archive = await readArchive(transfer.artifactBytes);
  await requireRules(manifestSignatureRuleset, {
    manifest: archive.manifest,
    registry,
  });
  await requireRules(archiveFilesRuleset, { document, ...archive });
  const contents = decodeArchiveContents(archive.manifest, archive.files);
  await requireRules(signedContentsRuleset, {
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
    }),
  });
}

async function verifyArtifact(
  selection: WorkshopTavernVerifiedPlanSelection,
  membership: RegistryReleaseMembership,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<WorkshopDymodVerifiedReleaseMaterial> {
  const { document, material } = await verifyReleaseBytes(membership, transfer, registry);
  await requireRules(planInventoryRuleset, { selection, document });
  return material;
}

function parsePublicKeyRegistry(input: unknown): WorkshopDymodPublicKeyRegistryEnvelopeV1 {
  requireCanonicalJson(input);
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
export async function verifyWorkshopDymodRelease(
  publicKeyRegistryInput: unknown,
  rawInput: WorkshopTavernArtifactTransferV1,
): Promise<WorkshopDymodVerifiedReleaseMaterial> {
  try {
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
    return (await verifyReleaseBytes(membership, transfer, registry)).material;
  } catch (error) {
    throw verificationFailure(error, 'artifacts');
  }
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
  return Object.freeze({
    async verify(rawInput) {
      let stage: WorkshopDymodVerificationStage = 'registry-snapshot';
      try {
        const plan = workshopTavernApplyPlanSchemaV2.parse(rawInput.plan);
        const registrySnapshot =
          workshopTavernRegistrySnapshotTransferSchemaV1.parse(
            rawInput.registrySnapshot,
          );
        const registry = parsePublicKeyRegistry(publicKeyRegistryInput);
        const descriptor = decodeCanonicalJson(
          registrySnapshot.descriptorBytes,
          registrySnapshotDescriptorWireSchemaV1,
          stage,
        );
        await requireRules(registryDescriptorRuleset, {
          descriptor,
          registry,
          plan,
          transfer: registrySnapshot,
          observedAtEpochMilliseconds: now(),
        }, stage);
        const index = decodeRegistryIndex(registrySnapshot.indexBytes);
        await requireRules(registryIndexRuleset, index, stage);
        const packages = decodeRegistryPackages(index);
        const memberships = indexMemberships(packages);
        await requireRules(registryMembershipRuleset, {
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
        const artifacts = workshopTavernArtifactTransfersSchemaV1.parse(
          rawInput.artifacts,
        );
        const selections = createPlanSelections(plan);
        await requireRules(transferSelectionRuleset, {
          plan,
          selections,
          memberships: verifiedRegistry.memberships,
          artifacts,
        });
        const materials: WorkshopDymodVerifiedReleaseMaterial[] = [];
        for (const artifact of artifacts) {
          const key = releaseKey(artifact.release);
          materials.push(await verifyArtifact(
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
      } catch (error) {
        throw verificationFailure(error, stage);
      }
    },
  });
}
