import { isDerivedWorkshopPackageIdentity } from '@daoyuan/content/workshop-identity';
import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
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
  WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
  type WorkshopDymodManifestWire,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import { mapWorkshopEntryPatchImages, normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryLocalId,
  workshopReplacementEntries,
} from '@daoyuan/domain/entry-content/facts';
import { isSafeWorkshopMarkdownExternalLink } from '@daoyuan/domain/dymod/markdown-link-policy';
import { workshopDymodPackageReleaseRootAssetIds } from '@daoyuan/domain/dymod/release-root-policy';
import {
  inspectWorkshopCssResources,
  inspectWorkshopMarkdownResources,
} from '@daoyuan/domain/dymod/resource-inspector';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { DymodArchiveContentFile } from '../dymod-archive/zip/read';
import {
  base64url,
  releaseKey,
  sameJson,
  type RegistryDescriptor,
  type WorkshopDymodVerifiedRegistryRelease,
  type WorkshopDymodVerifiedReleaseEntry,
  type WorkshopDymodVerifiedReleaseReplacement,
  type RegistryReleaseMembership,
  type WorkshopTavernVerifiedPlanSelection,
} from './support';

const encoder = new TextEncoder();

export type TransportFinding = Readonly<{
  code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED';
}>;

const rejected: readonly TransportFinding[] = Object.freeze([
  Object.freeze({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' }),
]);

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
      if (registry.data.trustDomain !== descriptor.trustDomain) return rejected;
      const trusted = registry.data.keys[descriptor.signature.keyId];
      if (!trusted) return rejected;
      return (yield* portStep(() => verifyEd25519Signature({
        publicKeyBytes: base64url(trusted.value, 'registry-snapshot'),
        signatureBytes: base64url(descriptor.signature.value, 'registry-snapshot'),
        protectedBytes: encoder.encode(requireCanonicalJson(
          createRegistrySnapshotProtectedMessageV1(descriptor),
        )),
      }))) ? [] : rejected;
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
        || !sameJson(plan.registry, {
          trustDomain: descriptor.trustDomain,
          generation: descriptor.generation,
          indexSha256: descriptor.indexSha256,
        })
        || transfer.indexBytes.byteLength !== descriptor.indexByteLength
        || (yield* portStep(() => digestSha256Hex(transfer.indexBytes))) !== descriptor.indexSha256
      ) return rejected;
      return [];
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
      if (!membership || !sameJson(release, membership.release)) return rejected;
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
    if (artifacts.length !== memberships.size) return rejected;
    const artifactHashes = new Set<string>();
    for (const transfer of artifacts) {
      const key = releaseKey(transfer.release);
      const membership = memberships.get(key);
      if (
        !membership
        || artifactHashes.has(transfer.release.artifact.sha256)
        || transfer.releaseDocumentBytes.byteLength !== membership.releaseDocumentByteLength
        || !sameJson(transfer.release, membership.release)
      ) return rejected;
      artifactHashes.add(transfer.release.artifact.sha256);
    }
    return [];
  },
});

export const transferSelectionRuleset = defineRuleset({
  rulesetVersion: 'installation-transport-selection-v1',
  rules: [{ definition: transferSelectionRule, severity: 'error' }],
});

const releaseBytesRule = defineRule<Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  transfer: ArtifactTransfer;
}>, TransportFinding>({
  ruleId: 'installation.transport.release-bytes',
  ruleVersion: '1',
  target: 'Selected artifact and ReleaseDocument bytes',
  evaluate({ release, transfer }) {
    return runPromise(Effect.gen(function* () {
      if (
        transfer.artifactBytes.byteLength !== release.artifact.byteLength
        || transfer.artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes
        || transfer.releaseDocumentBytes.byteLength > WORKSHOP_DYMOD_LIMITS.releaseDocumentBytes
        || (yield* portStep(() => digestSha256Hex(transfer.artifactBytes))) !== release.artifact.sha256
        || (yield* portStep(() => digestSha256Hex(transfer.releaseDocumentBytes)))
          !== release.releaseDocumentSha256
      ) return rejected;
      return [];
    }));
  },
});

export const releaseBytesRuleset = defineRuleset({
  rulesetVersion: 'installation-release-bytes-v1',
  rules: [{ definition: releaseBytesRule, severity: 'error' }],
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
      || !sameJson(document.artifact, release.artifact)
    ) ? rejected : [];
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
      if (!trusted) return rejected;
      const protectedValue = {
        context: WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
        schemaVersion: manifest.schemaVersion,
        algorithm: manifest.signature.algorithm,
        keyId: manifest.signature.keyId,
        payload: manifest.payload,
      };
      return (yield* portStep(() => verifyEd25519Signature({
        publicKeyBytes: base64url(trusted.value),
        signatureBytes: base64url(manifest.signature.value),
        protectedBytes: encoder.encode(requireCanonicalJson(protectedValue)),
      }))) ? [] : rejected;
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
    if (files.length !== declared.length) return rejected;
    const expected = new Set(document.ordering.styleOrder);
    if (document.readme !== null) expected.add('README.md');
    for (const [entryId, entry] of Object.entries(manifest.payload.entries)) {
      if (!entry.path.endsWith(`/${entryId}.json`)) return rejected;
      expected.add(entry.path);
    }
    if (expected.size !== files.length || files.some(({ path }, i) => (
      path !== declared[i].path || !expected.has(path)
    ))) return rejected;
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
        if (
          bytes.byteLength !== declared.byteLength
          || (yield* portStep(() => digestSha256Hex(bytes))) !== declared.sha256
        ) return rejected;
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
  entryDocuments: ReadonlyMap<string, unknown>;
  textDocuments: ReadonlyMap<string, string>;
}>;

const signedTextContentRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.content.signed-text',
  ruleVersion: '1',
  target: 'Signed README and style content',
  evaluate({ document, textDocuments }) {
    for (const [path, text] of textDocuments) {
      if (
        text.normalize('NFC') !== text
        || text.includes('\r')
        || (path === 'README.md' ? document.readme : document.styles[path]) !== text
      ) return rejected;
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
      !sameJson(document.package, manifest.payload.package)
      || !isDerivedWorkshopPackageIdentity(manifest.payload.package)
    ) {
      return rejected;
    }
    // Manifest v4 and ReleaseDocument v4 are signed together: both name the
    // release's images by package-shared pathnames, earlier versions by release.
    if ((manifest.schemaVersion >= 4) !== (document.schemaVersion === 4)) return rejected;
    if (
      !sameJson(document.dependencies, manifest.payload.dependencies)
      || !sameJson(document.conflicts, manifest.payload.conflicts)
      || !sameJson(document.ordering, normalizeWorkshopEntryOrdering({
        ...manifest.payload.ordering,
        openingPresetOrder: manifest.schemaVersion === 1 ? [] : manifest.payload.ordering.openingPresetOrder,
      }))
      || !sameJson(document.openingPresets, manifest.schemaVersion === 1 ? {} : manifest.payload.openingPresets)
      || Object.keys(document.entries).length
        !== Object.keys(manifest.payload.entries).length
    ) {
      return rejected;
    }
    // Worldbook numeric IDs and Regex UUIDs never compare equal across kinds.
    const localIds = new Set<number | string>();
    for (const [entryId, releaseEntry] of Object.entries(document.entries)) {
      const manifestEntry = manifest.payload.entries[entryId];
      const content = entryDocuments.get(entryId);
      if (
        !manifestEntry
        || manifestEntry.type !== releaseEntry.type
        // Entries signed without operations are additions on both sides.
        || isWorkshopReplacementEntry(manifestEntry) !== isWorkshopReplacementEntry(releaseEntry)
      ) {
        return rejected;
      }
      if (isWorkshopReplacementEntry(releaseEntry)) {
        // The signed document is exactly the declared target and ordered patch.
        if (!sameJson(content, { target: releaseEntry.target, patch: releaseEntry.patch })) return rejected;
        continue;
      }
      if (
        isWorkshopReplacementEntry(manifestEntry)
        || manifestEntry.defaultEnabled !== releaseEntry.defaultEnabled
        || !sameJson(content, releaseEntry.content)
      ) {
        return rejected;
      }
      // Native script IDs are host locators, never part of the signed body.
      const localId = workshopEntryLocalId(releaseEntry);
      if (localId === null) continue;
      if (localIds.has(localId)) return rejected;
      localIds.add(localId);
    }
    if (entryDocuments.size !== Object.keys(manifest.payload.entries).length) {
      return rejected;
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
  evaluate({ document, manifest }) {
    const assetIdByUrl = indexVerifiedResourceUrls(document, manifest);
    if (!assetIdByUrl) return rejected;
    const referenced = new Set(
      workshopDymodPackageReleaseRootAssetIds(document.assets),
    );
    const addMarkdownReferences = (source: string, allowRawHtml: boolean) => {
      const inspection = inspectWorkshopMarkdownResources(source);
      if (!allowRawHtml && inspection.rawHtmlRanges.length > 0) return false;
      for (const reference of inspection.references) {
        const assetId = assetIdByUrl.get(reference.destination);
        if (assetId) {
          referenced.add(assetId);
        } else if (
          reference.kind === 'image'
          || !isSafeWorkshopMarkdownExternalLink(reference.destination)
        ) return false;
      }
      return true;
    };
    for (const [, replacement] of workshopReplacementEntries(document.entries)) {
      // A patch names this release's images by URL; an image its target
      // already published keeps its owner's URL, which is not this release's.
      if (!isWorkshopEntityEntry(replacement)) continue;
      mapWorkshopEntryPatchImages(replacement.patch, (image) => {
        const assetId = typeof image.url === 'string' ? assetIdByUrl.get(image.url) : undefined;
        if (assetId !== undefined) referenced.add(assetId);
        return image;
      });
    }
    for (const [, entry] of workshopAddedEntries(document.entries)) {
      // Regex and script bodies reference no package resources.
      if (!isWorkshopEntityEntry(entry)) continue;
      for (const image of entry.content.images) {
        const assetId = assetIdByUrl.get(image.url);
        if (!assetId) return rejected;
        referenced.add(assetId);
      }
      if (!addMarkdownReferences(entry.content.worldbook.content, true)) {
        return rejected;
      }
    }
    if (document.readme !== null && !addMarkdownReferences(document.readme, false)) {
      return rejected;
    }
    for (const css of Object.values(document.styles)) {
      const inspection = inspectWorkshopCssResources(css);
      if (inspection.importRanges.length > 0) return rejected;
      for (const reference of inspection.references) {
        const assetId = reference.destination === null
          ? undefined
          : assetIdByUrl.get(reference.destination);
        if (!assetId) return rejected;
        referenced.add(assetId);
      }
    }
    return referenced.size === assetIdByUrl.size ? [] : rejected;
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
    if (target && target.declarations.length !== replacements.length) return rejected;
    if (replacements.length || source?.declarations.length || target?.declarations.length) {
      const signed = new Map(replacements.map(entry => [entry.entryId, entry]));
      for (const planned of [source, target]) {
        if (!planned) continue;
        const seen = new Set<string>();
        for (const { entryId, kind, target } of planned.declarations) {
          const entry = signed.get(entryId);
          if (!entry || seen.has(entryId) || kind !== entry.kind || !sameJson(target, entry.target)) return rejected;
          seen.add(entryId);
        }
      }
    }
    if (target && (target.contentVersion !== contentVersion
      || !isWorkshopTavernEntryInventoryExactV1(target.entries, entries))) return rejected;
    if (source) {
      if (source.contentVersion !== contentVersion) return rejected;
      // Partial installations may omit entries, but keep their signed order.
      let cursor = 0;
      for (const entry of entries) {
        const planned = source.entries[cursor];
        if (planned?.entryId === entry.entryId && planned.kind === entry.kind) cursor += 1;
      }
      if (cursor !== source.entries.length) return rejected;
    }
    return [];
  },
});

export const planInventoryRuleset = defineRuleset({
  rulesetVersion: 'installation-plan-inventory-v2',
  rules: [{ definition: planInventoryRule, severity: 'error' }],
});
