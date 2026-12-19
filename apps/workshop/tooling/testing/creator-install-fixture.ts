/** Local CLI fixture: signed inputs for the real Scripts controller; no remote writes. */
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import { workshopPatchedEntryContentSchema } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  generateWorkshopEntryEdits, generateWorkshopEntryPatch, createWorkshopEntryPatchMerger, DAOYUAN_CORE_ID, type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { createLocalPreviewResolverV1 } from '@daoyuan/previewer/domain/resolver/adapter';
import { createJsonLocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { encodeReleaseDocumentWireAt, identifyReleaseDocument, type ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { encodeRegistryIndexWire, identifyRegistryIndex, RegistryIndexSchemaVersion, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
import { workshopReplacementContentSha256 } from '@daoyuan/domain/tavern/replacement-content';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@daoyuan/registry/server/publication/signer';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestPackageRecordId, dymodTestPublicKeyValue, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { createDymodTestWorldbook, createDymodTestPackage, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const [regexPath, outputPath] = process.argv.slice(2);
if (!regexPath || !outputPath) throw new Error('Usage: creator-install-fixture.ts <compiled Regex JSON> <output JSON>');
const regex = regexEntrySchemaV1.parse(JSON.parse(await readFile(regexPath, 'utf8')));
// The retired card component's only member is the reviewed built-in creator Regex.
const historicalCreatorComponentId = 'daoyuan.character_creator';
const creatorEntryIds = new Set((await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot)))
  .map(({ card }) => z.tuple([z.string()]).parse(card.entryGroups.find(group => group.id === historicalCreatorComponentId)?.memberEntryIds)[0]));
if (creatorEntryIds.size !== 1) throw new Error('The built-in creator Regex must keep one stable entry ID');
const target = { packageId: DAOYUAN_CORE_ID, entryId: [...creatorEntryIds][0]! };
const regexSchema = workshopPatchedEntryContentSchema('regex', 'published');
const identityPointers = workshopEntryIdentityPointers('regex');
// Each core's exact published original, from its registered card source.
const originals = await Promise.all(OPENING_CORE_VERSIONS.map(async version => {
  const core = await loadPublishedCardCoreSnapshot(version);
  const original = deriveRegisteredCardSourceOriginals(core, JSON.parse(await readFile(catalogDataCardSourcePath(version), 'utf8'))).original(target.entryId);
  if (original?.status !== 'available' || original.kind !== 'regex') throw new Error(`The built-in creator original of ${version} is unavailable`);
  return { version, content: original.content as Readonly<Record<string, WorkshopEntryPatchJson>> };
}));
// The compiled creator replaces the built-in body in place; the original's identity stays.
const patched = (original: Readonly<Record<string, WorkshopEntryPatchJson>>) => ({ ...regex, id: original.id, scriptName: original.scriptName }) as WorkshopEntryPatchJson;
const latest = originals.at(-1)!;
const patch = generateWorkshopEntryPatch(latest.content, patched(latest.content));
const trustedCatalog = await createPublishedWorkshopTrustedCatalogLoader({ loadTrustedPackages: async () => [] })(null);
const coreRange = OPENING_CORE_VERSIONS.join(' || ');
const regularId = '01890d57-02d8-7cc1-98a1-123456789abd';
const textEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
const bookTarget = { packageId: createDymodTestPackage().id + '_regular', entryId: `entry_${regularId}` };
const book = { displayName: 'Retained ordinary content', worldbook: createDymodTestWorldbook(), images: [] };
const editedBook = { ...book, worldbook: { ...book.worldbook, content: 'Snow falls over DaoYuan.\n梅花开了。' } };
const textEdit = generateWorkshopEntryEdits(book, editedBook, '1.0.0');
const bookHash = (content: typeof book) => workshopReplacementContentSha256({ target: bookTarget, kind: 'worldbook', content });
const packages = [];
for (const kind of ['regular', 'creator'] as const) {
  const fixture = createDymodTestBuild();
  const recordId = kind === 'creator' ? dymodTestPackageRecordId : regularId;
  const entryId = `entry_${recordId}`;
  const identity = { ...fixture.packageIdentity, id: `${fixture.packageIdentity.id}_${kind}`, name: `${fixture.packageIdentity.name}_${kind}`, displayName: kind === 'creator' ? 'Compiled creator acceptance' : 'Retained ordinary content' };
  const content = submissionContentDataSchema.parse({
    package: identity, summary: 'Disposable native installation acceptance', tags: ['utility'],
    dependencies: { [DAOYUAN_CORE_ID]: coreRange, ...(kind === 'creator' && { [bookTarget.packageId]: '1.0.0' }) }, conflicts: {},
    contentVersion: dymodTestContentVersion,
    entries: kind === 'creator' ? {
      [entryId]: { type: 'regex', operation: 'replace', target, patch },
      [textEntryId]: { type: 'worldbook', operation: 'replace', target: bookTarget, ...textEdit },
    } : { [entryId]: { type: 'worldbook', operation: 'add', content: book } },
    // A replacement owns no ordering slot.
    openingPresets: {}, ordering: { worldbookOrder: kind === 'regular' ? [entryId] : [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] }, readme: null, styles: {}, assets: {},
  });
  const compiled = compileDymodContent({ submissionContent: content, verifiedPublicBlobs: [] });
  const built = await buildDymodArchive(compiled, { ...fixture.options, verificationContext: { ...fixture.options.verificationContext, expectedPackage: content.package, packageRecordId: recordId, trustedCatalog } });
  // The ReleaseDocument follows the signed Manifest's version and entry-content tag, as the projector does.
  const contentVersion = compiled.manifestVersion === 2 ? 1 : compiled.manifestPayloadSource.contentVersion;
  const document = await identifyReleaseDocument(encodeReleaseDocumentWireAt(compiled.manifestVersion, { schemaVersion: compiled.manifestVersion === 4 ? 4 : 3, contentVersion, package: content.package, summary: content.summary, tags: content.tags,
    artifact: { sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, dependencies: content.dependencies, conflicts: content.conflicts,
    entries: compiled.entries as ReleaseDocument['entries'], openingPresets: {}, ordering: content.ordering, readme: null, styles: {}, assets: {} }));
  packages.unshift({ kind, recordId, entryId, contentVersion, content, built, document });
  if (kind === 'regular') {
    trustedCatalog.packages.push({
      id: identity.id, type: 'mod', availability: 'available',
      releases: [{
        version: identity.version, contentVersion: 1, availability: 'available', artifactSha256: built.artifactSha256,
        blobIds: [], dependencies: content.dependencies, conflicts: {}, entries: [{ entryId, kind: 'worldbook', defaultEnabled: true }],
      }],
    });
  }
}
const creator = packages.find(pkg => pkg.kind === 'creator')!;
if (creator.contentVersion !== 5) throw new Error('A text patch requires entry-content 5');
const directory = await identifyOpeningDirectory({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
const now = Date.now();
const manifests = (await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot))).map(({ published }) => published.data);
const index = encodeRegistryIndexWire({ schemaVersion: RegistryIndexSchemaVersion, cardManifests: manifests, openingDirectory: openingDirectoryLocator(directory), packages: packages.map(pkg => ({
  packageId: pkg.content.package.id, type: 'mod', publisher: { publisherId: pkg.content.package.type === 'mod' ? pkg.content.package.publisherId : '', currentDisplayName: 'Local acceptance', currentAvatarUrl: null }, availability: 'available',
  releases: [{ contentVersion: pkg.contentVersion, version: '1.0.0', availability: 'available', displayName: pkg.content.package.displayName, summary: pkg.content.summary, tags: pkg.content.tags, publishedAt: new Date(now - 1000).toISOString(),
    artifact: { sha256: pkg.built.artifactSha256, byteLength: pkg.built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, dependencies: pkg.content.dependencies, conflicts: pkg.content.conflicts, thumbnail: null,
    // Release counts count replacements with additions.
    counts: { dependencies: Object.keys(pkg.content.dependencies).length, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: pkg.kind === 'creator' ? 1 : 0, scriptEntries: 0, openingPresets: 0, styles: 0, assets: 0 },
    releaseDocument: { pathname: `packages/${pkg.recordId}/releases/1.0.0/release-document.json`, sha256: pkg.document.sha256, byteLength: pkg.document.byteLength, mediaType: 'application/json' } }],
})) });
const indexIdentity = await identifyRegistryIndex(index);
const pair = generateKeyPairSync('ed25519');
const keyId = 'creator-install-fixture-v1';
const signed = createEd25519RegistrySnapshotDescriptorSignerV1({ trustDomain: 'preview', keyId, privateKey: pair.privateKey }).sign({ trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: now - 1000, contentBaseUrl: 'https://creator-install-fixture.invalid/', indexIdentity: { sha256: indexIdentity.sha256, byteLength: indexIdentity.byteLength } });
initSync({ module: await readFile(new URL('../../../../packages/previewer/generated/resolver/workshop_resolver_bg.wasm', import.meta.url)) });
const resolver = createLocalPreviewResolverV1({ registryIndex: await verifyRegistryIndexCanonicalBytes(indexIdentity.bytes), kernel: createJsonLocalPreviewSolverKernelV1({ solveJson, memoryByteLength: () => 0 }) });
const resolutions = [];
for (const original of originals) {
  for (const installed of [true, false]) {
    const selectedPackages = packages.filter(pkg => installed || pkg.kind === 'regular');
    const result = await resolver.resolve({ schemaVersion: 2, actionId: `fixture_${original.version.replaceAll('.', '_')}_${installed}`, sessionRevision: 1, operation: 'reconcile', coreVersion: original.version,
      packages: selectedPackages.map(pkg => ({ packageId: pkg.content.package.id, proposedVersion: '1.0.0', installedPreference: null, hardPin: null, provenance: 'user' })), hardExclusions: [],
    });
    if (result.status !== 'resolved') throw new Error(`Resolver rejected ${original.version}/${installed}: ${JSON.stringify(result)}`);
    if (result.packages.some(pkg => pkg.packageId === creator.content.package.id) !== installed) throw new Error('Creator installation was not resolved');
  }
  // The expected content a plan names: the creator patch merged on this core's original, or the original once it leaves.
  const merged = createWorkshopEntryPatchMerger({ original: original.content, identityPointers, contentSchema: regexSchema })([{ packageId: creator.content.package.id, version: '1.0.0', entryId: creator.entryId, loadOrder: 0, patch }]);
  if (merged.status !== 'merged') throw new Error(`The creator patch does not apply to ${original.version}: ${JSON.stringify(merged)}`);
  if (!canonicalJsonEquals(merged.content, patched(original.content))) throw new Error(`The creator patch does not yield the compiled creator on ${original.version}`);
  resolutions.push({ version: original.version, creatorEntryIds: [target.entryId],
    installed: { contentSha256: await workshopReplacementContentSha256({ target, kind: 'regex', content: merged.content }) },
    restored: { contentSha256: await workshopReplacementContentSha256({ target, kind: 'regex', content: original.content }) } });
}
const key = (value: string) => ({ algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value });
const fixture = { schemaVersion: 3, kind: 'daoyuan-creator-native-install',
  book: { target: bookTarget, textEntryId, installed: await bookHash(editedBook), restored: await bookHash(book) }, publicKeyRegistry: { schemaVersion: 1, data: { trustDomain: 'preview', keys: { [keyId]: key(z.string().parse(pair.publicKey.export({ format: 'jwk' }).x)), [dymodTestSigningKeyId]: key(dymodTestPublicKeyValue) } } },
  registry: { trustDomain: 'preview', generation: '1', indexSha256: indexIdentity.sha256 }, descriptorBytes: [...signed.identity.bytes], indexBytes: [...indexIdentity.bytes], target, resolutions,
  packages: packages.map(pkg => ({ kind: pkg.kind, entryId: pkg.entryId, contentVersion: pkg.contentVersion, release: { packageId: pkg.content.package.id, version: '1.0.0', artifact: { sha256: pkg.built.artifactSha256, byteLength: pkg.built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, releaseDocumentSha256: pkg.document.sha256 }, artifactBytes: [...pkg.built.artifactBytes], releaseDocumentBytes: [...pkg.document.bytes] })) };
await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await writeFile(outputPath, JSON.stringify(fixture));
process.stdout.write(`Created local signed native-install inputs: ${path.resolve(outputPath)}\n`);
