/** Local CLI fixture: signed script packages for the real Scripts controller; no remote writes. */
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  decodeReleaseDocumentWire,
  encodeReleaseDocumentWireAt,
  identifyReleaseDocument,
  releaseDocumentCounts,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import { encodeRegistryIndexWire, identifyRegistryIndex, RegistryIndexSchemaVersion, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@daoyuan/registry/server/publication/signer';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { workshopAddedEntries } from '@daoyuan/domain/entry-content/facts';
import { submissionContentDataSchema, type SubmissionContentData } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild, dymodTestPublicKeyValue, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const [outputPath] = process.argv.slice(2);
if (!outputPath) throw new Error('Usage: script-install-fixture.ts <output JSON>');

/**
 * Each script records when Helper started it, then changes its own `data`
 * and buttons through Helper's script APIs, as an ordinary script may.
 */
function script(name: string, release: string, enabled: boolean, columns: number) {
  return {
    name,
    enabled,
    content: [
      `(window.parent.__daoyuanScriptStarts ??= []).push({ id: getScriptId(), release: '${release}', at: performance.timeOrigin + performance.now() });`,
      `insertOrAssignVariables({ startup: { release: '${release}' } }, { type: 'script' });`,
      `replaceScriptButtons([{ name: 'Started ${release}', visible: true }]);`,
    ].join('\n'),
    info: `${name} ${release}`,
    button: { enabled: true, buttons: [{ name: `Refresh ${release}`, visible: true }] },
    data: { release, layout: { columns } },
    export_with: { data: true, button: true },
  };
}

const entryIds = {
  panel: 'entry_01890d57-02d8-7cc1-98a1-1234567890a1',
  tracker: 'entry_01890d57-02d8-7cc1-98a1-1234567890a2',
  worldbook: 'entry_01890d57-02d8-7cc1-98a1-1234567890b1',
  regex: 'entry_01890d57-02d8-7cc1-98a1-1234567890b2',
  mixedScript: 'entry_01890d57-02d8-7cc1-98a1-1234567890b3',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const releases = [
  { key: 'scripts@1.0.0', name: 'script_only', recordId: '01890d57-02d8-7cc1-98a1-1234567890c1', version: '1.0.0' },
  { key: 'scripts@1.1.0', name: 'script_only', recordId: '01890d57-02d8-7cc1-98a1-1234567890c1', version: '1.1.0' },
  { key: 'mixed@1.0.0', name: 'mixed', recordId: '01890d57-02d8-7cc1-98a1-1234567890c2', version: '1.0.0' },
] as const;

function content(release: typeof releases[number]): SubmissionContentData {
  const ordering = { worldbookOrder: [] as string[], regexOrder: [] as string[], styleOrder: [], openingPresetOrder: [], scriptOrder: [] as string[] };
  const entries: SubmissionContentData['entries'] = {};
  if (release.name === 'script_only') {
    const columns = release.version === '1.0.0' ? 1 : 2;
    entries[entryIds.panel] = { type: 'script', operation: 'add', content: script('Status panel', release.version, true, columns) };
    // The author default is off; the reviewed target decides the installed switch.
    entries[entryIds.tracker] = { type: 'script', operation: 'add', content: script('Visit tracker', release.version, false, columns) };
    ordering.scriptOrder.push(entryIds.panel, entryIds.tracker);
  } else {
    entries[entryIds.worldbook] = { type: 'worldbook', operation: 'add', content: { displayName: 'Mixed lore', worldbook: createDymodTestWorldbook(), images: [] } };
    entries[entryIds.regex] = { type: 'regex', operation: 'add', content: {
      id: '7d7c3c1e-5b2a-4f0e-9c1d-2a3b4c5d6e7f', scriptName: 'Mixed marker', disabled: false, runOnEdit: false,
      findRegex: '/\\[MIXED\\]/gu', trimStrings: [], replaceString: 'mixed-1.0.0', placement: [2 as const],
      substituteRegex: 0, minDepth: null, maxDepth: null, markdownOnly: true, promptOnly: false,
    } };
    entries[entryIds.mixedScript] = { type: 'script', operation: 'add', content: script('Mixed helper', release.version, true, 3) };
    ordering.worldbookOrder.push(entryIds.worldbook);
    ordering.regexOrder.push(entryIds.regex);
    ordering.scriptOrder.push(entryIds.mixedScript);
  }
  return submissionContentDataSchema.parse({
    package: { type: 'mod', id: `mod:${publisherId}.${release.name}`, name: `${publisherId}.${release.name}`, version: release.version, displayName: `Script acceptance ${release.name}`, publisherId },
    summary: 'Disposable native script installation acceptance', tags: ['utility'],
    // A new package depends on the card as its one core.
    dependencies: { 'daoyuan.core': OPENING_CORE_VERSIONS.join(' || ') }, conflicts: {},
    contentVersion: dymodTestContentVersion, entries, openingPresets: {}, ordering, readme: null, styles: {}, assets: {},
  });
}

const manifests = (await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot))).map(({ published }) => published.data);
const trustedCatalog = await createPublishedWorkshopTrustedCatalogLoader({ loadTrustedPackages: async () => [] })(null);
const built = await Promise.all(releases.map(async release => {
  const fixture = createDymodTestBuild();
  const submission = content(release);
  const compiled = compileDymodContent({ submissionContent: submission, verifiedPublicBlobs: [] });
  const archive = await buildDymodArchive(compiled, { ...fixture.options, verificationContext: { ...fixture.options.verificationContext, expectedPackage: submission.package, packageRecordId: release.recordId, trustedCatalog } });
  // The ReleaseDocument follows the signed Manifest's version and entry-content tag, as the projector does.
  const document = await identifyReleaseDocument(encodeReleaseDocumentWireAt(compiled.manifestVersion, {
    schemaVersion: compiled.manifestVersion === 4 ? 4 : 3, contentVersion: compiled.manifestVersion === 2 ? 1 : compiled.manifestPayloadSource.contentVersion,
    package: submission.package, summary: submission.summary, tags: submission.tags,
    artifact: { sha256: archive.artifactSha256, byteLength: archive.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' },
    dependencies: submission.dependencies, conflicts: submission.conflicts, entries: compiled.entries as ReleaseDocument['entries'], openingPresets: {},
    ordering: submission.ordering, readme: null, styles: {}, assets: {} }));
  return { release, submission, archive, document, current: decodeReleaseDocumentWire(JSON.parse(new TextDecoder().decode(document.bytes))) };
}));
const directory = await identifyOpeningDirectory({ schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } });
const now = Date.now();
const index: RegistryIndex = {
  // The current Index; the encoder down-levels it to the lowest version that represents it.
  schemaVersion: RegistryIndexSchemaVersion, cardManifests: manifests, openingDirectory: openingDirectoryLocator(directory),
  packages: ['mixed', 'script_only'].map(name => {
    const members = built.filter(item => item.release.name === name).reverse();
    const first = members[0]!;
    return {
      packageId: first.submission.package.id, type: 'mod' as const, availability: 'available' as const,
      publisher: { publisherId, currentDisplayName: 'Local acceptance', currentAvatarUrl: null },
      releases: members.map(({ release, submission, archive, document, current }) => ({
        version: release.version, availability: 'available' as const, displayName: submission.package.displayName,
        summary: submission.summary, tags: submission.tags, publishedAt: new Date(now - 1000).toISOString(),
        contentVersion: current.contentVersion, counts: releaseDocumentCounts(current),
        dependencies: submission.dependencies, conflicts: submission.conflicts, thumbnail: null,
        artifact: { sha256: archive.artifactSha256, byteLength: archive.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' as const },
        releaseDocument: { pathname: `packages/${release.recordId}/releases/${release.version}/release-document.json`, sha256: document.sha256, byteLength: document.byteLength, mediaType: 'application/json' as const },
      })),
    };
  }),
} as RegistryIndex;
const indexWire = encodeRegistryIndexWire(index);
const indexIdentity = await identifyRegistryIndex(indexWire);
const pair = generateKeyPairSync('ed25519');
const keyId = 'script-install-fixture-v1';
const signed = createEd25519RegistrySnapshotDescriptorSignerV1({ trustDomain: 'preview', keyId, privateKey: pair.privateKey }).sign({ trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: now - 1000, contentBaseUrl: 'https://script-install-fixture.invalid/', indexIdentity: { sha256: indexIdentity.sha256, byteLength: indexIdentity.byteLength } });
const key = (value: string) => ({ algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value });
const fixture = {
  schemaVersion: 1, kind: 'daoyuan-script-native-install',
  publicKeyRegistry: { schemaVersion: 1, data: { trustDomain: 'preview', keys: { [keyId]: key(z.string().parse(pair.publicKey.export({ format: 'jwk' }).x)), [dymodTestSigningKeyId]: key(dymodTestPublicKeyValue) } } },
  registry: { trustDomain: 'preview', generation: '1', indexSha256: indexIdentity.sha256 },
  descriptorBytes: [...signed.identity.bytes], indexBytes: [...indexIdentity.bytes], entryIds,
  releases: built.map(({ release, submission, archive, document }) => ({
    key: release.key,
    release: { packageId: submission.package.id, version: release.version, artifact: { sha256: archive.artifactSha256, byteLength: archive.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' }, releaseDocumentSha256: document.sha256 },
    entries: workshopAddedEntries(submission.entries).map(([entryId, entry]) => ({ entryId, kind: entry.type, content: entry.content })),
    artifactBytes: [...archive.artifactBytes], releaseDocumentBytes: [...document.bytes],
  })),
};
await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await writeFile(outputPath, JSON.stringify(fixture));
process.stdout.write(`Created local signed script install inputs: ${path.resolve(outputPath)} (Index v${indexWire.schemaVersion})\n`);
