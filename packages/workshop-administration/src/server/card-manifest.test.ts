import { loadPublishedCardManifestSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { describe, expect, it } from 'vitest';

import { projectCardManifestAdministrationView } from './card-manifest';

describe('CardManifest administration projector', () => {
  it('projects the evolving canonical snapshot into the stable HTTP DTO', async () => {
    const snapshots = await Promise.all(
      CARD_MANIFEST_CORE_VERSIONS.map(loadPublishedCardManifestSnapshot),
    );
    const selected = snapshots.find(
      ({ manifest }) => manifest.coreVersion === '5.1.0',
    );
    expect(selected).toBeDefined();
    if (!selected) throw new Error('Expected the published v5.1.0 CardManifest');
    expect(selected.manifest.entries.some((entry) => (
      entry.provenance === 'source-backed'
      && entry.sourceBinding.tavernObservableHash !== undefined
    ))).toBe(true);

    const projected = projectCardManifestAdministrationView(
      selected,
      snapshots,
    );

    expect(projected.selected.coreVersion).toBe('5.1.0');
    const sourceEntries = projected.selected.components
      .flatMap(({ entries }) => entries)
      .filter((entry) => entry.provenance === 'source-backed');
    expect(sourceEntries.map(({ entryId }) => entryId).sort()).toEqual(
      selected.manifest.entries
        .filter((entry) => entry.provenance === 'source-backed')
        .map(({ entryId }) => entryId)
        .sort(),
    );
    for (const entry of sourceEntries) {
      expect(entry.sourceBinding).not.toHaveProperty('tavernObservableHash');
    }
  });

  it('projects generated Regex provenance without a fictional source binding', async () => {
    const snapshots = await Promise.all(
      CARD_MANIFEST_CORE_VERSIONS.map(loadPublishedCardManifestSnapshot),
    );
    const selected = snapshots.find(
      ({ manifest }) => manifest.coreVersion === '5.3.0',
    );
    expect(selected).toBeDefined();
    if (!selected) throw new Error('Expected the published v5.3.0 CardManifest');

    const projected = projectCardManifestAdministrationView(selected, snapshots);
    const generated = projected.selected.components.flatMap(
      ({ entries }) => entries,
    ).find((entry) => entry.provenance === 'build-generated');

    expect(generated).toMatchObject({
      provenance: 'build-generated',
      kind: 'regex',
    });
    expect(generated).not.toHaveProperty('sourceBinding');
  });
});
