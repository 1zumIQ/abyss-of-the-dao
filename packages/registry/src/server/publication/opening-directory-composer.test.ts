import { describe, expect, it, vi } from 'vitest';

import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  decodeRegistryIndexWire,
  registryIndexWireSchemaV1,
  registryIndexWireSchemaV3,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { releaseDocumentWireSchemaV1, releaseDocumentWireSchemaV2, identifyReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';

const packageId = 'dlc:daoyuan.opening_fixture';
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const entryId = (number: number) => `entry_018f0000-0000-7000-8000-${number.toString(16).padStart(12, '0')}`;
const preset = (name: string) => ({displayName: name, scope: 'partial' as const, values: {protagonist: {name}}});

async function fixture() {
  const documents = new Map<string, Uint8Array>();
  const releases = await Promise.all(['2.0.0', '1.0.0'].map(async version => {
    const openingPresets = {[entryId(1)]: preset(`First ${version}`), [entryId(2)]: preset(`Second ${version}`)};
    const document = releaseDocumentWireSchemaV2.parse({
      schemaVersion: 2, package: {type: 'dlc', id: packageId, name: 'daoyuan.opening_fixture', version, displayName: '开局合集'},
      summary: 'Opening preset fixture', tags: [], artifact: {sha256: 'a'.repeat(64), byteLength: 256, mediaType: 'application/vnd.daoyuan.dymod+zip'},
      dependencies: {}, conflicts: {}, entries: {}, openingPresets,
      ordering: {worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [entryId(2), entryId(1)]},
      readme: null, styles: {}, assets: {},
    });
    const identity = await identifyReleaseDocument(document);
    const pathname = `packages/${packageRecordId}/releases/${version}/release-document.json`;
    documents.set(pathname, identity.bytes);
    return {
      version, displayName: document.package.displayName, summary: 'Opening preset fixture', tags: [], publishedAt: '2026-09-06T00:00:00.000Z', availability: 'available',
      artifact: document.artifact, dependencies: {}, conflicts: {}, thumbnail: null,
      releaseDocument: {pathname, sha256: identity.sha256, byteLength: identity.byteLength, mediaType: 'application/json'},
      counts: {dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0, openingPresets: 2},
    };
  }));
  const empty = await identifyOpeningDirectory(buildOpeningDirectory([]));
  const index = decodeRegistryIndexWire(registryIndexWireSchemaV3.parse({schemaVersion: 3, cardManifests: [], openingDirectory: openingDirectoryLocator(empty), packages: [{packageId, type: 'dlc', publisher: null, availability: 'available', releases}]}));
  const readReleaseDocument = vi.fn(async (pathname: string) => {
    const bytes = documents.get(pathname);
    if (!bytes) throw new Error('Missing exact document');
    return bytes;
  });
  return {index, documents, readReleaseDocument};
}

async function multiPackageFixture(count: number) {
  const input = await fixture();
  const template = availablePackage(input.index);
  const documents = new Map<string, Uint8Array>();
  const packages = await Promise.all(Array.from({ length: count }, async (_, index) => {
    const id = `dlc:daoyuan.opening_${index}`;
    const releases = await Promise.all(template.releases.map(async release => {
      const original = JSON.parse(new TextDecoder().decode(input.documents.get(release.releaseDocument.pathname)!));
      const document = releaseDocumentWireSchemaV2.parse({ ...original, package: {
        ...original.package, id, name: `daoyuan.opening_${index}`,
      } });
      const identity = await identifyReleaseDocument(document);
      const recordId = `018f0000-0000-7000-8000-${(index + 1).toString(16).padStart(12, '0')}`;
      const pathname = `packages/${recordId}/releases/${release.version}/release-document.json`;
      documents.set(pathname, identity.bytes);
      return { ...release, releaseDocument: { ...release.releaseDocument, pathname, sha256: identity.sha256, byteLength: identity.byteLength } };
    }));
    return { ...template, packageId: id, releases };
  }));
  const index: RegistryIndex = { ...input.index, packages };
  return { index, documents };
}

function availablePackage(index: RegistryIndex) {
  const pkg = index.packages[0];
  if (pkg.availability !== 'available') throw new Error('Expected available fixture');
  return pkg;
}

describe('Registry opening directory publication projection', () => {
  it('accepts pure-data V2 releases while keeping shipped V1 schemas closed', async () => {
    const {index, documents} = await fixture();
    expect(registryIndexWireSchemaV1.safeParse({...index, schemaVersion: 1}).success).toBe(false);
    const document = JSON.parse(new TextDecoder().decode([...documents.values()][0]));
    expect(releaseDocumentWireSchemaV1.safeParse({...document, schemaVersion: 1}).success).toBe(false);
    expect(index.packages[0].releases[0].dependencies).toEqual({});
  });

  it('publishes all presets from only the newest available version in signed order', async () => {
    const input = await fixture();
    const directory = await composeRegistryOpeningDirectory(input);
    expect(directory.wire.data.sources).toEqual([{packageId, version: '2.0.0', displayName: '开局合集'}]);
    expect(directory.wire.data.presets.map(preset => preset.entryId)).toEqual([entryId(2), entryId(1)]);
    expect(directory.wire.data.atoms['protagonist.name']).toEqual([0, 1]);
    expect(input.readReleaseDocument.mock.calls.map(([pathname]) => pathname)).toEqual([availablePackage(input.index).releases[0].releaseDocument.pathname]);
  });

  it('uses verified incoming bytes before the new ReleaseDocument exists remotely', async () => {
    const input = await fixture();
    const release = availablePackage(input.index).releases[0];
    const directory = await composeRegistryOpeningDirectory({...input, incoming: {packageId, version: release.version, bytes: input.documents.get(release.releaseDocument.pathname)!}});
    expect(directory.wire.data.presets).toHaveLength(2);
    expect(input.readReleaseDocument).not.toHaveBeenCalled();
  });

  it('does not fall back when the latest version removes presets; yank, withdrawal and restore follow visibility', async () => {
    const input = await fixture();
    const original = await composeRegistryOpeningDirectory(input);
    const pkg = availablePackage(input.index);
    const withoutPresets: RegistryIndex = {...input.index, packages: [{...pkg, releases: [{...pkg.releases[0], counts: {...pkg.releases[0].counts, openingPresets: 0, regexEntries: 1}}, pkg.releases[1]]}]};
    input.readReleaseDocument.mockClear();
    expect((await composeRegistryOpeningDirectory({...input, index: withoutPresets})).wire.data.presets).toEqual([]);
    expect(input.readReleaseDocument).not.toHaveBeenCalled();
    const yanked: RegistryIndex = {...input.index, packages: [{...pkg, releases: [{...pkg.releases[0], availability: 'yanked'}, pkg.releases[1]]}]};
    expect((await composeRegistryOpeningDirectory({...input, index: yanked})).wire.data.sources[0].version).toBe('1.0.0');
    const withdrawn: RegistryIndex = {...input.index, packages: [{packageId, availability: 'withdrawn', releases: pkg.releases.map(release => ({version: release.version, artifact: {sha256: release.artifact.sha256}, dependencies: {}, conflicts: {}}))}]};
    expect((await composeRegistryOpeningDirectory({...input, index: withdrawn})).wire.data).toEqual({sources: [], presets: [], atoms: {}});
    expect((await composeRegistryOpeningDirectory(input)).identity.sha256).toBe(original.identity.sha256);
  });

  it('rejects a displaced exact document instead of publishing partial content', async () => {
    const input = await fixture();
    const olderBytes = [...input.documents.values()][1];
    await expect(composeRegistryOpeningDirectory({...input, readReleaseDocument: async () => olderBytes})).rejects.toMatchObject({reason: 'sha256-mismatch'});
  });

  it('bounds concurrent document reads without changing bytes', async () => {
    const input = await multiPackageFixture(9);
    let active = 0;
    let peak = 0;
    const concurrent = await composeRegistryOpeningDirectory({
      index: input.index,
      readReleaseDocument: async pathname => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return input.documents.get(pathname)!;
      },
    });
    const replay = await composeRegistryOpeningDirectory({
      index: input.index, readReleaseDocument: async pathname => input.documents.get(pathname)!,
    });
    expect(peak).toBe(4);
    expect(concurrent.identity.sha256).toBe(replay.identity.sha256);
  });

  it('drains the batch and propagates the original failure without publishing partial content', async () => {
    const input = await multiPackageFixture(4);
    const failure = new Error('Exact source unavailable');
    let started = 0;
    let settled = 0;
    await expect(composeRegistryOpeningDirectory({
      index: input.index,
      readReleaseDocument: async pathname => {
        started += 1;
        if (started === 1) throw failure;
        await Promise.resolve();
        settled += 1;
        return input.documents.get(pathname)!;
      },
    })).rejects.toBe(failure);
    expect(settled).toBe(3);
  });

  it('does not fetch several large documents together', async () => {
    const input = await multiPackageFixture(2);
    const largeIndex: RegistryIndex = { ...input.index, packages: input.index.packages.map(pkg => {
      if (pkg.availability !== 'available') return pkg;
      return { ...pkg, releases: pkg.releases.map(release => ({ ...release, releaseDocument: {
        ...release.releaseDocument, byteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
      } })) };
    }) };
    let reads = 0;
    await expect(composeRegistryOpeningDirectory({
      index: largeIndex,
      readReleaseDocument: async pathname => { reads += 1; return input.documents.get(pathname)!; },
    })).rejects.toMatchObject({ reason: 'byte-length-mismatch' });
    // The exact-size failure drains its one-document batch without beginning
    // the next large read. The Index is authoritative for the allocation budget.
    expect(reads).toBe(1);
  });

  it('rejects the whole directory above eight MiB before publication', async () => {
    const releases = Array.from({length: 10}, (_, source) => ({
      packageId: `dlc:daoyuan.opening_${source}`, version: '1.0.0', displayName: `合集${source}`,
      openingPresets: Object.fromEntries(Array.from({length: 64}, (_, index) => [entryId(index + 1), {displayName: `预设${index}`, scope: 'partial' as const, values: {opening: {kind: 'fixed' as const, text: 'x'.repeat(16_384)}}}])),
      openingPresetOrder: Array.from({length: 64}, (_, index) => entryId(index + 1)),
    }));
    // Every preset is otherwise valid, so the one root issue is the byte budget.
    expect(() => buildOpeningDirectory(releases)).toThrow(expect.objectContaining({
      name: 'ZodError',
      issues: [expect.objectContaining({ code: 'custom', path: ['data'] })],
    }));
  });
});
