/** Local CLI fixture: signed inputs for the real Scripts controller; no remote writes. */
import { buildInstallPreview } from './install-build';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { creatorOriginal, creatorPatch, creatorReplacements } from './creator-replacement';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  generateWorkshopEntryEdits, DAOYUAN_CORE_ID, type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { createInstallRegistrySigner, installRelease } from './install-release';
import { encodeVerifiedRegistryIndex, RegistryIndexSchemaVersion } from '@daoyuan/domain/registry/snapshot';
import {
  loadPublishedTrustedCardManifests,
} from '@daoyuan/validation/resolution/server/published-catalog';
import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestPackageRecordId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { createDymodTestWorldbook, createDymodTestPackage, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const [regexPath, outputPath] = process.argv.slice(2);
if (!regexPath || !outputPath) throw new Error('Usage: creator-install-fixture.ts <compiled Regex JSON> <output JSON>');
const regex = regexEntrySchemaV1.parse(JSON.parse(await readFile(regexPath, 'utf8')));
const variants = await creatorReplacements(CARD_MANIFEST_CORE_VERSIONS);
const signRegistry = createInstallRegistrySigner('creator');
async function buildVariant({ target, versions, dependencies }: typeof variants[number]) {
  const patch = creatorPatch(regex as unknown as Record<string, WorkshopEntryPatchJson>, await creatorOriginal(versions.at(-1)!, target.entryId));
  const trustedCatalog: TrustedCatalogSnapshotDataV2 = { cardManifests: [...await loadPublishedTrustedCardManifests()], packages: [] };
  const regularId = '01890d57-02d8-7cc1-98a1-123456789abd';
  const textEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abe';
  const bookTarget = { packageId: createDymodTestPackage().id + '_regular', entryId: `entry_${regularId}` };
  const book = { displayName: 'Retained ordinary content', worldbook: createDymodTestWorldbook(), images: [] };
  const editedBook = { ...book, worldbook: { ...book.worldbook, content: 'Snow falls over DaoYuan.\n梅花开了。' } };
  const bookVersion = createDymodTestPackage().version;
  const textEdit = generateWorkshopEntryEdits(book, editedBook, bookVersion);
  const packages = [];
  for (const kind of ['regular', 'creator'] as const) {
    const fixture = createDymodTestBuild();
    const recordId = kind === 'creator' ? dymodTestPackageRecordId : regularId;
    const entryId = `entry_${recordId}`;
    const identity = { ...fixture.packageIdentity, id: `${fixture.packageIdentity.id}_${kind}`, name: `${fixture.packageIdentity.name}_${kind}`, displayName: kind === 'creator' ? 'Compiled creator acceptance' : 'Retained ordinary content' };
    const content = submissionContentDataSchema.parse({
      package: identity, summary: 'Disposable native installation acceptance', tags: ['utility'],
      dependencies: kind === 'creator'
        ? { ...dependencies, [bookTarget.packageId]: bookVersion }
        : { [DAOYUAN_CORE_ID]: dependencies[DAOYUAN_CORE_ID] }, conflicts: {},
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
    const release = await installRelease(content, compiled, built);
    const pathname = `packages/${recordId}/releases/${identity.version}/release-document.json`;
    packages.unshift({ kind, pathname, content, built, ...release });
    if (kind === 'regular') {
      trustedCatalog.packages.push({
        id: identity.id, type: 'mod', availability: 'available',
        releases: [{
          version: identity.version, contentVersion: release.contentVersion, availability: 'available', artifactSha256: built.artifactSha256,
          blobIds: [], dependencies: content.dependencies, conflicts: {}, entries: [{ entryId, kind: 'worldbook', defaultEnabled: true }],
        }],
      });
    }
  }
  const creator = packages.find(pkg => pkg.kind === 'creator')!;
  if (creator.contentVersion !== 4) throw new Error('A text patch requires entry-content 4');
  const directory = await identifyOpeningDirectory({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
  const now = Date.now();
  const cores = await Promise.all(versions.map(loadPublishedCardCoreSnapshot));
  const manifests = cores.map(({ published }) => published.data);
  const { identity } = await encodeVerifiedRegistryIndex({ schemaVersion: RegistryIndexSchemaVersion, cardManifests: manifests, openingDirectory: openingDirectoryLocator(directory), packages: packages.map(pkg => ({
    packageId: pkg.content.package.id, type: 'mod', publisher: { publisherId: pkg.content.package.type === 'mod' ? pkg.content.package.publisherId : '', currentDisplayName: 'Local acceptance', currentAvatarUrl: null }, availability: 'available',
    releases: [{ contentVersion: pkg.contentVersion, version: pkg.content.package.version, availability: 'available', displayName: pkg.content.package.displayName, summary: pkg.content.summary, tags: pkg.content.tags, publishedAt: new Date(now - 1000).toISOString(),
      artifact: pkg.artifact, dependencies: pkg.content.dependencies, conflicts: pkg.content.conflicts, thumbnail: null,
      counts: pkg.counts,
      releaseDocument: { pathname: pkg.pathname, sha256: pkg.document.sha256, byteLength: pkg.document.byteLength, mediaType: 'application/json' } }],
  })) });
  const bindings = Object.fromEntries(cores.map(({ card }) => [
    card.coreVersion, card.entries.find(entry => entry.entryId === target.entryId)!.sourceBinding,
  ] as const));
  return { bindings, target, ...signRegistry(identity, now),
    packages: packages.map(pkg => ({
      kind: pkg.kind, packageId: pkg.content.package.id, version: pkg.content.package.version,
      pathname: pkg.pathname,
      artifactBytes: [...pkg.built.artifactBytes], releaseDocumentBytes: [...pkg.document.bytes],
    })) };
}

const fixture = { kind: 'daoyuan-creator-native-install', variants: await Promise.all(variants.map(buildVariant)) };
await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await buildInstallPreview(outputPath, fixture.variants[0]!);
await writeFile(outputPath, JSON.stringify(fixture));
process.stdout.write(`Created local signed native-install inputs: ${path.resolve(outputPath)}\n`);
