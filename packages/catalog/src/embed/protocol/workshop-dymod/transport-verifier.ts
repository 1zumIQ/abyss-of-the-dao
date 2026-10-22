import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
} from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import { WorkshopCryptoError } from '../workshop-crypto';

import {
  workshopTavernApplyPlanSchemaV1,
  workshopTavernArtifactTransfersSchemaV1,
  workshopTavernRegistrySnapshotTransferSchemaV1,
  type WorkshopTavernArtifactTransferV1,
} from '../workshop-tavern/contracts';
import { registrySnapshotDescriptorWireSchemaV1 } from '../workshop-registry-authority';
import {
  workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  workshopReleaseDocumentPersistedSchema,
  normalizeWorkshopReleaseDocument,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
} from './contracts';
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
} from './transport-rules';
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
} from './transport-rules-support';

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
} from './transport-rules-support';

/** Local failure context; never serialized into a Tavern message. */
export class WorkshopDymodCryptoError extends WorkshopCryptoError {
  constructor(
    readonly stage: WorkshopDymodVerificationStage,
    cause: WorkshopCryptoError,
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

async function verifyArtifact(
  selection: WorkshopTavernVerifiedPlanSelection,
  membership: RegistryReleaseMembership,
  transfer: WorkshopTavernArtifactTransferV1,
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1,
): Promise<WorkshopDymodVerifiedReleaseMaterial> {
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
  await requireRules(planInventoryRuleset, { selection, document });
  return Object.freeze({
    release: membership.release,
    package: document.package,
    entries: createVerifiedReleaseEntries(document),
  });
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
        const plan = workshopTavernApplyPlanSchemaV1.parse(rawInput.plan);
        const registrySnapshot =
          workshopTavernRegistrySnapshotTransferSchemaV1.parse(
            rawInput.registrySnapshot,
          );
        requireCanonicalJson(publicKeyRegistryInput);
        const registry = workshopDymodPublicKeyRegistryEnvelopeSchemaV1.parse(
          publicKeyRegistryInput,
        );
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
        const cause = error instanceof RuleExecutionError ? error.cause : error;
        if (cause instanceof WorkshopCryptoError) {
          // eslint-disable-next-line daoyuan-errors/caught-error-cause -- The unwrapped crypto failure is the cause; its rule-execution wrapper adds nothing.
          throw new WorkshopDymodCryptoError(stage, cause);
        }
        if (cause instanceof WorkshopDymodVerificationError) throw cause;
        throw workshopDymodVerificationFailure(error, stage);
      }
    },
  });
}
