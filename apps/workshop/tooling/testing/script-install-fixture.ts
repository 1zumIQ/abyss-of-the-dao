/** Local CLI fixture: signed script packages for the real Scripts controller; no remote writes. */
import { createHash } from 'node:crypto';
import { buildInstallPreview } from './install-build';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import { createInstallRegistrySigner, installRelease } from './install-release';
import { encodeVerifiedRegistryIndex, RegistryIndexSchemaVersion, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import {
  loadPublishedTrustedCardManifests,
} from '@daoyuan/validation/resolution/server/published-catalog';
import { workshopAddedEntries } from '@daoyuan/domain/entry-content/facts';
import { submissionContentDataSchema, type SubmissionContentData } from '@daoyuan/domain/submission/content';
import { createDymodTestBuild } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

const [outputPath, size] = process.argv.slice(2);
if (!outputPath || (size && size !== '--heavy')) throw new Error('Usage: script-install-fixture.ts <output JSON> [--heavy]');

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
      // Reproducible, high-entropy script payload for the #1308 large installation.
      ...(size === '--heavy' ? [`/*${createHash('shake256', { outputLength: 3_375_000 }).update(name + release).digest('base64url')}*/`] : []),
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
    dependencies: { [DAOYUAN_CORE_ID]: OPENING_CORE_VERSIONS.join(' || ') }, conflicts: {},
    contentVersion: dymodTestContentVersion, entries, openingPresets: {}, ordering, readme: null, styles: {}, assets: {},
  });
}

const manifests = (await Promise.all(OPENING_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot))).map(({ published }) => published.data);
const trustedCatalog = { cardManifests: [...await loadPublishedTrustedCardManifests()], packages: [] };
const built = await Promise.all(releases.map(async release => {
  const fixture = createDymodTestBuild();
  const submission = content(release);
  const compiled = compileDymodContent({ submissionContent: submission, verifiedPublicBlobs: [] });
  const archive = await buildDymodArchive(compiled, { ...fixture.options, verificationContext: { ...fixture.options.verificationContext, expectedPackage: submission.package, packageRecordId: release.recordId, trustedCatalog } });
  return { release, submission, archive, ...await installRelease(submission, compiled, archive) };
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
      releases: members.map(({ release, submission, artifact, document, contentVersion, counts }) => ({
        version: release.version, availability: 'available' as const, displayName: submission.package.displayName,
        summary: submission.summary, tags: submission.tags, publishedAt: new Date(now - 1000).toISOString(),
        contentVersion, counts,
        dependencies: submission.dependencies, conflicts: submission.conflicts, thumbnail: null,
        artifact,
        releaseDocument: { pathname: `packages/${release.recordId}/releases/${release.version}/release-document.json`, sha256: document.sha256, byteLength: document.byteLength, mediaType: 'application/json' as const },
      })),
    };
  }),
} as RegistryIndex;
const { identity, sourceSchemaVersion } = await encodeVerifiedRegistryIndex(index);
const signRegistry = createInstallRegistrySigner('script');
const fixture = {
  kind: 'daoyuan-script-native-install', ...signRegistry(identity, now), entryIds,
  packages: built.map(({ release, submission, archive, document }) => ({
    key: release.key,
    packageId: submission.package.id, version: release.version,
    pathname: `packages/${release.recordId}/releases/${release.version}/release-document.json`,
    entries: workshopAddedEntries(submission.entries).map(([entryId, entry]) => ({ entryId, content: entry.content })),
    artifactBytes: [...archive.artifactBytes], releaseDocumentBytes: [...document.bytes],
  })),
};
await mkdir(path.dirname(path.resolve(outputPath)), { recursive: true });
await buildInstallPreview(outputPath, fixture);
await writeFile(outputPath, JSON.stringify(fixture));
process.stdout.write(`Created local signed script install inputs: ${path.resolve(outputPath)} (Index v${sourceSchemaVersion})\n`);
