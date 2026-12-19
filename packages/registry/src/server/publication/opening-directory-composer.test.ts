import { describe, expect, it, vi } from 'vitest';

import {
  buildOpeningDirectory,
  openingDirectoryReleasesOf,
  type OpeningDirectoryRelease,
} from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import {
  registryIndexWireSchemaV1,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { releaseDocumentWireSchemaV1 } from '@daoyuan/domain/registry/release-document';
import {
  createOpeningCatalog,
  openingEntryId as entryId,
  openingPackageId,
  publishOpeningCatalogIndex,
  type OpeningCatalog,
} from '../../../testing/opening-catalog-fixture';
import { diffRegistryIndexProjections } from '@daoyuan/registry/domain/index-projection-change';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';
import { runPromise } from '@daoyuan/effect-kit/run';

const packageId = openingPackageId(0);
// Documents this size outweigh a directory of the catalog's small presets.
const PADDED_README_BYTES = 4_096;

function documentReader(documents: ReadonlyMap<string, Uint8Array>) {
  return vi.fn(async (pathname: string) => {
    const bytes = documents.get(pathname);
    if (!bytes) throw new Error('Missing exact document');
    return bytes;
  });
}

async function fixture() {
  const { index, documents } = await createOpeningCatalog({ packages: 1 });
  return { index, documents, readReleaseDocument: documentReader(documents) };
}

function multiPackageFixture(count: number) {
  return createOpeningCatalog({ packages: count });
}

function availablePackage(index: RegistryIndex, position = 0) {
  const pkg = index.packages[position];
  if (pkg?.availability !== 'available') throw new Error('Expected available fixture');
  return pkg;
}

/** `index` with the package at `position` replaced by `change(pkg)`. */
function withPackage(
  index: RegistryIndex,
  position: number,
  change: (pkg: ReturnType<typeof availablePackage>) => RegistryIndex['packages'][number],
): RegistryIndex {
  return { ...index, packages: index.packages.map((pkg, candidate) => (
    candidate === position ? change(availablePackage(index, position)) : pkg
  )) };
}

function yankNewest(index: RegistryIndex, position: number): RegistryIndex {
  return withPackage(index, position, (pkg) => ({
    ...pkg, releases: [{ ...pkg.releases[0]!, availability: 'yanked' }, ...pkg.releases.slice(1)],
  }));
}

/** The authoritative full-read composition, which reuse must reproduce exactly. */
async function fullRead(
  catalog: Pick<OpeningCatalog, 'documents'>,
  index: RegistryIndex,
  incoming?: Parameters<typeof composeRegistryOpeningDirectory>[0]['incoming'],
) {
  return (await runPromise(composeRegistryOpeningDirectory({
    index, incoming, readReleaseDocument: documentReader(catalog.documents),
  }))).identity.sha256;
}

/** The previous Index `target` overlays, with what the overlay changed. */
function previousOf(index: RegistryIndex, directory: VerifiedOpeningDirectoryV1 | null | Error, target: RegistryIndex) {
  return {
    index,
    change: diffRegistryIndexProjections(index, target),
    readOpeningDirectory: vi.fn(async () => {
      if (directory instanceof Error) throw directory;
      return directory;
    }),
  };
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
    const directory = await runPromise(composeRegistryOpeningDirectory(input));
    expect(directory.wire.data.sources).toEqual([{packageId, version: '2.0.0', displayName: '开局合集'}]);
    expect(directory.wire.data.presets.map(preset => preset.entryId)).toEqual([entryId(2), entryId(1)]);
    expect(directory.wire.data.atoms['protagonist.name']).toEqual([0, 1]);
    expect(input.readReleaseDocument.mock.calls.map(([pathname]) => pathname)).toEqual([availablePackage(input.index).releases[0].releaseDocument.pathname]);
  });

  it('uses verified incoming bytes before the new ReleaseDocument exists remotely', async () => {
    const input = await fixture();
    const release = availablePackage(input.index).releases[0];
    const directory = await runPromise(composeRegistryOpeningDirectory({...input, incoming: {packageId, version: release.version, bytes: input.documents.get(release.releaseDocument.pathname)!}}));
    expect(directory.wire.data.presets).toHaveLength(2);
    expect(input.readReleaseDocument).not.toHaveBeenCalled();
  });

  it('does not fall back when the latest version removes presets; yank, withdrawal and restore follow visibility', async () => {
    const input = await fixture();
    const original = await runPromise(composeRegistryOpeningDirectory(input));
    const pkg = availablePackage(input.index);
    const withoutPresets: RegistryIndex = {...input.index, packages: [{...pkg, releases: [{...pkg.releases[0], counts: {...pkg.releases[0].counts, openingPresets: 0, regexEntries: 1}}, pkg.releases[1]]}]};
    input.readReleaseDocument.mockClear();
    expect((await runPromise(composeRegistryOpeningDirectory({...input, index: withoutPresets}))).wire.data.presets).toEqual([]);
    expect(input.readReleaseDocument).not.toHaveBeenCalled();
    const yanked: RegistryIndex = {...input.index, packages: [{...pkg, releases: [{...pkg.releases[0], availability: 'yanked'}, pkg.releases[1]]}]};
    expect((await runPromise(composeRegistryOpeningDirectory({...input, index: yanked}))).wire.data.sources[0].version).toBe('1.0.0');
    const withdrawn: RegistryIndex = {...input.index, packages: [{packageId, availability: 'withdrawn', releases: pkg.releases.map(release => ({version: release.version, artifact: {sha256: release.artifact.sha256}, dependencies: {}, conflicts: {}}))}]};
    expect((await runPromise(composeRegistryOpeningDirectory({...input, index: withdrawn}))).wire.data).toEqual({sources: [], presets: [], atoms: {}});
    expect((await runPromise(composeRegistryOpeningDirectory(input))).identity.sha256).toBe(original.identity.sha256);
  });

  it('rejects a displaced exact document instead of publishing partial content', async () => {
    const input = await fixture();
    const olderBytes = [...input.documents.values()][1];
    await expect(runPromise(composeRegistryOpeningDirectory({...input, readReleaseDocument: async () => olderBytes}))).rejects.toMatchObject({reason: 'sha256-mismatch'});
  });

  it('bounds concurrent document reads without changing bytes', async () => {
    const input = await multiPackageFixture(9);
    let active = 0;
    let peak = 0;
    const concurrent = await runPromise(composeRegistryOpeningDirectory({
      index: input.index,
      readReleaseDocument: async pathname => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        active -= 1;
        return input.documents.get(pathname)!;
      },
    }));
    const replay = await runPromise(composeRegistryOpeningDirectory({
      index: input.index, readReleaseDocument: async pathname => input.documents.get(pathname)!,
    }));
    expect(peak).toBe(4);
    expect(concurrent.identity.sha256).toBe(replay.identity.sha256);
  });

  it('drains the batch and propagates the original failure without publishing partial content', async () => {
    const input = await multiPackageFixture(4);
    const failure = new Error('Exact source unavailable');
    let started = 0;
    let settled = 0;
    await expect(runPromise(composeRegistryOpeningDirectory({
      index: input.index,
      readReleaseDocument: async pathname => {
        started += 1;
        if (started === 1) throw failure;
        await Promise.resolve();
        settled += 1;
        return input.documents.get(pathname)!;
      },
    }))).rejects.toBe(failure);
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
    await expect(runPromise(composeRegistryOpeningDirectory({
      index: largeIndex,
      readReleaseDocument: async pathname => { reads += 1; return input.documents.get(pathname)!; },
    }))).rejects.toMatchObject({ reason: 'byte-length-mismatch' });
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

describe('Registry opening directory reuse of the previous composition', () => {
  const paddedCatalog = () => createOpeningCatalog({ packages: 3, readmeBytes: PADDED_README_BYTES });
  const pathnameOf = (index: RegistryIndex, position: number, release: number) => (
    availablePackage(index, position).releases[release]!.releaseDocument.pathname
  );

  it('reuses unchanged sources from the previous directory', async () => {
    const catalog = await paddedCatalog();
    const target = yankNewest(catalog.index, 1);
    const readReleaseDocument = documentReader(catalog.documents);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: target, readReleaseDocument, previous: previousOf(catalog.index, catalog.directory, target),
    }));

    expect(directory.wire.data.sources).toEqual([
      { packageId: openingPackageId(0), version: '2.0.0', displayName: '开局合集' },
      { packageId: openingPackageId(1), version: '1.0.0', displayName: '开局合集' },
      { packageId: openingPackageId(2), version: '2.0.0', displayName: '开局合集' },
    ]);
    expect(directory.wire.data.presets.map(({ source, displayName }) => [source, displayName])).toEqual([
      [0, 'Second 2.0.0'], [0, 'First 2.0.0'],
      [1, 'Second 1.0.0'], [1, 'First 1.0.0'],
      [2, 'Second 2.0.0'], [2, 'First 2.0.0'],
    ]);
    expect(directory.identity.sha256).toBe(await fullRead(catalog, target));
    expect(readReleaseDocument.mock.calls).toEqual([[pathnameOf(catalog.index, 1, 1)]]);
  });

  it.each([
    { name: 'large', catalog: paddedCatalog },
    // Small documents alone would never justify reading the directory for slices.
    { name: 'small', catalog: () => createOpeningCatalog({ packages: 3 }) },
  ])('returns the previous directory as is when no opening input changed, with $name documents', async ({ catalog: create }) => {
    const catalog = await create();
    const readReleaseDocument = documentReader(catalog.documents);
    const previous = previousOf(catalog.index, catalog.directory, catalog.index);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: catalog.index, readReleaseDocument, previous,
    }));

    expect(readReleaseDocument).not.toHaveBeenCalled();
    expect(previous.readOpeningDirectory).toHaveBeenCalledOnce();
    expect(directory).toBe(catalog.directory);
    expect(directory.identity.sha256).toBe(await fullRead(catalog, catalog.index));
  });

  it('returns the previous directory when only a package without openings changed', async () => {
    const catalog = await paddedCatalog();
    // With every release yanked, package 1 shows nothing and is no source.
    const withoutOpenings = withPackage(catalog.index, 1, (pkg) => ({
      ...pkg, releases: pkg.releases.map((release) => ({ ...release, availability: 'yanked' as const })),
    }));
    const target = withPackage(withoutOpenings, 1, (pkg) => ({
      ...pkg, releases: [{ ...pkg.releases[0]!, summary: 'Changed summary' }, ...pkg.releases.slice(1)],
    }));
    const before = await publishOpeningCatalogIndex(withoutOpenings, catalog.documents);
    const readReleaseDocument = documentReader(catalog.documents);
    const previous = previousOf(before.index, before.directory, target);

    const directory = await runPromise(composeRegistryOpeningDirectory({ index: target, readReleaseDocument, previous }));

    expect(previous.change).toMatchObject({ packageIds: [openingPackageId(1)], openingSources: false });
    expect(readReleaseDocument).not.toHaveBeenCalled();
    expect(directory).toBe(before.directory);
    expect(directory.identity.sha256).toBe(await fullRead(catalog, target));
  });

  it('rebuilds when the last opening release leaves the directory', async () => {
    const catalog = await paddedCatalog();
    const target = withPackage(catalog.index, 1, (pkg) => ({
      ...pkg, releases: [{ ...pkg.releases[0]!, counts: { ...pkg.releases[0]!.counts, openingPresets: 0 } }, ...pkg.releases.slice(1)],
    }));
    const previous = previousOf(catalog.index, catalog.directory, target);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: target, readReleaseDocument: documentReader(catalog.documents), previous,
    }));

    expect(previous.change.openingSources).toBe(true);
    expect(directory.wire.data.sources.map((source) => source.packageId)).toEqual([openingPackageId(0), openingPackageId(2)]);
    expect(directory.identity.sha256).toBe(await fullRead(catalog, target));
  });

  type IndexRelease = ReturnType<typeof availablePackage>['releases'][number];
  it.each<Readonly<{ fact: string; change: (release: IndexRelease) => IndexRelease; reason: string }>>([
    { fact: 'summary', change: (release) => ({ ...release, summary: 'Changed summary' }), reason: 'release-presentation-mismatch' },
    { fact: 'displayName', change: (release) => ({ ...release, displayName: 'Changed display name' }), reason: 'package-identity-mismatch' },
    {
      fact: 'ReleaseDocument SHA-256',
      change: (release) => ({ ...release, releaseDocument: { ...release.releaseDocument, sha256: '0'.repeat(64) } }),
      reason: 'sha256-mismatch',
    },
  ])('rereads and verifies a source whose Index $fact changed', async ({ change, reason }) => {
    const catalog = await paddedCatalog();
    // The document bytes stay as published, so only a reread can reject them.
    const target = withPackage(catalog.index, 1, (pkg) => ({
      ...pkg, releases: [change(pkg.releases[0]!), ...pkg.releases.slice(1)],
    }));

    await expect(runPromise(composeRegistryOpeningDirectory({
      index: target,
      readReleaseDocument: documentReader(catalog.documents),
      previous: previousOf(catalog.index, catalog.directory, target),
    }))).rejects.toMatchObject({ reason });
  });

  it('falls back to every candidate document when the previous directory is unavailable', async () => {
    const catalog = await paddedCatalog();
    const readReleaseDocument = documentReader(catalog.documents);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: catalog.index, readReleaseDocument, previous: previousOf(catalog.index, null, catalog.index),
    }));

    expect(readReleaseDocument.mock.calls.map(([pathname]) => pathname).sort())
      .toEqual([0, 1, 2].map((position) => pathnameOf(catalog.index, position, 0)).sort());
    expect(directory.identity.sha256).toBe(await fullRead(catalog, catalog.index));
  });

  it('propagates a failure to fetch the previous directory', async () => {
    const catalog = await paddedCatalog();
    const failure = new Error('Previous directory transport failed');
    const readReleaseDocument = documentReader(catalog.documents);

    await expect(runPromise(composeRegistryOpeningDirectory({
      index: catalog.index, readReleaseDocument, previous: previousOf(catalog.index, failure, catalog.index),
    }))).rejects.toBe(failure);
    expect(readReleaseDocument).not.toHaveBeenCalled();
  });

  type Incoming = Parameters<typeof composeRegistryOpeningDirectory>[0]['incoming'];
  it.each<Readonly<{
    name: string;
    setup: () => Promise<Readonly<{ catalog: OpeningCatalog; target: RegistryIndex; previousIndex: RegistryIndex; incoming?: Incoming }>>;
  }>>([
    {
      name: 'the previous Index pins no directory',
      setup: async () => {
        const catalog = await paddedCatalog();
        return { catalog, target: catalog.index, previousIndex: { ...catalog.index, openingDirectory: null } };
      },
    },
    {
      name: 'no selected source is unchanged',
      setup: async () => {
        const catalog = await paddedCatalog();
        return { catalog, target: [0, 1, 2].reduce(yankNewest, catalog.index), previousIndex: catalog.index };
      },
    },
    {
      name: 'only the incoming release is selected',
      setup: async () => {
        const catalog = await createOpeningCatalog({ packages: 1, readmeBytes: PADDED_README_BYTES });
        const release = availablePackage(catalog.index).releases[0]!;
        const incoming = { packageId, version: release.version, bytes: catalog.documents.get(release.releaseDocument.pathname)! };
        return { catalog, target: catalog.index, previousIndex: catalog.index, incoming };
      },
    },
    {
      name: 'the reusable documents weigh no more than the directory',
      setup: async () => {
        const catalog = await createOpeningCatalog({ packages: 3, largePresetsPackage: 0 });
        return { catalog, target: yankNewest(catalog.index, 0), previousIndex: catalog.index };
      },
    },
  ])('does not read the previous directory when $name', async ({ setup }) => {
    const { catalog, target, previousIndex, incoming } = await setup();
    const previous = previousOf(previousIndex, catalog.directory, target);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: target, incoming, readReleaseDocument: documentReader(catalog.documents), previous,
    }));

    expect(previous.readOpeningDirectory).not.toHaveBeenCalled();
    expect(directory.identity.sha256).toBe(await fullRead(catalog, target, incoming));
  });

  it('uses incoming bytes for a new version and reuses the other packages', async () => {
    const catalog = await paddedCatalog();
    // Before the release, package 0 has only its 1.0.0 release.
    const before = await publishOpeningCatalogIndex(
      withPackage(catalog.index, 0, (pkg) => ({ ...pkg, releases: pkg.releases.slice(1) })),
      catalog.documents,
    );
    const pathname = pathnameOf(catalog.index, 0, 0);
    const incoming = { packageId, version: '2.0.0', bytes: catalog.documents.get(pathname)! };
    const readReleaseDocument = documentReader(catalog.documents);
    const previous = previousOf(before.index, before.directory, catalog.index);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: catalog.index, incoming, readReleaseDocument, previous,
    }));

    expect(readReleaseDocument).not.toHaveBeenCalled();
    expect(previous.readOpeningDirectory).toHaveBeenCalledOnce();
    expect(directory.identity.sha256).toBe(await fullRead(catalog, catalog.index, incoming));
  });

  it.each<Readonly<{ field: string; change: (slice: OpeningDirectoryRelease) => OpeningDirectoryRelease }>>([
    { field: 'version', change: (slice) => ({ ...slice, version: '1.0.0' }) },
    { field: 'source displayName', change: (slice) => ({ ...slice, displayName: 'Another collection' }) },
    {
      field: 'preset count',
      change: (slice) => {
        const openingPresetOrder = slice.openingPresetOrder.slice(1);
        return {
          ...slice,
          openingPresetOrder,
          openingPresets: Object.fromEntries(openingPresetOrder.map((id) => [id, slice.openingPresets[id]!])),
        };
      },
    },
  ])('rereads a source whose directory slice disagrees with the Index on $field', async ({ change }) => {
    const catalog = await paddedCatalog();
    // The published directory with package 1's slice changed in that one field.
    const slices = openingDirectoryReleasesOf(catalog.directory.wire);
    const disagreeing = await identifyOpeningDirectory(buildOpeningDirectory([...slices.values()].map((slice) => (
      slice.packageId === openingPackageId(1) ? change(slice) : slice
    ))));
    const readReleaseDocument = documentReader(catalog.documents);

    const directory = await runPromise(composeRegistryOpeningDirectory({
      index: catalog.index, readReleaseDocument, previous: previousOf(catalog.index, disagreeing, catalog.index),
    }));

    expect(readReleaseDocument.mock.calls).toEqual([[pathnameOf(catalog.index, 1, 0)]]);
    expect(directory.identity.sha256).toBe(await fullRead(catalog, catalog.index));
  });
});
