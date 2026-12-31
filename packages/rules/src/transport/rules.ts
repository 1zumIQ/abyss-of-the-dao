import { workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import { isDerivedWorkshopPackageIdentity } from '@daoyuan/content/workshop-identity';
import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { encodeCanonicalJsonBytes, safeCanonicalJsonEquals, sameParsedJson } from '@daoyuan/schema/canonical-json';
import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';

import {
  isWorkshopTavernEntryInventoryExactV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import { createRegistrySnapshotProtectedMessageV1 } from '@daoyuan/domain/registry/authority';
import {
  WORKSHOP_DYMOD_LIMITS,
  workshopDymodProtectedSignatureValue,
  type WorkshopDymodManifestWire,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import { normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import {
  isWorkshopReplacementEntry,
  workshopEntriesById,
  workshopEntryLocalId,
} from '@daoyuan/domain/entry-content/facts';
import { workshopReleaseResourceIssue } from '@daoyuan/domain/dymod/resource-inspector';
import type { decodeArchiveContents } from './support';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { DymodArchiveContentFile } from '../dymod-archive/zip/read';
import type { WorkshopDymodRejectionReason } from './errors';
import {
  releaseKey,
  type RegistryDescriptor,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodVerifiedReleaseEntry,
  type WorkshopDymodVerifiedReleaseReplacement,
  type RegistryReleaseMembership,
  type WorkshopTavernVerifiedPlanSelection,
} from './support';


export type TransportFinding = Readonly<{ reason: WorkshopDymodRejectionReason }>;

function rejected(reason: WorkshopDymodRejectionReason): readonly TransportFinding[] {
  return [{ reason }];
}

/** Whether a trusted key signed these bytes; a key or signature that is not canonical base64url refuses them. */
const signatureFindings = Effect.fn('rules.verify-signature')(function* (
  publicKey: string,
  signature: string,
  protectedBytes: Uint8Array,
): Effect.fn.Return<readonly TransportFinding[], unknown> {
  const publicKeyBytes = decodeCanonicalBase64Url(publicKey);
  const signatureBytes = decodeCanonicalBase64Url(signature);
  if (publicKeyBytes === null || signatureBytes === null) return rejected('signature-malformed');
  return (yield* portStep(() => verifyEd25519Signature({ publicKeyBytes, signatureBytes, protectedBytes })))
    ? []
    : rejected('signature-mismatch');
});

type RegistryDescriptorInput = Readonly<{
  descriptor: RegistryDescriptor;
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1;
  plan: WorkshopTavernApplyPlan;
  transfer: WorkshopTavernRegistrySnapshotTransferV1;
  observedAtEpochMilliseconds: number;
}>;

const registryDescriptorSignatureRule = defineRule<
  RegistryDescriptorInput,
  TransportFinding
>({
  ruleId: 'installation.registry.descriptor-signature',
  ruleVersion: '1',
  target: 'Registry snapshot descriptor',
  evaluate({ descriptor, registry }) {
    return runPromise(Effect.gen(function* () {
      if (registry.data.trustDomain !== descriptor.trustDomain) return rejected('trust-domain-mismatch');
      const trusted = registry.data.keys[descriptor.signature.keyId];
      if (!trusted) return rejected('signing-key-unknown');
      return yield* signatureFindings(
        trusted.value,
        descriptor.signature.value,
        encodeCanonicalJsonBytes(createRegistrySnapshotProtectedMessageV1(descriptor)),
      );
    }));
  },
});

const registrySnapshotIdentityRule = defineRule<
  RegistryDescriptorInput,
  TransportFinding
>({
  ruleId: 'installation.registry.snapshot-identity',
  ruleVersion: '1',
  target: 'Registry snapshot identity and validity',
  evaluate({ descriptor, plan, transfer, observedAtEpochMilliseconds }) {
    return runPromise(Effect.gen(function* () {
      if (
        !Number.isSafeInteger(observedAtEpochMilliseconds)
        || observedAtEpochMilliseconds < Date.parse(descriptor.createdAt)
        || observedAtEpochMilliseconds >= Date.parse(descriptor.expiresAt)
      ) return rejected('snapshot-outside-validity');
      if (!safeCanonicalJsonEquals(plan.registry, {
        trustDomain: descriptor.trustDomain,
        generation: descriptor.generation,
        indexSha256: descriptor.indexSha256,
      })) return rejected('snapshot-identity-mismatch');
      if (transfer.indexBytes.byteLength !== descriptor.indexByteLength) return rejected('byte-length-mismatch');
      return (yield* portStep(() => digestSha256Hex(transfer.indexBytes))) === descriptor.indexSha256
        ? []
        : rejected('digest-mismatch');
    }));
  },
});

export const registryDescriptorRuleset = defineRuleset({
  rulesetVersion: 'installation-registry-descriptor-v1',
  rules: [
    { definition: registryDescriptorSignatureRule, severity: 'error' },
    { definition: registrySnapshotIdentityRule, severity: 'error' },
  ],
});

const registryMembershipRule = defineRule<Readonly<{
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
  evidence: WorkshopTavernApplyPlan['evidence'];
}>, TransportFinding>({
  ruleId: 'installation.registry.index-membership',
  ruleVersion: '1',
  target: 'Selected releases in signed Registry Index',
  evaluate({ memberships, evidence }) {
    for (const release of evidence) {
      const membership = memberships.get(releaseKey(release));
      if (!membership) return rejected('release-not-in-index');
      if (!safeCanonicalJsonEquals(release, membership.release)) return rejected('release-identity-mismatch');
    }
    return [];
  },
});

export const registryMembershipRuleset = defineRuleset({
  rulesetVersion: 'installation-registry-membership-v1',
  rules: [{ definition: registryMembershipRule, severity: 'error' }],
});

type ArtifactTransfer = WorkshopTavernArtifactTransferV1;

const transferSelectionRule = defineRule<Readonly<{
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
  artifacts: readonly ArtifactTransfer[];
}>, TransportFinding>({
  ruleId: 'installation.transport.selection',
  ruleVersion: '1',
  target: 'Complete transport selection',
  evaluate({ memberships, artifacts }) {
    if (artifacts.length !== memberships.size) return rejected('transfer-count-mismatch');
    const artifactHashes = new Set<string>();
    for (const transfer of artifacts) {
      const key = releaseKey(transfer.release);
      const membership = memberships.get(key);
      if (!membership) return rejected('release-not-in-index');
      if (artifactHashes.has(transfer.release.artifact.sha256)) return rejected('transfer-duplicated');
      // Reject oversized borrowed views before allocating any private snapshot.
      if (
        transfer.artifactBytes.byteLength !== membership.release.artifact.byteLength
        || transfer.releaseDocumentBytes.byteLength !== membership.releaseDocumentByteLength
      ) return rejected('byte-length-mismatch');
      if (transfer.artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes) return rejected('over-limit');
      if (!safeCanonicalJsonEquals(transfer.release, membership.release)) return rejected('release-identity-mismatch');
      artifactHashes.add(transfer.release.artifact.sha256);
    }
    return [];
  },
});

export const transferSelectionRuleset = defineRuleset({
  rulesetVersion: 'installation-transport-selection-v1',
  rules: [{ definition: transferSelectionRule, severity: 'error' }],
});

const releaseDocumentRule = defineRule<Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  transfer: Pick<ArtifactTransfer, 'releaseDocumentBytes'>;
}>, TransportFinding>({
  ruleId: 'installation.transport.release-document-bytes',
  ruleVersion: '1',
  target: 'ReleaseDocument bytes',
  evaluate({ release, transfer: { releaseDocumentBytes } }) {
    return runPromise(Effect.gen(function* () {
      if (releaseDocumentBytes.byteLength > WORKSHOP_DYMOD_LIMITS.releaseDocumentBytes) return rejected('over-limit');
      return (yield* portStep(() => digestSha256Hex(releaseDocumentBytes))) === release.releaseDocumentSha256
        ? []
        : rejected('digest-mismatch');
    }));
  },
});

/** A historical document travels without its artifact. */
export const historicalDocumentRuleset = defineRuleset({
  rulesetVersion: 'installation-historical-document-v1',
  rules: [{ definition: releaseDocumentRule, severity: 'error' }],
});

const artifactBytesRule = defineRule<Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  transfer: ArtifactTransfer;
}>, TransportFinding>({
  ruleId: 'installation.transport.artifact-bytes',
  ruleVersion: '1',
  target: 'Selected artifact bytes',
  evaluate({ release, transfer: { artifactBytes } }) {
    return runPromise(Effect.gen(function* () {
      if (artifactBytes.byteLength !== release.artifact.byteLength) return rejected('byte-length-mismatch');
      if (artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes) return rejected('over-limit');
      return (yield* portStep(() => digestSha256Hex(artifactBytes))) === release.artifact.sha256
        ? []
        : rejected('digest-mismatch');
    }));
  },
});

export const releaseBytesRuleset = defineRuleset({
  rulesetVersion: 'installation-release-bytes-v1',
  rules: [
    { definition: artifactBytesRule, severity: 'error' },
    { definition: releaseDocumentRule, severity: 'error' },
  ],
});

const releaseIdentityRule = defineRule<Readonly<{
  document: WorkshopReleaseDocument;
  release: WorkshopDymodVerifiedRegistryRelease;
}>, TransportFinding>({
  ruleId: 'installation.transport.release-identity',
  ruleVersion: '1',
  target: 'Decoded ReleaseDocument identity',
  evaluate({ document, release }) {
    return (
      document.package.id !== release.packageId
      || document.package.version !== release.version
      || !safeCanonicalJsonEquals(document.artifact, release.artifact)
    ) ? rejected('release-identity-mismatch') : [];
  },
});

export const releaseIdentityRuleset = defineRuleset({
  rulesetVersion: 'installation-release-identity-v1',
  rules: [{ definition: releaseIdentityRule, severity: 'error' }],
});

const manifestSignatureRule = defineRule<Readonly<{
  manifest: WorkshopDymodManifestWire;
  registry: WorkshopDymodPublicKeyRegistryEnvelopeV1;
}>, TransportFinding>({
  ruleId: 'installation.archive.manifest-signature',
  ruleVersion: '1',
  target: 'Archive manifest protected signature',
  evaluate({ manifest, registry }) {
    return runPromise(Effect.gen(function* () {
      const trusted = registry.data.keys[manifest.signature.keyId];
      if (!trusted) return rejected('signing-key-unknown');
      return yield* signatureFindings(
        trusted.value,
        manifest.signature.value,
        encodeCanonicalJsonBytes(workshopDymodProtectedSignatureValue(manifest, manifest.signature.keyId)),
      );
    }));
  },
});

export const manifestSignatureRuleset = defineRuleset({
  rulesetVersion: 'installation-manifest-signature-v1',
  rules: [{ definition: manifestSignatureRule, severity: 'error' }],
});

type ArchiveFilesInput = Readonly<{
  document: WorkshopReleaseDocument;
  manifest: WorkshopDymodManifestWire;
  files: readonly DymodArchiveContentFile[];
}>;

const fileInventoryRule = defineRule<ArchiveFilesInput, TransportFinding>({
  ruleId: 'installation.archive.file-inventory',
  ruleVersion: '1',
  target: 'Signed archive file inventory',
  evaluate({ document, manifest, files }) {
    // The ZIP reader enforces strict path order. Matching by position proves
    // the signed inventory is ordered and unique without rebuilding an index.
    const declared = manifest.payload.files;
    if (files.length !== declared.length) return rejected('file-inventory-mismatch');
    const expected = new Set(document.ordering.styleOrder);
    if (document.readme !== null) expected.add('README.md');
    for (const [entryId, entry] of Object.entries(manifest.payload.entries)) {
      if (!entry.path.endsWith(`/${entryId}.json`)) return rejected('file-inventory-mismatch');
      expected.add(entry.path);
    }
    if (expected.size !== files.length || files.some(({ path }, i) => (
      path !== declared[i].path || !expected.has(path)
    ))) return rejected('file-inventory-mismatch');
    return [];
  },
});

const fileIntegrityRule = defineRule<ArchiveFilesInput, TransportFinding>({
  ruleId: 'installation.archive.file-integrity',
  ruleVersion: '1',
  target: 'Signed archive file byte identities',
  evaluate({ manifest, files }) {
    return runPromise(Effect.gen(function* () {
      for (const [index, { bytes }] of files.entries()) {
        const declared = manifest.payload.files[index];
        if (bytes.byteLength !== declared.byteLength) return rejected('byte-length-mismatch');
        if ((yield* portStep(() => digestSha256Hex(bytes))) !== declared.sha256) return rejected('digest-mismatch');
      }
      return [];
    }));
  },
});

export const archiveFilesRuleset = defineRuleset({
  rulesetVersion: 'installation-archive-files-v1',
  rules: [
    { definition: fileInventoryRule, severity: 'error' },
    { definition: fileIntegrityRule, severity: 'error' },
  ],
});

type SignedContentsInput = Readonly<{
  document: WorkshopReleaseDocument;
  manifest: WorkshopDymodManifestWire;
}> & ReturnType<typeof decodeArchiveContents>;

const signedTextContentRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.content.signed-text',
  ruleVersion: '1',
  target: 'Signed README and style content',
  evaluate({ document, textDocuments }) {
    // The decoded document's text is NFC with LF endings, so equality proves the archive's is too.
    for (const [path, text] of textDocuments) {
      if ((path === 'README.md' ? document.readme : document.styles[path]) !== text) return rejected('text-content-mismatch');
    }
    return [];
  },
});

const releaseContentRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.content.release-closure',
  // V2 binds each entry's operation, and a replacement's target and patch, to
  // its signed index and document.
  ruleVersion: '2',
  target: 'Signed package and entry content',
  evaluate({ document, manifest, entryDocuments }) {
    if (
      !safeCanonicalJsonEquals(document.package, manifest.payload.package)
      || !isDerivedWorkshopPackageIdentity(manifest.payload.package)
    ) {
      return rejected('package-identity-mismatch');
    }
    // Manifest v4 and ReleaseDocument v4 are signed together: both name the
    // release's images by package-shared pathnames, earlier versions by release.
    if ((manifest.schemaVersion >= 4) !== (document.schemaVersion === 4)) return rejected('image-layout-mismatch');
    if (
      !safeCanonicalJsonEquals(document.dependencies, manifest.payload.dependencies)
      || !safeCanonicalJsonEquals(document.conflicts, manifest.payload.conflicts)
    ) return rejected('relations-mismatch');
    if (!safeCanonicalJsonEquals(document.ordering, normalizeWorkshopEntryOrdering({
      ...manifest.payload.ordering,
      openingPresetOrder: manifest.schemaVersion === 1 ? [] : manifest.payload.ordering.openingPresetOrder,
    }))) return rejected('ordering-mismatch');
    if (!safeCanonicalJsonEquals(document.openingPresets, manifest.schemaVersion === 1 ? {} : manifest.payload.openingPresets)) {
      return rejected('opening-presets-mismatch');
    }
    if (Object.keys(document.entries).length !== Object.keys(manifest.payload.entries).length) {
      return rejected('entry-inventory-mismatch');
    }
    // Worldbook numeric IDs and Regex UUIDs never compare equal across kinds.
    const localIds = new Set<number | string>();
    for (const [entryId, releaseEntry] of Object.entries(document.entries)) {
      const manifestEntry = manifest.payload.entries[entryId];
      // Both sides passed strict JSON and their own versioned schema. Compare
      // the decoded values without validating the same large strings again.
      const content = entryDocuments.get(entryId);
      if (
        !manifestEntry
        || manifestEntry.type !== releaseEntry.type
        // Entries signed without operations are additions on both sides.
        || isWorkshopReplacementEntry(manifestEntry) !== isWorkshopReplacementEntry(releaseEntry)
      ) {
        return rejected('entry-inventory-mismatch');
      }
      if (isWorkshopReplacementEntry(releaseEntry)) {
        // The signed document is exactly the declared target and ordered patch.
        if (!sameParsedJson(content, workshopReplacementDocument(releaseEntry))) return rejected('entry-content-mismatch');
        continue;
      }
      if (
        isWorkshopReplacementEntry(manifestEntry)
        || manifestEntry.defaultEnabled !== releaseEntry.defaultEnabled
        || !sameParsedJson(content, releaseEntry.content)
      ) {
        return rejected('entry-content-mismatch');
      }
      // Native script IDs are host locators, never part of the signed body.
      const localId = workshopEntryLocalId(releaseEntry);
      if (localId === null) continue;
      if (localIds.has(localId)) return rejected('entry-local-id-duplicated');
      localIds.add(localId);
    }
    if (entryDocuments.size !== Object.keys(manifest.payload.entries).length) {
      return rejected('entry-inventory-mismatch');
    }
    return [];
  },
});

function indexVerifiedResourceUrls(
  document: WorkshopReleaseDocument,
  { payload }: WorkshopDymodManifestWire,
): ReadonlyMap<string, string> | null {
  const assets = Object.entries(document.assets);
  if (assets.length !== Object.keys(payload.assets).length || assets.length !== payload.blobs.length) {
    return null;
  }

  const remaining = new Map<string, typeof payload.blobs[number]>();
  let previousId = '';
  for (const blob of payload.blobs) {
    if (blob.blobId <= previousId) return null;
    previousId = blob.blobId;
    remaining.set(blob.blobId, blob);
  }

  const paths = new Set<string>();
  const assetIdByUrl = new Map<string, string>();
  let imageBytes = 0;
  for (const [assetId, asset] of assets) {
    const signed = payload.assets[assetId];
    const blob = remaining.get(asset.blobId);
    imageBytes += asset.byteLength;
    if (
      !signed || !blob
      || paths.has(asset.path)
      || imageBytes > WORKSHOP_DYMOD_LIMITS.releaseImageBytes
      || signed.label !== asset.label
      || signed.path !== asset.path
      || signed.blobId !== asset.blobId
      || blob.sha256 !== asset.sha256
      || blob.byteLength !== asset.byteLength
      || blob.mimeType !== asset.mediaType
      || blob.width !== asset.width
      || blob.height !== asset.height
    ) return null;
    // ReleaseDocument binds each blob ID to its hash. Consuming a matching
    // blob once proves both ID and hash uniqueness across the signed assets.
    remaining.delete(asset.blobId);
    paths.add(asset.path);
    const url = new URL(blob.url);
    if (
      url.protocol !== 'https:'
      || url.username !== ''
      || url.password !== ''
      || url.pathname !== `/${asset.pathname}`
      || url.search !== ''
      || url.hash !== ''
      || url.toString() !== blob.url
      || assetIdByUrl.has(blob.url)
    ) return null;
    assetIdByUrl.set(blob.url, assetId);
  }
  return assetIdByUrl;
}

const resourceReferencesRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.resources.references',
  // V2 counts the release's images a replacement's patch values name.
  ruleVersion: '2',
  target: 'Release resource references and limits',
  evaluate({ document, manifest, entryDocuments, textDocuments }) {
    const assetIdByUrl = indexVerifiedResourceUrls(document, manifest);
    if (!assetIdByUrl) return rejected('asset-identity-mismatch');
    const issue = workshopReleaseResourceIssue(manifest.payload, id => entryDocuments.get(id), textDocuments, assetIdByUrl);
    return issue ? rejected('resource-references-invalid') : [];
  },
});

// Published Character names remain valid here. Author-only name restrictions
// are deliberately absent from the installation content ruleset.
export const signedContentsRuleset = defineRuleset({
  rulesetVersion: 'installation-signed-contents-v2',
  rules: [
    { definition: signedTextContentRule, severity: 'error' },
    { definition: releaseContentRule, severity: 'error' },
    { definition: resourceReferencesRule, severity: 'error' },
  ],
});

const planInventoryRule = defineRule<Readonly<{
  selection: WorkshopTavernVerifiedPlanSelection;
  contentVersion: WorkshopReleaseDocument['contentVersion'];
  entries: readonly WorkshopDymodVerifiedReleaseEntry[];
  replacements: readonly WorkshopDymodVerifiedReleaseReplacement[];
}>, TransportFinding>({
  ruleId: 'installation.plan.inventory',
  ruleVersion: '2',
  target: 'Ordered source and target entry and patch inventory',
  evaluate({ selection: { source, target }, contentVersion, entries, replacements }) {
    if (target && target.declarations.length !== replacements.length) return rejected('plan-replacements-mismatch');
    if (replacements.length || source?.declarations.length || target?.declarations.length) {
      const signed = workshopEntriesById(replacements);
      for (const planned of [source, target]) {
        if (!planned) continue;
        const seen = new Set<string>();
        for (const { entryId, kind, target } of planned.declarations) {
          const entry = signed.get(entryId);
          if (!entry || seen.has(entryId) || kind !== entry.kind || !safeCanonicalJsonEquals(target, entry.target)) {
            return rejected('plan-replacements-mismatch');
          }
          seen.add(entryId);
        }
      }
    }
    if (target && target.contentVersion !== contentVersion) return rejected('content-version-mismatch');
    if (target && !isWorkshopTavernEntryInventoryExactV1(target.entries, entries)) return rejected('plan-entries-mismatch');
    if (source) {
      if (source.contentVersion !== contentVersion) return rejected('content-version-mismatch');
      // Partial installations may omit entries, but keep their signed order.
      let cursor = 0;
      for (const entry of entries) {
        const planned = source.entries[cursor];
        if (planned?.entryId === entry.entryId && planned.kind === entry.kind) cursor += 1;
      }
      if (cursor !== source.entries.length) return rejected('plan-entries-mismatch');
    }
    return [];
  },
});

export const planInventoryRuleset = defineRuleset({
  rulesetVersion: 'installation-plan-inventory-v2',
  rules: [{ definition: planInventoryRule, severity: 'error' }],
});
