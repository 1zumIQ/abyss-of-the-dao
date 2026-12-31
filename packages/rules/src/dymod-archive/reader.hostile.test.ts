import 'server-only';

import { createHash } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE } from '@daoyuan/domain/normalized-image';
import {
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
  type ZipWriterAddDataOptions,
  type ZipWriterCloseOptions,
  type ZipWriterConstructorOptions,
} from '@zip.js/zip.js';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_MAX_ARCHIVE_ENTRIES,
  DYMOD_MAX_ARTIFACT_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_MANIFEST_BYTES,
  createDymodZipEpochLocalDate,
} from '@daoyuan/domain/dymod/build-profile';
import {
  type DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';

import {
  buildDymodArchive,
  type BuiltDymodArchive,
} from './builder';
import { inspectDymodRawZipProfile } from '@daoyuan/domain/dymod/archive-profile';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { readDymodArchive, readOwnedDymodArchive, type ReadDymodArchiveOptions } from './reader';
import {
  createDymodTestBuild,
  dymodTestAssetOrigin,
  dymodTestEntryId,
  dymodTestImageUrl,
  dymodTestPackageRecordId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';

const encoder = new TextEncoder();

type RawEntry = Readonly<{
  path: string;
  bytes: Uint8Array;
  options?: ZipWriterAddDataOptions;
}>;

const canonicalWriterOptions: ZipWriterConstructorOptions = {
  bufferedWrite: true,
  compressionMethod: 0,
  dataDescriptor: false,
  extendedTimestamp: false,
  internalFileAttributes: 0,
  keepOrder: true,
  lastModDate: createDymodZipEpochLocalDate(),
  level: 0,
  msDosCompatible: false,
  unixMode: DYMOD_ARCHIVE_BUILD_PROFILE_V1.unixMode,
  useUnicodeFileNames: true,
  useWebWorkers: false,
  version: DYMOD_ARCHIVE_BUILD_PROFILE_V1.versionNeededToExtract,
  versionMadeBy: DYMOD_ARCHIVE_BUILD_PROFILE_V1.versionMadeBy,
  zip64: false,
};

async function writeRawZip(
  entries: readonly RawEntry[],
  writerOptions: ZipWriterConstructorOptions = {},
  archiveComment = new Uint8Array(),
  closeOptions: ZipWriterCloseOptions = { zip64: false },
): Promise<Uint8Array> {
  const output = new Uint8ArrayWriter();
  const writer = new ZipWriter(output, { ...canonicalWriterOptions, ...writerOptions });
  for (const entry of entries) {
    await writer.add(entry.path, new Uint8ArrayReader(entry.bytes), {
      comment: '',
      directory: false,
      extraField: new Map(),
      ...entry.options,
    });
  }
  return Uint8Array.from(await writer.close(archiveComment, closeOptions));
}

function canonicalManifestBytes(manifest: DymodManifestWire): Uint8Array {
  return encoder.encode(canonicalizeJson(manifest));
}

function rawEntriesFromBuilt(
  built: BuiltDymodArchive,
  manifest: DymodManifestWire = built.manifest,
  replacements: ReadonlyMap<string, Uint8Array> = new Map(),
): RawEntry[] {
  const sourceFiles = new Map(built.files.map((file) => [file.path, file.bytes]));
  return [
    { path: 'manifest.json', bytes: canonicalManifestBytes(manifest) },
    ...manifest.payload.files.map(({ path }) => ({
      path,
      bytes: replacements.get(path) ?? sourceFiles.get(path) ?? new Uint8Array(),
    })),
  ];
}

function withFileBytes(
  manifest: DymodManifestWire,
  path: string,
  bytes: Uint8Array,
): DymodManifestWire {
  const next = structuredClone(manifest);
  const file = next.payload.files.find((candidate) => candidate.path === path);
  if (file === undefined) throw new TypeError(`Missing ${path}`);
  file.byteLength = bytes.byteLength;
  file.sha256 = createHash('sha256').update(bytes).digest('hex');
  return next;
}

function centralOffsets(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.byteLength - 22;
  const count = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  const offsets: number[] = [];
  for (let index = 0; index < count; index += 1) {
    offsets.push(cursor);
    cursor += 46
      + view.getUint16(cursor + 28, true)
      + view.getUint16(cursor + 30, true)
      + view.getUint16(cursor + 32, true);
  }
  return offsets;
}

function replaceAscii(bytes: Uint8Array, source: string, replacement: string): Uint8Array {
  if (source.length !== replacement.length) throw new TypeError('Expected equal path lengths');
  const result = Uint8Array.from(bytes);
  const sourceBytes = encoder.encode(source);
  const replacementBytes = encoder.encode(replacement);
  for (let offset = 0; offset <= result.byteLength - sourceBytes.byteLength; offset += 1) {
    if (sourceBytes.every((value, index) => result[offset + index] === value)) {
      result.set(replacementBytes, offset);
    }
  }
  return result;
}

function strictReadOptions(
  fixture: ReturnType<typeof createDymodTestBuild>,
): ReadDymodArchiveOptions {
  return {
    expectedSigningKeyId: fixture.options.expectedSigningKeyId,
    signatureVerifier: fixture.options.signatureVerifier,
    verificationContext: fixture.options.verificationContext,
  };
}

function acceptingReadOptions(
  fixture: ReturnType<typeof createDymodTestBuild>,
): ReadDymodArchiveOptions {
  return {
    signatureVerifier: { verify() {} },
    verificationContext: fixture.options.verificationContext,
  };
}

describe('hostile Dymod ZIP metadata', () => {
  const fixture = createDymodTestBuild();
  let built: BuiltDymodArchive;

  beforeAll(async () => {
    built = await buildDymodArchive(fixture.input, fixture.options);
  });

  it.each(['../x', '/x', 'a/../x', 'a\\x'])(
    'rejects unsafe path %s',
    async (path) => {
      const bytes = await writeRawZip([
        { path: 'manifest.json', bytes: encoder.encode('{}') },
        { path, bytes: new Uint8Array() },
      ]);
      await expect(readDymodArchive(bytes, acceptingReadOptions(fixture)))
        .rejects.toMatchObject({ code: 'ARCHIVE_PATH_INVALID' });
    },
  );

  it('rejects invalid UTF-8 and CP437 entry names', async () => {
    const invalidUtf8 = await writeRawZip([
      { path: 'manifest.json', bytes: encoder.encode('{}') },
      { path: 'README.md', bytes: new Uint8Array() },
    ], {
      encodeText(value) {
        return value === 'README.md' ? Uint8Array.of(0xc3, 0x28) : encoder.encode(value);
      },
    });
    await expect(readDymodArchive(invalidUtf8, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_PATH_INVALID' });

    const cp437 = await writeRawZip(rawEntriesFromBuilt(built), {
      useUnicodeFileNames: false,
    });
    await expect(readDymodArchive(cp437, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_METADATA_INVALID' });
  });

  it('rejects duplicate names and overlapping local offsets', async () => {
    const base = await writeRawZip([
      { path: 'manifest.json', bytes: encoder.encode('{}') },
      { path: 'assets/a.css', bytes: new Uint8Array() },
      { path: 'assets/b.css', bytes: new Uint8Array() },
    ]);
    const duplicate = replaceAscii(base, 'assets/b.css', 'assets/a.css');
    await expect(readDymodArchive(duplicate, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_PATH_INVALID' });

    const overlap = Uint8Array.from(base);
    const overlapView = new DataView(overlap.buffer);
    const offsets = centralOffsets(overlap);
    overlapView.setUint32(offsets[1] + 42, 0, true);
    await expect(readDymodArchive(overlap, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_STRUCTURE_INVALID' });
  });

  it('rejects local/central path, flag, method, size, and CRC disagreement', async () => {
    const profile = inspectDymodRawZipProfile(built.artifactBytes);
    const mutations: Uint8Array[] = [];

    const localPath = built.artifactBytes;
    localPath[profile.entries[0].localHeaderOffset + 30] ^= 1;
    mutations.push(localPath);

    for (const [fieldOffset, value] of [[6, 0], [8, 8]] as const) {
      const mutation = built.artifactBytes;
      new DataView(mutation.buffer).setUint16(fieldOffset, value, true);
      mutations.push(mutation);
    }

    const size = built.artifactBytes;
    const firstCentral = centralOffsets(size)[0];
    const sizeView = new DataView(size.buffer);
    sizeView.setUint32(firstCentral + 24, sizeView.getUint32(firstCentral + 24, true) + 1, true);
    mutations.push(size);

    const crc = built.artifactBytes;
    new DataView(crc.buffer).setUint32(14, 0, true);
    mutations.push(crc);

    for (const mutation of mutations) {
      await expect(readDymodArchive(mutation, acceptingReadOptions(fixture)))
        .rejects.toEqual(expect.objectContaining({
          code: expect.stringMatching(/^ARCHIVE_(?:METADATA|STRUCTURE)_INVALID$/),
        }));
    }
  });

  it('rejects ZIP64, DEFLATE, data descriptors, extras, and comments', async () => {
    const entries = rawEntriesFromBuilt(built);
    const hostile = [
      await writeRawZip(entries, {}, new Uint8Array(), { zip64: true }),
      await writeRawZip(entries, { compressionMethod: 8, level: 6, version: 20 }),
      await writeRawZip(entries, { dataDescriptor: true }),
      await writeRawZip(entries.map((entry, index) => index === 1
        ? { ...entry, options: { extraField: new Map([[0x1234, Uint8Array.of(1)]]) } }
        : entry)),
      await writeRawZip(entries, {}, Uint8Array.of(1)),
      await writeRawZip(entries.map((entry, index) => index === 1
        ? { ...entry, options: { comment: 'comment' } }
        : entry)),
    ];
    for (const bytes of hostile) {
      await expect(readDymodArchive(bytes, acceptingReadOptions(fixture))).rejects.toEqual(
        expect.objectContaining({ code: expect.stringMatching(/^ARCHIVE_/) }),
      );
    }
  });

  it('rejects symlinks, directories, prepended data, and appended data', async () => {
    const entries = rawEntriesFromBuilt(built);
    const symlink = await writeRawZip(entries.map((entry, index) => index === 1
      ? { ...entry, options: { unixMode: 0o120777 } }
      : entry));
    const directory = await writeRawZip([
      entries[0],
      { path: 'assets', bytes: new Uint8Array(), options: { directory: true } },
    ]);
    const prepended = new Uint8Array(built.artifactBytes.byteLength + 1);
    prepended.set(built.artifactBytes, 1);
    const appended = new Uint8Array(built.artifactBytes.byteLength + 1);
    appended.set(built.artifactBytes);
    for (const bytes of [symlink, directory, prepended, appended]) {
      await expect(readDymodArchive(bytes, acceptingReadOptions(fixture))).rejects.toEqual(
        expect.objectContaining({ code: expect.stringMatching(/^ARCHIVE_/) }),
      );
    }
  });

  it('rejects CRC corruption before returning any content', async () => {
    const bytes = built.artifactBytes;
    const entry = inspectDymodRawZipProfile(bytes).entries[1];
    bytes[entry.dataOffset] ^= 1;
    await expect(readDymodArchive(bytes, strictReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'FILE_INTEGRITY_INVALID' });
  });

  it('keeps verified files independent when the caller reuses its archive after verification', async () => {
    const bytes = built.artifactBytes;
    const { files } = await readOwnedDymodArchive(bytes, strictReadOptions(fixture));
    const expected = files[0].bytes;
    bytes.fill(0);
    expect(files[0].bytes).toEqual(expected);
  });

  it('rejects entry-count, manifest, entry, and artifact size limits', async () => {
    const count = built.artifactBytes;
    const countView = new DataView(count.buffer);
    const end = count.byteLength - 22;
    countView.setUint16(end + 8, DYMOD_MAX_ARCHIVE_ENTRIES + 1, true);
    countView.setUint16(end + 10, DYMOD_MAX_ARCHIVE_ENTRIES + 1, true);
    await expect(readDymodArchive(count, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });

    const largeManifest = await writeRawZip([{
      path: 'manifest.json',
      bytes: new Uint8Array(DYMOD_MAX_MANIFEST_BYTES + 1),
    }]);
    await expect(readDymodArchive(largeManifest, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });

    const largeEntry = await writeRawZip([
      { path: 'manifest.json', bytes: encoder.encode('{}') },
      {
        path: `worldbooks/${dymodTestEntryId}.json`,
        bytes: new Uint8Array(DYMOD_MAX_ENTRY_DOCUMENT_BYTES + 1),
      },
    ]);
    await expect(readDymodArchive(largeEntry, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });

    await expect(readDymodArchive(
      new Uint8Array(DYMOD_MAX_ARTIFACT_BYTES + 1),
      acceptingReadOptions(fixture),
    )).rejects.toMatchObject({ code: 'ARTIFACT_TOO_LARGE' });
  });
});

describe('hostile Dymod bytes and closure', () => {
  const fixture = createDymodTestBuild();
  const assetFixture = createDymodTestBuild({ assetCount: 2 });
  let built: BuiltDymodArchive;
  let assetBuilt: BuiltDymodArchive;

  beforeAll(async () => {
    [built, assetBuilt] = await Promise.all([
      buildDymodArchive(fixture.input, fixture.options),
      buildDymodArchive(assetFixture.input, assetFixture.options),
    ]);
  });

  it('rejects non-JCS, BOM, duplicate-key, and future-version manifests', async () => {
    const canonical = canonicalizeJson(built.manifest);
    const hostileManifestBytes = [
      encoder.encode(JSON.stringify(built.manifest, null, 2)),
      Uint8Array.from([0xef, 0xbb, 0xbf, ...encoder.encode(canonical)]),
      encoder.encode(canonical.replace('"schemaVersion":4', '"schemaVersion":4,"schemaVersion":4')),
      encoder.encode(canonicalizeJson({ ...built.manifest, schemaVersion: 5 })),
    ];
    for (const manifestBytes of hostileManifestBytes) {
      const bytes = await writeRawZip([
        { path: 'manifest.json', bytes: manifestBytes },
        ...rawEntriesFromBuilt(built).slice(1),
      ]);
      await expect(readDymodArchive(bytes, acceptingReadOptions(fixture))).rejects.toEqual(
        expect.objectContaining({
          code: expect.stringMatching(/^MANIFEST_(?:INVALID|NOT_CANONICAL)$/),
        }),
      );
    }
  });

  it('refuses an own __proto__ relation key as an invalid manifest, never as a dropped member', async () => {
    const hostile = canonicalizeJson(built.manifest)
      .replace('"dependencies":{', '"dependencies":{"__proto__":"^1.0.0",');
    const bytes = await writeRawZip([
      { path: 'manifest.json', bytes: encoder.encode(hostile) },
      ...rawEntriesFromBuilt(built).slice(1),
    ]);
    await expect(readDymodArchive(bytes, acceptingReadOptions(fixture))).rejects.toMatchObject({
      code: 'MANIFEST_INVALID',
      cause: { issues: [expect.objectContaining({ path: ['payload', 'dependencies', '__proto__'] })] },
    });
  });

  it('verifies the historical signature before reading corrupt payload bytes', async () => {
    const bytes = built.artifactBytes;
    const entry = inspectDymodRawZipProfile(bytes).entries[1];
    bytes[entry.dataOffset] ^= 1;
    await expect(readDymodArchive(bytes, {
      signatureVerifier: { verify() { throw new TypeError('bad signature'); } },
      verificationContext: fixture.options.verificationContext,
    })).rejects.toMatchObject({ code: 'SIGNATURE_INVALID' });
  });

  it('rejects real signature and expected-key tampering', async () => {
    const tampered = structuredClone(built.manifest);
    tampered.payload.package.displayName = 'Tampered';
    const bytes = await writeRawZip(rawEntriesFromBuilt(built, tampered));
    await expect(readDymodArchive(bytes, strictReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'SIGNATURE_INVALID' });
    await expect(readDymodArchive(built.artifactBytes, {
      ...strictReadOptions(fixture),
      expectedSigningKeyId: 'another-key',
    })).rejects.toMatchObject({ code: 'SIGNATURE_INVALID' });
  });

  it('rejects non-JCS and BOM entry JSON', async () => {
    const path = `worldbooks/${dymodTestEntryId}.json`;
    const original = built.files.find((file) => file.path === path)?.bytes;
    if (original === undefined) throw new TypeError('Missing entry');
    const value = JSON.parse(new TextDecoder().decode(original)) as unknown;
    const hostileFiles = [
      encoder.encode(JSON.stringify(value, null, 2)),
      Uint8Array.from([0xef, 0xbb, 0xbf, ...original]),
    ];
    for (const fileBytes of hostileFiles) {
      const manifest = withFileBytes(built.manifest, path, fileBytes);
      const bytes = await writeRawZip(rawEntriesFromBuilt(
        built,
        manifest,
        new Map([[path, fileBytes]]),
      ));
      await expect(readDymodArchive(bytes, acceptingReadOptions(fixture)))
        .rejects.toMatchObject({ code: 'FILE_CONTENT_INVALID' });
    }
  });

  it('rejects file hash mismatch and undeclared files', async () => {
    const path = `worldbooks/${dymodTestEntryId}.json`;
    const changed = Uint8Array.from(built.files[0].bytes);
    changed[changed.byteLength - 1] ^= 1;
    const hashMismatch = await writeRawZip(rawEntriesFromBuilt(
      built,
      built.manifest,
      new Map([[path, changed]]),
    ));
    await expect(readDymodArchive(hashMismatch, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'FILE_INTEGRITY_INVALID' });

    const undeclared = await writeRawZip([
      rawEntriesFromBuilt(built)[0],
      { path: 'assets/extra.css', bytes: new Uint8Array() },
      ...rawEntriesFromBuilt(built).slice(1),
    ]);
    await expect(readDymodArchive(undeclared, strictReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'FILE_INVENTORY_INVALID' });
  });

  it('rejects Blob URL drift, external images, unused assets, and blob reordering', async () => {
    const urlDrift = structuredClone(assetBuilt.manifest);
    urlDrift.payload.blobs[0].url = urlDrift.payload.blobs[0].url.replace(
      'workshop-assets.example',
      'evil.example',
    );
    const urlBytes = await writeRawZip(rawEntriesFromBuilt(assetBuilt, urlDrift));
    await expect(readDymodArchive(urlBytes, acceptingReadOptions(assetFixture)))
      .rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });

    for (const readmeText of ['![evil](https://evil.example/x.webp)\n', '# No images\n']) {
      const readmeBytes = encoder.encode(readmeText);
      const manifest = withFileBytes(assetBuilt.manifest, 'README.md', readmeBytes);
      const bytes = await writeRawZip(rawEntriesFromBuilt(
        assetBuilt,
        manifest,
        new Map([['README.md', readmeBytes]]),
      ));
      await expect(readDymodArchive(bytes, acceptingReadOptions(assetFixture)))
        .rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });
    }

    const reordered = structuredClone(assetBuilt.manifest);
    reordered.payload.blobs.reverse();
    const reorderedBytes = await writeRawZip(rawEntriesFromBuilt(assetBuilt, reordered));
    await expect(readDymodArchive(reorderedBytes, acceptingReadOptions(assetFixture)))
      .rejects.toMatchObject({ code: 'SEMANTIC_CLOSURE_INVALID' });
  });

  it('rechecks normalized image limits while reading hostile artifacts', async () => {
    const oversized = structuredClone(assetBuilt.manifest);
    oversized.payload.blobs[0].width = WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1;
    const bytes = await writeRawZip(rawEntriesFromBuilt(assetBuilt, oversized));
    await expect(readDymodArchive(bytes, acceptingReadOptions(assetFixture)))
      .rejects.toMatchObject({ code: 'MANIFEST_INVALID' });
  });

  it('rejects invalid strict context and dependency closure', async () => {
    await expect(readDymodArchive(built.artifactBytes, {
      signatureVerifier: fixture.options.signatureVerifier,
      verificationContext: {
        ...fixture.options.verificationContext,
        unexpected: true,
      } as unknown as ReadDymodArchiveOptions['verificationContext'],
    })).rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });

    const dependencyDrift = structuredClone(built.manifest);
    dependencyDrift.payload.dependencies['daoyuan.core'] = '^9.0.0';
    const bytes = await writeRawZip(rawEntriesFromBuilt(built, dependencyDrift));
    await expect(readDymodArchive(bytes, acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'DEPENDENCY_CLOSURE_INVALID' });
  });
});


describe('published image layout closure by Manifest version', () => {
  const fixture = createDymodTestBuild({ assetCount: 2 });
  let built: BuiltDymodArchive;

  beforeAll(async () => {
    built = await buildDymodArchive(fixture.input, fixture.options);
  });

  type Blob = DymodManifestWire['payload']['blobs'][number];

  /** Re-points every image, in the manifest and the README that shows it, so only its URL differs. */
  async function withImageUrls(schemaVersion: 3 | 4, url: (blob: Blob) => string): Promise<Uint8Array> {
    const manifest = structuredClone(built.manifest) as unknown as { schemaVersion: number; payload: { blobs: Blob[] } };
    manifest.schemaVersion = schemaVersion;
    const readmeSource = built.files.find((file) => file.path === 'README.md')?.bytes;
    if (readmeSource === undefined) throw new TypeError('Missing README');
    let readme = new TextDecoder().decode(readmeSource);
    for (const blob of manifest.payload.blobs) {
      const next = url(blob);
      readme = readme.replaceAll(blob.url, next);
      blob.url = next;
    }
    const readmeBytes = encoder.encode(readme);
    const next = withFileBytes(manifest as unknown as DymodManifestWire, 'README.md', readmeBytes);
    return writeRawZip(rawEntriesFromBuilt(built, next, new Map([['README.md', readmeBytes]])));
  }

  it('accepts package-shared URLs under Manifest v4 and release-keyed URLs under v3', async () => {
    expect(built.manifest.schemaVersion).toBe(4);
    expect(built.manifest.payload.blobs.map(({ url }) => url)).toEqual(
      built.manifest.payload.blobs.map(({ sha256 }) => `${dymodTestAssetOrigin}/packages/${dymodTestPackageRecordId}/assets/${sha256}.webp`),
    );
    await expect(readDymodArchive(built.artifactBytes, strictReadOptions(fixture)))
      .resolves.toMatchObject({ manifest: built.manifest });
    await expect(readDymodArchive(
      await withImageUrls(4, ({ sha256 }) => dymodTestImageUrl(sha256, 4)),
      acceptingReadOptions(fixture),
    )).resolves.toMatchObject({ manifest: { schemaVersion: 4 } });
    await expect(readDymodArchive(
      await withImageUrls(3, ({ sha256 }) => dymodTestImageUrl(sha256, 3)),
      acceptingReadOptions(fixture),
    )).resolves.toMatchObject({ manifest: { schemaVersion: 3 } });
  });

  it.each([
    ['Manifest v4 with a release-keyed URL', 4, ({ sha256 }: Blob) => dymodTestImageUrl(sha256, 3)],
    ['Manifest v3 with a package-shared URL', 3, ({ sha256 }: Blob) => dymodTestImageUrl(sha256, 4)],
    ['Manifest v3 with the URL of another release', 3, ({ sha256 }: Blob) => dymodTestImageUrl(sha256, 3, '1.0.1')],
    ['a URL naming another package', 4, ({ sha256 }: Blob) => dymodTestImageUrl(sha256, 4).replace(dymodTestPackageRecordId, '01890d57-02d8-7cc1-98a1-123456789abd')],
    ['a URL naming another image', 4, ({ sha256 }: Blob) => dymodTestImageUrl(`f${sha256.slice(1)}`, 4)],
    ['a URL on another origin', 4, ({ sha256 }: Blob) => dymodTestImageUrl(sha256, 4).replace(dymodTestAssetOrigin, 'https://evil.example')],
    ['a URL with a query', 4, ({ sha256 }: Blob) => `${dymodTestImageUrl(sha256, 4)}?v=1`],
    ['a URL with a fragment', 4, ({ sha256 }: Blob) => `${dymodTestImageUrl(sha256, 4)}#x`],
    ['a draft URL', 4, ({ sha256 }: Blob) => `${dymodTestAssetOrigin}/packages/${dymodTestPackageRecordId}/drafts/${sha256}.webp`],
  ] as const)('rejects %s', async (_name, schemaVersion, url) => {
    await expect(readDymodArchive(await withImageUrls(schemaVersion, url), acceptingReadOptions(fixture)))
      .rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });
  });
});

describe('historical V1 archive reachability', () => {
  it('reads a historical signed V1 archive without changing the manifest bytes', async () => {
    const fixture = createDymodTestBuild({ manifestVersion: 3 });
    const built = await buildDymodArchive(fixture.input, fixture.options);
    if (built.manifest.schemaVersion !== 3) throw new Error('Expected the current manifest writer');
    const { contentVersion: ignoredTag, openingPresets: ignored, ordering, ...payload } = built.manifest.payload;
    const { openingPresetOrder: ignoredOrder, scriptOrder: ignoredScriptOrder, ...oldOrdering } = ordering;
    void ignoredTag; void ignored; void ignoredOrder; void ignoredScriptOrder;
    const entries = Object.fromEntries(Object.entries(payload.entries).map(([entryId, entry]) => {
      if (entry.type === 'script') throw new Error('Historical V1 archives cannot contain scripts');
      if (isWorkshopReplacementEntry(entry)) throw new Error('Historical V1 archives cannot contain replacements');
      return [entryId, entry];
    }));
    const input = { schemaVersion: 1 as const, payload: { ...payload, entries, ordering: oldOrdering } };
    const manifest = await fixture.options.manifestSigner.sign(input);
    const manifestBytes = encoder.encode(canonicalizeJson(manifest));
    const archiveBytes = await writeRawZip([{ path: 'manifest.json', bytes: manifestBytes }, ...built.files.map(({ path, bytes }) => ({ path, bytes }))]);
    const verified = await readDymodArchive(archiveBytes, fixture.options);
    expect(verified.manifest.schemaVersion).toBe(1);
    expect(encoder.encode(canonicalizeJson(verified.manifest))).toEqual(manifestBytes);
    expect(verified.files.map(({ path }) => path)).toEqual(built.files.map(({ path }) => path));
  });
});
