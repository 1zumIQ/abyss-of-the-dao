import { describe, expect, it } from 'vitest';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { DymodArchiveError } from '@daoyuan/domain/dymod/archive-profile';

import { buildDymodArchive, rebuildSignedDymodArchive } from './builder';
import { readDymodArchive } from './reader';
import { createDymodTestBuild } from '@daoyuan/rules/testing/dymod-archive-fixtures';

const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const scriptPath = `scripts/${scriptEntryId}.json` as const;
const script = {
  name: 'Round counter',
  enabled: true,
  content: "eventOn('message_received', () => {});",
  info: 'Counts rounds',
  button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
  data: { rounds: 0 },
  export_with: { data: true, button: true },
};

function bytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(requireCanonicalJson(value));
}

function scriptBuild(document: unknown = script, defaultEnabled = script.enabled, manifestVersion?: 3) {
  const fixture = createDymodTestBuild({ manifestVersion });
  const source = fixture.input.manifestPayloadSource;
  return {
    fixture,
    input: {
      ...(manifestVersion === undefined ? {} : { manifestVersion }),
      manifestPayloadSource: {
        ...source,
        entries: {
          ...source.entries,
          [scriptEntryId]: { type: 'script' as const, path: scriptPath, defaultEnabled },
        },
        ordering: { ...source.ordering, scriptOrder: [scriptEntryId] },
      },
      files: [...fixture.input.files, { path: scriptPath, bytes: bytes(document) }],
    },
  };
}

describe('script entries in signed Dymod archives', () => {
  it.each([
    ['the current Manifest v4', undefined, 4],
    ['the shipped Manifest v3', 3, 3],
  ] as const)('signs, rebuilds and hostile-reads a script body under %s', async (_name, manifestVersion, expected) => {
    const { fixture, input } = scriptBuild(script, script.enabled, manifestVersion);
    const built = await buildDymodArchive(input, fixture.options);

    expect(built.manifest.schemaVersion).toBe(expected);
    expect(built.manifest.payload.entries[scriptEntryId]).toEqual({
      type: 'script', path: scriptPath, defaultEnabled: true,
    });
    const verified = await readDymodArchive(built.artifactBytes, fixture.options);
    expect(verified.manifest).toEqual(built.manifest);
    if (verified.manifest.schemaVersion !== expected) throw new Error(`Expected Manifest v${expected}`);
    if (verified.manifest.schemaVersion < 3) throw new Error('Expected a script-capable Manifest');
    expect(verified.manifest.payload.ordering.scriptOrder).toEqual([scriptEntryId]);
    expect(verified.files.find(({ path }) => path === scriptPath)?.bytes).toEqual(bytes(script));

    const rebuilt = await rebuildSignedDymodArchive({ manifest: built.manifest, files: input.files }, fixture.options);
    expect(rebuilt.artifactBytes).toEqual(built.artifactBytes);
  });

  it('rejects a script body that differs from its signed file identity', async () => {
    const { fixture, input } = scriptBuild();
    const built = await buildDymodArchive(input, fixture.options);
    const tampered = input.files.map((file) => file.path === scriptPath
      ? { path: scriptPath, bytes: bytes({ ...script, content: 'alert(1);' }) }
      : file);

    await expect(rebuildSignedDymodArchive({ manifest: built.manifest, files: tampered }, fixture.options))
      .rejects.toBeInstanceOf(DymodArchiveError);
  });

  const { export_with: _exportWith, ...withoutExportWith } = script;
  it.each([
    ['an invalid body', withoutExportWith, true],
    ['a native host locator', { ...script, id: '8f0b3c1e-6a43-4f3f-9b55-0c7f3f2b1a9d' }, true],
    ['a default switch that differs from enabled', script, false],
  ] as const)('refuses to sign %s', async (_name, document, defaultEnabled) => {
    const { fixture, input } = scriptBuild(document, defaultEnabled);
    await expect(buildDymodArchive(input, fixture.options)).rejects.toBeInstanceOf(DymodArchiveError);
  });

  it('never signs a script entry into a historical manifest version', async () => {
    const { fixture, input } = scriptBuild();
    const { scriptOrder, ...ordering } = input.manifestPayloadSource.ordering;
    void scriptOrder;
    const historical = {
      manifestVersion: 2,
      manifestPayloadSource: { ...input.manifestPayloadSource, ordering },
      files: input.files,
    } as unknown as Parameters<typeof buildDymodArchive>[0];
    await expect(buildDymodArchive(historical, fixture.options)).rejects.toBeInstanceOf(DymodArchiveError);
  });
});
