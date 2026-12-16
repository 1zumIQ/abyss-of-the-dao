import { isDerivedWorkshopPackageIdentity } from '@daoyuan/content/workshop-identity';
import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  type WorkshopTavernApplyPlan,
  type WorkshopTavernPlanSourcePackageV3,
  type WorkshopTavernPlanTargetPackageV3,
  type WorkshopTavernRegistrySnapshotTransferV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import { createRegistrySnapshotProtectedMessageV1 } from '@daoyuan/domain/registry/authority';
import {
  WORKSHOP_DYMOD_LIMITS,
  WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
  workshopDymodProtectedSignatureSchemaV1,
  workshopDymodProtectedSignatureSchemaV2,
  workshopDymodProtectedSignatureSchemaV3,
  workshopDymodProtectedSignatureSchemaV4,
  type WorkshopDymodManifestWire,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import { isNormalizedImageBlobId } from '@daoyuan/domain/normalized-image';
import { mapWorkshopEntryPatchImages, normalizeWorkshopEntryOrdering } from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopInstallableEntry,
  isWorkshopReplacementEntry,
  workshopAddedEntries,
  workshopEntryLocalId,
  workshopReleaseInventoryEntryIds,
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
import {
  REGISTRY_INDEX_MAX_RELEASES,
  base64url,
  releaseKey,
  sameJson,
  sha256,
  verifyEd25519Signature,
  type decodeRegistryIndex,
  type RegistryDescriptor,
  type RegistryIndexPackage,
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
        || (yield* portStep(() => sha256(transfer.indexBytes))) !== descriptor.indexSha256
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

const registryIndexStructureRule = defineRule<
  ReturnType<typeof decodeRegistryIndex>,
  TransportFinding
>({
  ruleId: 'installation.registry.index-structure',
  ruleVersion: '1',
  target: 'Bounded Registry Index package and release collection',
  evaluate({ packages }) {
    const packageIds = new Set<string>();
    let releaseCount = 0;
    for (const pkg of packages) {
      releaseCount += pkg.releases.length;
      if (
        packageIds.has(pkg.packageId)
        || releaseCount > REGISTRY_INDEX_MAX_RELEASES
      ) return rejected;
      packageIds.add(pkg.packageId);
    }
    return [];
  },
});

export const registryIndexRuleset = defineRuleset({
  rulesetVersion: 'installation-registry-index-v1',
  rules: [{ definition: registryIndexStructureRule, severity: 'error' }],
});

const registryMembershipRule = defineRule<Readonly<{
  packages: readonly RegistryIndexPackage[];
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
  evidence: WorkshopTavernApplyPlan['evidence'];
}>, TransportFinding>({
  ruleId: 'installation.registry.index-membership',
  ruleVersion: '1',
  target: 'Selected releases in signed Registry Index',
  evaluate({ packages, memberships, evidence }) {
    for (const pkg of packages) {
      const versions = new Set<string>();
      for (const release of pkg.releases) {
        if (versions.has(release.version)) return rejected;
        versions.add(release.version);
      }
    }
    const selected = new Set<string>();
    for (const release of evidence) {
      const key = releaseKey(release);
      const membership = memberships.get(key);
      if (
        !membership
        || !sameJson(release, membership.release)
        || selected.has(key)
      ) return rejected;
      selected.add(key);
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
  plan: WorkshopTavernApplyPlan;
  selections: ReadonlyMap<string, WorkshopTavernVerifiedPlanSelection>;
  memberships: ReadonlyMap<string, RegistryReleaseMembership>;
  artifacts: readonly ArtifactTransfer[];
}>, TransportFinding>({
  ruleId: 'installation.transport.selection',
  ruleVersion: '1',
  target: 'Complete transport selection',
  evaluate({ plan, selections, memberships, artifacts }) {
    if (
      selections.size !== plan.evidence.length
      || [...selections.values()].some(({ source, target }) => (
        source === null && target === null
      ))
    ) return rejected;
    const transferKeys = new Set<string>();
    const artifactHashes = new Set<string>();
    for (const transfer of artifacts) {
      const key = releaseKey(transfer.release);
      const membership = memberships.get(key);
      if (
        transferKeys.has(key)
        || artifactHashes.has(transfer.release.artifact.sha256)
        || !selections.has(key)
        || !membership
        || transfer.releaseDocumentBytes.byteLength
          !== membership.releaseDocument.byteLength
        || !sameJson(transfer.release, membership.release)
      ) return rejected;
      transferKeys.add(key);
      artifactHashes.add(transfer.release.artifact.sha256);
    }
    return transferKeys.size === plan.evidence.length ? [] : rejected;
  },
});

export const transferSelectionRuleset = defineRuleset({
  rulesetVersion: 'installation-transport-selection-v1',
  rules: [{ definition: transferSelectionRule, severity: 'error' }],
});

const releaseBytesRule = defineRule<Readonly<{
  membership: RegistryReleaseMembership;
  transfer: ArtifactTransfer;
}>, TransportFinding>({
  ruleId: 'installation.transport.release-bytes',
  ruleVersion: '1',
  target: 'Selected artifact and ReleaseDocument bytes',
  evaluate({ membership, transfer }) {
    return runPromise(Effect.gen(function* () {
      if (
        !sameJson(transfer.release, membership.release)
        || transfer.artifactBytes.byteLength !== membership.release.artifact.byteLength
        || transfer.artifactBytes.byteLength > WORKSHOP_DYMOD_LIMITS.artifactBytes
        || (yield* portStep(() => sha256(transfer.artifactBytes))) !== membership.release.artifact.sha256
        || (yield* portStep(() => sha256(transfer.releaseDocumentBytes)))
          !== membership.release.releaseDocumentSha256
        || transfer.releaseDocumentBytes.byteLength
          > WORKSHOP_DYMOD_LIMITS.releaseDocumentBytes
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
  membership: RegistryReleaseMembership;
}>, TransportFinding>({
  ruleId: 'installation.transport.release-identity',
  ruleVersion: '1',
  target: 'Decoded ReleaseDocument identity',
  evaluate({ document, membership }) {
    return (
      document.package.id !== membership.release.packageId
      || document.package.version !== membership.release.version
      || !sameJson(document.artifact, membership.release.artifact)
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
      const protectedValue = ({
        1: workshopDymodProtectedSignatureSchemaV1,
        2: workshopDymodProtectedSignatureSchemaV2,
        3: workshopDymodProtectedSignatureSchemaV3,
        4: workshopDymodProtectedSignatureSchemaV4,
      } as const)[manifest.schemaVersion].parse({
        context: WORKSHOP_DYMOD_SIGNATURE_CONTEXT,
        schemaVersion: manifest.schemaVersion,
        algorithm: manifest.signature.algorithm,
        keyId: manifest.signature.keyId,
        payload: manifest.payload,
      });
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
  files: ReadonlyMap<string, Uint8Array>;
}>;

const fileInventoryRule = defineRule<ArchiveFilesInput, TransportFinding>({
  ruleId: 'installation.archive.file-inventory',
  ruleVersion: '1',
  target: 'Signed archive file inventory',
  evaluate({ document, manifest, files }) {
    const declaredPaths = manifest.payload.files.map(({ path }) => path);
    if (
      files.size !== manifest.payload.files.length
      || new Set(declaredPaths).size !== manifest.payload.files.length
      || declaredPaths.some((path, index) => (
        index > 0 && declaredPaths[index - 1]! >= path
      ))
    ) return rejected;
    const expectedPaths = new Set<string>([
      ...Object.values(manifest.payload.entries).map(({ path }) => path),
      ...document.ordering.styleOrder,
      ...(document.readme === null ? [] : ['README.md']),
    ]);
    if (
      expectedPaths.size !== files.size
      || [...files.keys()].some((path) => !expectedPaths.has(path))
    ) return rejected;
    const entries = Object.entries(manifest.payload.entries);
    if (
      new Set(entries.map(([, entry]) => entry.path)).size !== entries.length
      || entries.some(([entryId, entry]) => (
        entry.path.match(/\/(entry_[^.]+)\.json$/u)?.[1] !== entryId
      ))
    ) return rejected;
    return [];
  },
});

const fileIntegrityRule = defineRule<ArchiveFilesInput, TransportFinding>({
  ruleId: 'installation.archive.file-integrity',
  ruleVersion: '1',
  target: 'Signed archive file byte identities',
  evaluate({ manifest, files }) {
    return runPromise(Effect.gen(function* () {
      for (const declared of manifest.payload.files) {
        const bytes = files.get(declared.path);
        if (
          !bytes
          || bytes.byteLength !== declared.byteLength
          || (yield* portStep(() => sha256(bytes))) !== declared.sha256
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
      const pathEntryId = manifestEntry?.path.match(
        /\/(entry_[^.]+)\.json$/u,
      )?.[1];
      if (
        !manifestEntry
        || pathEntryId !== entryId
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

const resourceMetadataRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.resources.metadata',
  ruleVersion: '1',
  target: 'Signed resource metadata closure',
  evaluate({ document, manifest }) {
    if (
      Object.keys(document.assets).length
        !== Object.keys(manifest.payload.assets).length
      || manifest.payload.blobs.length !== Object.keys(document.assets).length
    ) {
      return rejected;
    }
    const blobs = new Map(manifest.payload.blobs.map((blob) => [
      blob.blobId,
      blob,
    ]));
    if (blobs.size !== manifest.payload.blobs.length) return rejected;
    const manifestAssetPaths = Object.values(manifest.payload.assets)
      .map(({ path }) => path);
    const manifestAssetBlobIds = Object.values(manifest.payload.assets)
      .map(({ blobId }) => blobId);
    const blobHashes = manifest.payload.blobs.map(({ sha256 }) => sha256);
    const blobUrls = manifest.payload.blobs.map(({ url }) => url);
    if (
      new Set(manifestAssetPaths).size !== manifestAssetPaths.length
      || new Set(manifestAssetBlobIds).size !== manifestAssetBlobIds.length
      || new Set(blobHashes).size !== blobHashes.length
      || new Set(blobUrls).size !== blobUrls.length
      // Shipped Manifest blobs are not refined by their schema, unlike the
      // ReleaseDocument assets each one must match below.
      || manifest.payload.blobs.some((blob, index, values) => (
        !isNormalizedImageBlobId(blob)
        || (index > 0 && values[index - 1]!.blobId >= blob.blobId)
      ))
    ) {
      return rejected;
    }
    for (const [assetId, releaseAsset] of Object.entries(document.assets)) {
      const asset = manifest.payload.assets[assetId];
      const blob = asset ? blobs.get(asset.blobId) : undefined;
      if (
        !asset
        || !blob
        || asset.label !== releaseAsset.label
        || asset.path !== releaseAsset.path
        || asset.blobId !== releaseAsset.blobId
        || blob.sha256 !== releaseAsset.sha256
        || blob.byteLength !== releaseAsset.byteLength
        || blob.mimeType !== releaseAsset.mediaType
        || blob.width !== releaseAsset.width
        || blob.height !== releaseAsset.height
      ) {
        return rejected;
      }
    }
    return [];
  },
});

const resourceReferencesRule = defineRule<SignedContentsInput, TransportFinding>({
  ruleId: 'installation.resources.references',
  // V2 counts the release's images a replacement's patch values name.
  ruleVersion: '2',
  target: 'Release resource references and limits',
  evaluate({ document, manifest }) {
    const assets = Object.entries(document.assets);
    const totalImageBytes = assets.reduce(
      (total, [, asset]) => total + asset.byteLength,
      0,
    );
    // The ReleaseDocument schema bounds the image count and each image; only
    // the release total is judged here.
    if (totalImageBytes > WORKSHOP_DYMOD_LIMITS.releaseImageBytes) return rejected;
    const blobs = new Map(manifest.payload.blobs.map((blob) => [blob.blobId, blob]));
    const assetIdByUrl = new Map<string, string>();
    for (const [assetId, asset] of assets) {
      const blob = blobs.get(asset.blobId);
      if (!blob) return rejected;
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
      ) return rejected;
      assetIdByUrl.set(blob.url, assetId);
    }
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
    return (
      referenced.size !== assets.length
      || assets.some(([assetId]) => !referenced.has(assetId))
    ) ? rejected : [];
  },
});

// Published Character names remain valid here. Author-only name restrictions
// are deliberately absent from the installation content ruleset.
export const signedContentsRuleset = defineRuleset({
  rulesetVersion: 'installation-signed-contents-v2',
  rules: [
    { definition: signedTextContentRule, severity: 'error' },
    { definition: releaseContentRule, severity: 'error' },
    { definition: resourceMetadataRule, severity: 'error' },
    { definition: resourceReferencesRule, severity: 'error' },
  ],
});

const planInventoryRule = defineRule<Readonly<{
  selection: WorkshopTavernVerifiedPlanSelection;
  document: WorkshopReleaseDocument;
}>, TransportFinding>({
  ruleId: 'installation.plan.inventory',
  // V2 judges plan V3 packages: physical additions in `entries`, replacements
  // in `patches`, and every replacement declaration of the plan target.
  ruleVersion: '2',
  target: 'Ordered source and target entry and patch inventory',
  evaluate({ selection, document }) {
    // Orderings hold exactly the additions; a replacement has no slot.
    const additionIds = workshopAddedEntries(document.entries).map(([entryId]) => entryId);
    const signedEntryIds = workshopReleaseInventoryEntryIds(document.ordering);
    if (
      new Set(signedEntryIds).size !== signedEntryIds.length
      || signedEntryIds.length !== additionIds.length
      || signedEntryIds.some((entryId) => {
        const entry = document.entries[entryId];
        return entry === undefined || isWorkshopReplacementEntry(entry);
      })
    ) return rejected;
    // A plan names exactly the entries the host installs.
    const orderedEntryIds = signedEntryIds.filter((entryId) => {
      const entry = document.entries[entryId];
      return entry !== undefined && isWorkshopInstallableEntry(entry);
    });
    // Replacements in binary entry ID order, as plan packages list them.
    const replacements = workshopReplacementEntries(document.entries)
      .filter(([, entry]) => isWorkshopInstallableEntry(entry));
    const matchesInventory = <Planned extends Readonly<{ entryId: string }>>(
      planned: readonly Planned[],
      expected: readonly string[],
      exact: boolean,
      matches: (intent: Planned, entryId: string) => boolean,
    ) => {
      const selectedEntryIds = new Set(planned.map(({ entryId }) => entryId));
      if (selectedEntryIds.size !== planned.length || (exact && planned.length !== expected.length)) return false;
      const expectedEntryIds = expected.filter((entryId) => selectedEntryIds.has(entryId));
      return expectedEntryIds.length === planned.length
        && planned.every((intent, index) => matches(intent, expectedEntryIds[index]!));
    };
    const matchesPlanInventory = (
      planned: WorkshopTavernPlanSourcePackageV3 | WorkshopTavernPlanTargetPackageV3,
      exact: boolean,
    ) => (
      // A plan package names the entry-content version its release was signed with.
      planned.contentVersion === document.contentVersion
      && matchesInventory(planned.entries, orderedEntryIds, exact, (intent, entryId) => {
        const entry = document.entries[entryId];
        return entry !== undefined && intent.entryId === entryId && intent.kind === entry.type;
      })
      && matchesInventory(planned.patches, replacements.map(([entryId]) => entryId), exact, (intent, entryId) => {
        const entry = document.entries[entryId];
        return entry !== undefined
          && isWorkshopReplacementEntry(entry)
          && intent.entryId === entryId
          && intent.kind === entry.type
          && sameJson(intent.target, entry.target);
      })
    );
    if (
      (selection.source !== null && !matchesPlanInventory(selection.source, false))
      || (selection.target !== null && !matchesPlanInventory(selection.target, true))
    ) return rejected;
    // Each provider a target replacement names is a replacement this exact
    // release declares for that same target.
    for (const declaration of selection.declarations) {
      const entry = document.entries[declaration.entryId];
      if (
        entry === undefined
        || !isWorkshopReplacementEntry(entry)
        || entry.type !== declaration.kind
        || !sameJson(entry.target, declaration.target)
      ) return rejected;
    }
    return [];
  },
});

export const planInventoryRuleset = defineRuleset({
  rulesetVersion: 'installation-plan-inventory-v2',
  rules: [{ definition: planInventoryRule, severity: 'error' }],
});
