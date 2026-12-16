import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { projectWorkshopDymodRegexToTavernV2 } from '@daoyuan/rules/tavern-projection';
import { loadPublishedCardCoreSnapshot, loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { deriveRegisteredCardSourceOriginals } from '@daoyuan/card-data/source-originals';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { workshopPatchedEntryContentSchemaAt } from '@daoyuan/domain/entry-content';
import { workshopEntryIdentityPointers } from '@daoyuan/domain/entry-content/facts';
import { regexEntrySchemaV1 } from '@daoyuan/domain/entry-content/kind-content';
import {
  evaluateWorkshopEntryPatch,
  generateWorkshopEntryPatch,
  DAOYUAN_CORE_ID,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import { DYMOD_MAX_ARTIFACT_BYTES, DYMOD_MAX_ENTRY_DOCUMENT_BYTES } from '@daoyuan/domain/dymod/build-profile';
import { dymodReplacementDocumentSchema } from '@daoyuan/domain/dymod/manifest-wire';
import { buildDymodArchive, readDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { createLocalPreviewResolverV1 } from '@daoyuan/previewer/domain/resolver/adapter';
import { createJsonLocalPreviewSolverKernelV1 } from '@daoyuan/previewer/domain/resolver/kernel';
import { encodeRegistryIndexWire, RegistryIndexSchemaVersion, verifyRegistryIndexCanonicalBytes } from '@daoyuan/domain/registry/snapshot';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { encodeReleaseDocumentWireAt, identifyReleaseDocument, type ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestEntryId, dymodTestPackageRecordId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const execFileAsync = promisify(execFile);
const workshopRoot = fileURLToPath(new URL('../../', import.meta.url));
const scriptsRoot = path.resolve(workshopRoot, '../scripts');
// The retired card component's only member is the reviewed built-in creator Regex.
const historicalCreatorComponentId = 'daoyuan.character_creator';
const supportedCoreVersions = ['5.2.0', '5.3.0'] as const;
const supportedCoreRange = supportedCoreVersions.join(' || ');
const regexSchema = workshopPatchedEntryContentSchemaAt(dymodTestContentVersion, 'regex', 'published');
let outputDirectory: string;
let compiledFixture: Awaited<ReturnType<typeof createCompiledFixture>>;

type RegexContent = Readonly<Record<string, WorkshopEntryPatchJson>>;

/** The exact published original of the built-in creator of one core, from its registered card source. */
async function builtInCreatorOriginal(coreVersion: string) {
  const manifest = await loadPublishedCardManifest(coreVersion);
  const members = manifest.components.find(component => component.id === historicalCreatorComponentId)?.memberEntryIds;
  expect(members).toHaveLength(1);
  const entryId = members![0]!;
  const core = await loadPublishedCardCoreSnapshot(coreVersion);
  const original = deriveRegisteredCardSourceOriginals(core, JSON.parse(await readFile(catalogDataCardSourcePath(coreVersion), 'utf8')))
    .original(entryId);
  if (original?.status !== 'available' || original.kind !== 'regex') throw new Error(`The built-in creator of ${coreVersion} is unavailable`);
  return { entryId, content: original.content as RegexContent };
}

/** The compiled creator in place of the built-in creator: its body, the original's identity. */
function patchedCreator(regex: RegexContent, original: RegexContent): WorkshopEntryPatchJson {
  return { ...regex, id: original.id!, scriptName: original.scriptName! };
}

async function createCompiledFixture() {
  outputDirectory = await mkdtemp(path.join(tmpdir(), 'daoyuan-creator-install-'));
  // Exercise the existing CLI delivery boundary, without importing another app's source.
  await execFileAsync(path.join(scriptsRoot, 'node_modules/.bin/tsx'), [
    'tooling/build/build-character-creator.ts', '--workshop-origin', 'https://workshop.example',
    '--out-dir', outputDirectory, '--skip-debug',
  ], {cwd: scriptsRoot, timeout: 60_000, maxBuffer: 1024 * 1024});
  const raw: unknown = JSON.parse(await readFile(path.join(outputDirectory, 'character-creator.regex.json'), 'utf8'));
  const regex = regexEntrySchemaV1.parse(raw) as unknown as RegexContent;
  const latest = await builtInCreatorOriginal(supportedCoreVersions.at(-1)!);
  const target = {packageId: DAOYUAN_CORE_ID, entryId: latest.entryId};
  const patch = generateWorkshopEntryPatch(latest.content, patchedCreator(regex, latest.content));
  const fixture = createDymodTestBuild();
  const content = submissionContentDataSchema.parse({
    package: fixture.packageIdentity,
    summary: 'Compiled character creator installation regression', tags: ['utility'],
    dependencies: {[DAOYUAN_CORE_ID]: supportedCoreRange}, conflicts: {},
    contentVersion: dymodTestContentVersion, entries: {[dymodTestEntryId]: {type: 'regex', operation: 'replace', target, patch}}, openingPresets: {},
    // A replacement owns no ordering slot.
    ordering: {worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: []},
    readme: null, styles: {}, assets: {},
  });
  const trustedCatalog = await createPublishedWorkshopTrustedCatalogLoader({loadTrustedPackages: async () => []})(null);
  const options = {...fixture.options, verificationContext: {...fixture.options.verificationContext, trustedCatalog}};
  const compiled = compileDymodContent({submissionContent: content, verifiedPublicBlobs: []});
  const built = await buildDymodArchive(compiled, options);
  const verified = await readDymodArchive(built.artifactBytes, {...options, expectedArtifactSha256: built.artifactSha256});
  // A replacement needs entry-content 4; its ReleaseDocument follows the signed Manifest version, as the projector does.
  const contentVersion = compiled.manifestVersion === 2 ? 1 : compiled.manifestPayloadSource.contentVersion;
  expect(contentVersion).toBe(4);
  const documentIdentity = await identifyReleaseDocument(encodeReleaseDocumentWireAt(compiled.manifestVersion, {
    schemaVersion: compiled.manifestVersion === 4 ? 4 : 3, contentVersion, package: content.package, summary: content.summary, tags: content.tags,
    artifact: {sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip'},
    dependencies: content.dependencies, conflicts: content.conflicts, entries: compiled.entries as ReleaseDocument['entries'], openingPresets: {},
    ordering: content.ordering, readme: null, styles: {}, assets: {},
  }));
  return {regex, target, patch, content, built, verified, documentIdentity};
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
  it('signs the creator as a replacement of the built-in creator without losing its body', () => {
    const {target, patch, built, verified} = compiledFixture;
    const document = verified.files.find(file => file.path === `regex/${dymodTestEntryId}.json`);
    expect(document!.bytes.byteLength).toBeLessThanOrEqual(DYMOD_MAX_ENTRY_DOCUMENT_BYTES);
    expect(built.artifactBytes.byteLength).toBeLessThanOrEqual(DYMOD_MAX_ARTIFACT_BYTES);
    expect(new TextDecoder().decode(document!.bytes)).toBe(requireCanonicalJson({target, patch}));
    expect(dymodReplacementDocumentSchema.parse(JSON.parse(new TextDecoder().decode(document!.bytes)))).toEqual({target, patch});
    expect(verified.manifest.payload.dependencies).toEqual({[DAOYUAN_CORE_ID]: supportedCoreRange});
    expect(verified.manifest.payload.conflicts).toEqual({});
    expect(verified.manifest.payload.entries[dymodTestEntryId]).toEqual({type: 'regex', operation: 'replace', path: `regex/${dymodTestEntryId}.json`});
  });

  it.each(supportedCoreVersions)('patches the reviewed built-in creator of %s in place into the compiled creator', async coreVersion => {
    const {regex, target, patch} = compiledFixture;
    const original = await builtInCreatorOriginal(coreVersion);
    expect(original.entryId).toBe(target.entryId);
    const evaluated = evaluateWorkshopEntryPatch({
      original: original.content, patch, identityPointers: workshopEntryIdentityPointers('regex'), contentSchema: regexSchema,
    });
    if (!evaluated.ok) throw new Error(`The creator patch does not apply: ${JSON.stringify(evaluated.failure)}`);
    // The built-in creator keeps its ID and name; its behavior is the compiled creator's.
    expect(evaluated.content).toEqual(patchedCreator(regex, original.content));
    const projected = projectWorkshopDymodRegexToTavernV2(
      evaluated.content as Parameters<typeof projectWorkshopDymodRegexToTavernV2>[0],
      String(original.content.scriptName), String(original.content.id), true,
    );
    expect(projected).toMatchObject({id: original.content.id, scriptName: original.content.scriptName, enabled: true, replaceString: regex.replaceString, runOnEdit: true});
    // Tavern uses the slash-command placement for pending narrator messages.
    expect(projected.source).toEqual({userInput: false, aiOutput: true, slashCommand: true, worldInfo: false, reasoning: false});
  });

  it.each(supportedCoreVersions)('resolves the patch-only creator release with daoyuan.core on the real %s catalog', async coreVersion => {
    const {content, built, documentIdentity} = compiledFixture;
    const manifest = await loadPublishedCardManifest(coreVersion);
    const directory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
    const index = encodeRegistryIndexWire({
      schemaVersion: RegistryIndexSchemaVersion, cardManifests: [manifest], openingDirectory: openingDirectoryLocator(directory),
      packages: [{packageId: content.package.id, type: 'mod', publisher: {publisherId: content.package.type === 'mod' ? content.package.publisherId : '', currentDisplayName: 'Creator fixture', currentAvatarUrl: null}, availability: 'available', releases: [{
        contentVersion: content.contentVersion, version: content.package.version, availability: 'available', displayName: content.package.displayName, summary: content.summary, tags: content.tags, publishedAt: '2026-09-06T00:00:00.000Z',
        artifact: {sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip'},
        dependencies: content.dependencies, conflicts: content.conflicts, thumbnail: null,
        // Release counts count replacements with additions.
        counts: {dependencies: 1, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 1, scriptEntries: 0, openingPresets: 0, styles: 0, assets: 0},
        releaseDocument: {pathname: `packages/${dymodTestPackageRecordId}/releases/1.0.0/release-document.json`, sha256: documentIdentity.sha256, byteLength: documentIdentity.byteLength, mediaType: 'application/json'},
      }]}],
    });
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(new TextEncoder().encode(requireCanonicalJson(index)));
    const resolver = createLocalPreviewResolverV1({registryIndex: verifiedIndex, kernel: createJsonLocalPreviewSolverKernelV1({solveJson, memoryByteLength: () => 0})});
    const result = await resolver.resolve({
      schemaVersion: 2, actionId: 'install-compiled-creator', sessionRevision: 1, operation: 'reconcile', coreVersion,
      packages: [{packageId: content.package.id, proposedVersion: '1.0.0', installedPreference: null, hardPin: null, provenance: 'user'}], hardExclusions: [],
    });
    if (result.status !== 'resolved') throw new Error(`Expected installable compiled creator: ${JSON.stringify(result)}`);
    expect(result.packages).toEqual([expect.objectContaining({packageId: content.package.id, version: '1.0.0', artifactSha256: built.artifactSha256})]);
  });
});
