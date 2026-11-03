import { describe, expect, it, vi } from 'vitest';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V2,
} from '@daoyuan/domain/dymod/build-profile';

import { buildDymodArchive, rebuildSignedDymodArchive } from './builder';
import { readDymodArchive } from './reader';
import { createDymodTestBuild } from '@daoyuan/rules/testing/dymod-archive-fixtures';

const entryLimit = DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits.maxEntryDocumentBytes;
const payloadLimit = DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits.maxPayloadFileBytes;
const artifactLimit = DYMOD_ARCHIVE_BUILD_PROFILE_V2.limits.maxArtifactBytes;
const shipped = DYMOD_ARCHIVE_BUILD_PROFILE_V1.limits;

const script = {
  name: 'Large script',
  enabled: true,
  content: '',
  info: 'A script far above the shipped 1 MiB entry limit',
  button: { enabled: true, buttons: [] },
  data: {},
  export_with: { data: true, button: true },
};

function bytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(requireCanonicalJson(value));
}

/** A script entry document of exactly `byteLength` canonical bytes. */
function scriptDocument(byteLength: number): Uint8Array {
  const padding = byteLength - bytes(script).byteLength;
  if (padding < 0) throw new Error('The target is smaller than an empty script');
  const document = bytes({ ...script, content: 'x'.repeat(padding) });
  expect(document.byteLength).toBe(byteLength);
  return document;
}

function entryId(index: number): string {
  return `entry_01890d57-02d8-7cc1-98a1-${(0x123456789a00 + index).toString(16).padStart(12, '0')}`;
}

/** The fixture package plus script entries whose documents have the given sizes. */
function scriptPackage(sizes: readonly number[]) {
  const fixture = createDymodTestBuild();
  const source = fixture.input.manifestPayloadSource;
  const ids = sizes.map((_, index) => entryId(index));
  return {
    fixture,
    fixtureBytes: fixture.input.files.reduce((sum, file) => sum + file.bytes.byteLength, 0),
    input: {
      manifestPayloadSource: {
        ...source,
        entries: {
          ...source.entries,
          ...Object.fromEntries(ids.map((id) => [id, {
            type: 'script' as const, path: `scripts/${id}.json`, defaultEnabled: true,
          }])),
        },
        ordering: { ...source.ordering, scriptOrder: ids },
      },
      files: [
        ...fixture.input.files,
        ...ids.map((id, index) => ({ path: `scripts/${id}.json`, bytes: scriptDocument(sizes[index]!) })),
      ],
    },
  };
}

describe('script entry capacity in signed Dymod archives', () => {
  it('raises the entry limit above the shipped 1 MiB and keeps it bounded', () => {
    expect(entryLimit).toBeGreaterThan(shipped.maxEntryDocumentBytes);
  });

  it('builds, hostile-reads and exactly rebuilds a script entry at the entry limit', async () => {
    const { fixture, input } = scriptPackage([entryLimit]);
    const built = await buildDymodArchive(input, fixture.options);

    const verified = await readDymodArchive(built.artifactBytes, fixture.options);
    expect(verified.manifest).toEqual(built.manifest);
    expect(verified.files.find(({ path }) => path.startsWith('scripts/'))?.bytes.byteLength).toBe(entryLimit);
    const rebuilt = await rebuildSignedDymodArchive(
      { manifest: built.manifest, files: input.files },
      fixture.options,
    );
    // The SHA-256 identity covers every byte; comparing 8 MiB arrays element-wise is slow.
    expect(rebuilt.artifactBytes.byteLength).toBe(built.artifactBytes.byteLength);
    expect(rebuilt.artifactSha256).toBe(built.artifactSha256);
  });

  it('accepts a script entry one byte above the shipped limit', async () => {
    const { fixture, input } = scriptPackage([shipped.maxEntryDocumentBytes + 1]);
    const built = await buildDymodArchive(input, fixture.options);
    await expect(readDymodArchive(built.artifactBytes, fixture.options)).resolves.toMatchObject({
      artifactSha256: built.artifactSha256,
    });
  });

  it('refuses a script entry one byte above the entry limit before signing', async () => {
    const { fixture, input } = scriptPackage([entryLimit + 1]);
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    await expect(buildDymodArchive(input, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('package capacity in signed Dymod archives', () => {
  // Two maximal scripts and the fixture's own files fill the payload exactly.
  const fixtureBytes = scriptPackage([]).fixtureBytes;
  const filling = [entryLimit, payloadLimit - fixtureBytes - entryLimit] as const;

  it('raises the package limits above the shipped archive profile', () => {
    expect(payloadLimit).toBeGreaterThan(shipped.maxPayloadFileBytes);
    expect(artifactLimit).toBeGreaterThan(shipped.maxArtifactBytes);
    expect(filling[1]).toBeLessThanOrEqual(entryLimit);
  });

  it('builds and hostile-reads a package at the payload limit, above the shipped package limits', async () => {
    const { fixture, input } = scriptPackage(filling);
    const built = await buildDymodArchive(input, fixture.options);

    const payload = input.files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
    expect(payload).toBe(payloadLimit);
    expect(payload).toBeGreaterThan(shipped.maxPayloadFileBytes);
    expect(built.artifactBytes.byteLength).toBeGreaterThan(shipped.maxArtifactBytes);
    expect(built.artifactBytes.byteLength).toBeLessThanOrEqual(artifactLimit);

    const verified = await readDymodArchive(built.artifactBytes, {
      ...fixture.options,
      expectedArtifactSha256: built.artifactSha256,
    });
    expect(verified.files.map(({ path }) => path)).toEqual(input.files.map(({ path }) => path).sort());
    expect(verified.manifest).toEqual(built.manifest);
  });

  it('refuses a payload one byte above the aggregate limit before signing', async () => {
    const { fixture, input } = scriptPackage([entryLimit, filling[1] + 1]);
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    await expect(buildDymodArchive(input, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('gates an artifact on its size before parsing it', async () => {
    const { fixture } = scriptPackage([]);
    // At the limit the size gate passes and the bytes then fail structural verification.
    await expect(readDymodArchive(new Uint8Array(artifactLimit), fixture.options))
      .rejects.toMatchObject({ code: expect.not.stringMatching(/^ARTIFACT_TOO_LARGE$/u) });
    await expect(readDymodArchive(new Uint8Array(artifactLimit + 1), fixture.options))
      .rejects.toMatchObject({ code: 'ARTIFACT_TOO_LARGE' });
  });
});
