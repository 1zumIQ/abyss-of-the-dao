import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/rules/tavern-projection';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import { DYMOD_MAX_ARTIFACT_BYTES, DYMOD_MAX_ENTRY_DOCUMENT_BYTES } from '@daoyuan/domain/dymod/build-profile';
import { buildDymodArchive, readDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { createLocalPreviewResolverV1 } from '@daoyuan/previewer/domain/resolver/adapter';
import { createJsonLocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import { encodeRegistryCanonicalJson, registryIndexWireSchemaV2, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { encodeReleaseDocumentWireAt, identifyReleaseDocument, type ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestEntryId, dymodTestPackageRecordId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const execFileAsync = promisify(execFile);
const workshopRoot = fileURLToPath(new URL('../../', import.meta.url));
const scriptsRoot = path.resolve(workshopRoot, '../scripts');
const mvuId = 'daoyuan.worldbook.core.mvu';
const creatorId = 'daoyuan.character_creator';
const supportedMvuRange = '5.2.0 || 5.3.0';
let outputDirectory: string;
let compiledFixture: Awaited<ReturnType<typeof createCompiledFixture>>;

async function createCompiledFixture() {
  outputDirectory = await mkdtemp(path.join(tmpdir(), 'daoyuan-creator-install-'));
  // Exercise the existing CLI delivery boundary, without importing another app's source.
  await execFileAsync(path.join(scriptsRoot, 'node_modules/.bin/tsx'), [
    'tooling/build/build-character-creator.ts', '--workshop-origin', 'https://workshop.example',
    '--out-dir', outputDirectory, '--skip-debug',
  ], {cwd: scriptsRoot, timeout: 60_000, maxBuffer: 1024 * 1024});
  const raw: unknown = JSON.parse(await readFile(path.join(outputDirectory, 'character-creator.regex.json'), 'utf8'));
  const regex = regexEntrySchemaV1.parse(raw);
  const fixture = createDymodTestBuild();
  const content = submissionContentDataSchema.parse({
    package: fixture.packageIdentity,
    summary: 'Compiled character creator installation regression', tags: ['utility'],
    dependencies: {[mvuId]: supportedMvuRange}, conflicts: {[creatorId]: '*'},
    contentVersion: dymodTestContentVersion, entries: {[dymodTestEntryId]: {type: 'regex', content: regex}}, openingPresets: {},
    ordering: {worldbookOrder: [], regexOrder: [dymodTestEntryId], styleOrder: [], openingPresetOrder: [], scriptOrder: []},
    readme: null, styles: {}, assets: {},
  });
  const trustedCatalog = await createPublishedWorkshopTrustedCatalogLoader({loadTrustedPackages: async () => []})(null);
  const options = {...fixture.options, verificationContext: {...fixture.options.verificationContext, trustedCatalog}};
  const compiled = compileDymodContent({submissionContent: content, verifiedPublicBlobs: []});
  const built = await buildDymodArchive(compiled, options);
  const verified = await readDymodArchive(built.artifactBytes, {...options, expectedArtifactSha256: built.artifactSha256});
  // An imageless EC 1 release down-levels to Manifest v2; its ReleaseDocument follows the signed version, as the projector does.
  expect(compiled.manifestVersion).toBe(2);
  const documentIdentity = await identifyReleaseDocument(encodeReleaseDocumentWireAt(compiled.manifestVersion, {
    schemaVersion: compiled.manifestVersion === 4 ? 4 : 3, contentVersion: compiled.manifestVersion === 2 ? 1 : compiled.manifestPayloadSource.contentVersion, package: content.package, summary: content.summary, tags: content.tags,
    artifact: {sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip'},
    dependencies: content.dependencies, conflicts: content.conflicts, entries: compiled.entries as ReleaseDocument['entries'], openingPresets: {},
    ordering: content.ordering, readme: null, styles: {}, assets: {},
  }));
  return {regex, content, built, verified, documentIdentity};
}

beforeAll(async () => {
  const bytes = await readFile(path.resolve(workshopRoot, '../../packages/previewer/generated/resolver/workshop_resolver_bg.wasm'));
  initSync({module: bytes});
  compiledFixture = await createCompiledFixture();
}, 90_000);
afterAll(async () => {
  if (outputDirectory) await rm(outputDirectory, {recursive: true, force: true});
});

describe('compiled character creator Workshop installation', () => {
  it('accepts the actual bundled Regex through signed archive and Tavern projection without losing its body', () => {
    const {regex, built, verified} = compiledFixture;
    const document = verified.files.find(file => file.path === `regex/${dymodTestEntryId}.json`);
    expect(document!.bytes.byteLength).toBeLessThanOrEqual(DYMOD_MAX_ENTRY_DOCUMENT_BYTES);
    expect(built.artifactBytes.byteLength).toBeLessThanOrEqual(DYMOD_MAX_ARTIFACT_BYTES);
    const archived = regexEntrySchemaV1.parse(JSON.parse(new TextDecoder().decode(document!.bytes)));
    expect(archived).toEqual(regex);
    expect(verified.manifest.payload.dependencies).toEqual({[mvuId]: supportedMvuRange});
    expect(verified.manifest.payload.conflicts).toEqual({[creatorId]: '*'});
    expect(verified.manifest.payload.entries[dymodTestEntryId]).toMatchObject({type: 'regex', defaultEnabled: true});
    const target = projectWorkshopDymodRegexToTavernV2(archived, '[MOD][Compiled Creator][1.0.0][重塑仙缘]', regex.id, true);
    expect(target).toMatchObject({enabled: true, replaceString: regex.replaceString, runOnEdit: true});
    // Tavern uses the slash-command placement for pending narrator messages.
    expect(target.source).toEqual({userInput: false, aiOutput: true, slashCommand: true, worldInfo: false, reasoning: false});
  });

  it.each(['5.2.0', '5.3.0'] as const)('uses ordinary component conflict replacement on the real %s catalog', async coreVersion => {
    const {content, built, documentIdentity} = compiledFixture;
    const manifest = await loadPublishedCardManifest(coreVersion);
    const oldCreator = manifest.components.find(component => component.id === creatorId);
    expect(oldCreator).toMatchObject({required: false});
    const directory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
    const index = registryIndexWireSchemaV2.parse({
      schemaVersion: 2, cardManifests: [manifest], openingDirectory: openingDirectoryLocator(directory),
      packages: [{packageId: content.package.id, type: 'mod', publisher: {publisherId: content.package.type === 'mod' ? content.package.publisherId : '', currentDisplayName: 'Creator fixture', currentAvatarUrl: null}, availability: 'available', releases: [{
        version: content.package.version, availability: 'available', displayName: content.package.displayName, summary: content.summary, tags: content.tags, publishedAt: '2026-09-06T00:00:00.000Z',
        artifact: {sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip'},
        dependencies: content.dependencies, conflicts: content.conflicts, thumbnail: null,
        counts: {dependencies: 1, conflicts: 1, worldbookEntries: 0, characterEntries: 0, regexEntries: 1, openingPresets: 0, styles: 0, assets: 0},
        releaseDocument: {pathname: `packages/${dymodTestPackageRecordId}/releases/1.0.0/release-document.json`, sha256: documentIdentity.sha256, byteLength: documentIdentity.byteLength, mediaType: 'application/json'},
      }]}],
    });
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(encodeRegistryCanonicalJson(registryIndexWireSchemaV2, index).bytes);
    const resolver = createLocalPreviewResolverV1({registryIndex: verifiedIndex, kernel: createJsonLocalPreviewSolverKernelV1({solveJson, memoryByteLength: () => 0})});
    const result = await resolver.resolve({
      schemaVersion: 1, actionId: 'install-compiled-creator', sessionRevision: 1, operation: 'reconcile', coreVersion,
      availableComponents: manifest.components.map(component => ({componentId: component.id, version: coreVersion})),
      rootComponents: manifest.components.filter(component => component.required).map(component => component.id),
      preferredComponents: [creatorId, mvuId], excludedComponents: [], implementationPreferences: [],
      packages: [{packageId: content.package.id, proposedVersion: '1.0.0', installedPreference: null, hardPin: null, provenance: 'user'}], hardExclusions: [],
    });
    expect(result.status).toBe('resolved');
    if (result.status !== 'resolved') throw new Error('Expected installable compiled creator');
    expect(result.components).toContainEqual({componentId: mvuId, version: coreVersion});
    expect(result.components.some(component => component.componentId === creatorId)).toBe(false);
    expect(result.packages).toContainEqual(expect.objectContaining({packageId: content.package.id, version: '1.0.0', artifactSha256: built.artifactSha256}));
  });
});
