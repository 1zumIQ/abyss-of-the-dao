/** Local CLI fixture: signed inputs for the real Scripts controller; no remote writes. */
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { computeCardManifestHash } from '@daoyuan/domain/card-manifest';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { createLocalPreviewResolverV1 } from '@daoyuan/previewer/domain/resolver/adapter';
import { createJsonLocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { encodeReleaseDocumentWireAt, identifyReleaseDocument, type ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { encodeRegistryIndexWire, identifyRegistryIndex, RegistryIndexSchemaVersion, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@daoyuan/registry/server/publication/signer';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestPackageRecordId, dymodTestPublicKeyValue, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const [regexPath, outputPath] = process.argv.slice(2);
if (!regexPath || !outputPath) throw new Error('Usage: creator-install-fixture.ts <compiled Regex JSON> <output JSON>');
const regex = regexEntrySchemaV1.parse(JSON.parse(await readFile(regexPath, 'utf8')));
const creatorId = 'daoyuan.character_creator';
const manifests = await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardManifest));
const trustedCatalog = await createPublishedWorkshopTrustedCatalogLoader({ loadTrustedPackages: async () => [] })(null);
const packages = await Promise.all(['creator', 'regular'].map(async kind => {
  const fixture = createDymodTestBuild();
  const recordId = kind === 'creator' ? dymodTestPackageRecordId : '01890d57-02d8-7cc1-98a1-123456789abd';
  const entryId = `entry_${recordId}`;
  const identity = { ...fixture.packageIdentity, id: `${fixture.packageIdentity.id}_${kind}`, name: `${fixture.packageIdentity.name}_${kind}`, displayName: kind === 'creator' ? 'Compiled creator acceptance' : 'Retained ordinary content' };
  const content = submissionContentDataSchema.parse({
    package: identity, summary: 'Disposable native installation acceptance', tags: ['utility'],
    dependencies: { 'daoyuan.worldbook.core.mvu': OPENING_CORE_VERSIONS.join(' || ') }, conflicts: kind === 'creator' ? { [creatorId]: '*' } : {},
    contentVersion: dymodTestContentVersion, entries: { [entryId]: kind === 'creator' ? { type: 'regex', content: regex } : { type: 'worldbook', content: { displayName: 'Retained ordinary content', worldbook: createDymodTestWorldbook(), images: [] } } },
    openingPresets: {}, ordering: { worldbookOrder: kind === 'regular' ? [entryId] : [], regexOrder: kind === 'creator' ? [entryId] : [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] }, readme: null, styles: {}, assets: {},
  });
  const compiled = compileDymodContent({ submissionContent: content, verifiedPublicBlobs: [] });
  const built = await buildDymodArchive(compiled, { ...fixture.options, verificationContext: { ...fixture.options.verificationContext, expectedPackage: content.package, packageRecordId: recordId, trustedCatalog } });
  // The ReleaseDocument follows the signed Manifest's version and entry-content tag, as the projector does.
  const document = await identifyReleaseDocument(encodeReleaseDocumentWireAt(compiled.manifestVersion, { schemaVersion: compiled.manifestVersion === 4 ? 4 : 3, contentVersion: compiled.manifestVersion === 2 ? 1 : compiled.manifestPayloadSource.contentVersion, package: content.package, summary: content.summary, tags: content.tags,
    artifact: { sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, dependencies: content.dependencies, conflicts: content.conflicts,
    entries: compiled.entries as ReleaseDocument['entries'], openingPresets: {}, ordering: content.ordering, readme: null, styles: {}, assets: {} }));
  return { kind, recordId, entryId, content, built, document };
}));
const directory = await identifyOpeningDirectory({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
const now = Date.now();
const index = encodeRegistryIndexWire({ schemaVersion: RegistryIndexSchemaVersion, cardManifests: manifests, openingDirectory: openingDirectoryLocator(directory), packages: packages.map(pkg => ({
  packageId: pkg.content.package.id, type: 'mod', publisher: { publisherId: pkg.content.package.type === 'mod' ? pkg.content.package.publisherId : '', currentDisplayName: 'Local acceptance', currentAvatarUrl: null }, availability: 'available',
    releases: [{ contentVersion: 2, version: '1.0.0', availability: 'available', displayName: pkg.content.package.displayName, summary: pkg.content.summary, tags: pkg.content.tags, publishedAt: new Date(now - 1000).toISOString(),
    artifact: { sha256: pkg.built.artifactSha256, byteLength: pkg.built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, dependencies: pkg.content.dependencies, conflicts: pkg.content.conflicts, thumbnail: null,
    counts: { dependencies: 1, conflicts: pkg.kind === 'creator' ? 1 : 0, worldbookEntries: pkg.kind === 'regular' ? 1 : 0, characterEntries: 0, regexEntries: pkg.kind === 'creator' ? 1 : 0, scriptEntries: 0, openingPresets: 0, styles: 0, assets: 0 },
    releaseDocument: { pathname: `packages/${pkg.recordId}/releases/1.0.0/release-document.json`, sha256: pkg.document.sha256, byteLength: pkg.document.byteLength, mediaType: 'application/json' } }],
})) });
const indexIdentity = await identifyRegistryIndex(index);
const pair = generateKeyPairSync('ed25519');
const keyId = 'creator-install-fixture-v1';
const signed = createEd25519RegistrySnapshotDescriptorSignerV1({ trustDomain: 'preview', keyId, privateKey: pair.privateKey }).sign({ trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: now - 1000, contentBaseUrl: 'https://creator-install-fixture.invalid/', indexIdentity: { sha256: indexIdentity.sha256, byteLength: indexIdentity.byteLength } });
initSync({ module: await readFile(new URL('../../../../packages/previewer/generated/resolver/workshop_resolver_bg.wasm', import.meta.url)) });
const resolver = createLocalPreviewResolverV1({ registryIndex: await verifyRegistryIndexCanonicalBytes(indexIdentity.bytes), kernel: createJsonLocalPreviewSolverKernelV1({ solveJson, memoryByteLength: () => 0 }) });
const resolutions = [];
for (const manifest of manifests) {
  const states: Record<string, unknown> = {};
  for (const installed of [true, false]) {
    const selectedPackages = packages.filter(pkg => installed || pkg.kind === 'regular');
    const result = await resolver.resolve({ schemaVersion: 1, actionId: `fixture_${manifest.coreVersion.replaceAll('.', '_')}_${installed}`, sessionRevision: 1, operation: 'reconcile', coreVersion: manifest.coreVersion,
      availableComponents: manifest.components.map(component => ({ componentId: component.id, version: manifest.coreVersion })), rootComponents: manifest.components.filter(component => component.required).map(component => component.id),
      preferredComponents: [creatorId, 'daoyuan.worldbook.core.mvu'], excludedComponents: [], implementationPreferences: [],
      packages: selectedPackages.map(pkg => ({ packageId: pkg.content.package.id, proposedVersion: '1.0.0', installedPreference: null, hardPin: null, provenance: 'user' })), hardExclusions: [],
    });
    if (result.status !== 'resolved') throw new Error(`Resolver rejected ${manifest.coreVersion}/${installed}: ${JSON.stringify(result)}`);
    if (result.components.some(component => component.componentId === creatorId) === installed) throw new Error('Creator conflict/restore selection was not resolved');
    states[installed ? 'installed' : 'restored'] = { coreVersion: manifest.coreVersion, cardManifestHash: await computeCardManifestHash({ schemaVersion: 1, data: manifest }), selectedComponentIds: result.components.filter(component => !manifest.components.find(item => item.id === component.componentId)?.required).map(component => component.componentId).sort() };
  }
  resolutions.push({ version: manifest.coreVersion, creatorEntryIds: manifest.components.find(component => component.id === creatorId)!.memberEntryIds, ...states });
}
const key = (value: string) => ({ algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value });
const fixture = { schemaVersion: 1, kind: 'daoyuan-creator-native-install', publicKeyRegistry: { schemaVersion: 1, data: { trustDomain: 'preview', keys: { [keyId]: key(z.string().parse(pair.publicKey.export({ format: 'jwk' }).x)), [dymodTestSigningKeyId]: key(dymodTestPublicKeyValue) } } },
  registry: { trustDomain: 'preview', generation: '1', indexSha256: indexIdentity.sha256 }, descriptorBytes: [...signed.identity.bytes], indexBytes: [...indexIdentity.bytes], resolutions,
  packages: packages.map(pkg => ({ kind: pkg.kind, entryId: pkg.entryId, release: { packageId: pkg.content.package.id, version: '1.0.0', artifact: { sha256: pkg.built.artifactSha256, byteLength: pkg.built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, releaseDocumentSha256: pkg.document.sha256 }, artifactBytes: [...pkg.built.artifactBytes], releaseDocumentBytes: [...pkg.document.bytes] })) };
await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await writeFile(outputPath, JSON.stringify(fixture));
process.stdout.write(`Created local signed native-install inputs: ${path.resolve(outputPath)}\n`);
