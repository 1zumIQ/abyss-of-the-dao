import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { describe, expect, it } from 'vitest';

import { projectCardManifestAdministrationView } from './card-manifest';

const snapshots = () => Promise.all(
  CARD_MANIFEST_CORE_VERSIONS.map(loadPublishedCardCoreSnapshot),
);

async function projectCore(coreVersion: string) {
  const published = await snapshots();
  const selected = published.find(({ card }) => card.coreVersion === coreVersion);
  if (!selected) throw new Error(`Expected the published v${coreVersion} CardManifest`);
  return { selected, projected: projectCardManifestAdministrationView(selected, published) };
}

describe('CardManifest administration projector', () => {
  it('projects every built-in entry of the core in manifest order without domain-only hashes', async () => {
    const { selected, projected } = await projectCore('5.1.0');
    expect(selected.card.entries.some((entry) => (
      entry.sourceBinding.tavernObservableHash !== undefined
    ))).toBe(true);

    expect(projected.selected).toMatchObject({ coreVersion: '5.1.0', coreId: 'daoyuan.core' });
    expect(projected.selected.entries.map(({ entryId }) => entryId)).toEqual(
      selected.card.entries.map(({ entryId }) => entryId),
    );
    for (const entry of projected.selected.entries) {
      expect(entry).not.toHaveProperty('provenance');
      expect(entry.sourceBinding).not.toHaveProperty('tavernObservableHash');
    }
  });

  it('lists every published core as it was published', async () => {
    const { projected } = await projectCore('5.6.0');

    expect(projected.items.map(({ coreVersion }) => coreVersion)).toEqual([...CARD_MANIFEST_CORE_VERSIONS]);
    expect(projected.items.map(({ publishedSchemaVersion }) => publishedSchemaVersion))
      .toEqual((await snapshots()).map(({ published }) => published.schemaVersion));
  });

  it('presents 5.6.0 as the single core with its Entry Groups', async () => {
    const { projected } = await projectCore('5.6.0');
    const groups = new Map(projected.selected.entryGroups.map((group) => [group.id, group]));

    const xuantian = groups.get('daoyuan.realm.xuantian');
    expect(xuantian?.members).toHaveLength(10);
    expect(xuantian?.members.filter(({ defaultEnabled }) => defaultEnabled)).toHaveLength(1);
    expect(xuantian?.memberCounts).toEqual([{ kind: 'worldbook', count: 10 }]);
    // Counts follow the kind order and skip kinds a group lacks.
    expect(groups.get('daoyuan.worldbook.core.mvu')?.memberCounts).toEqual([
      { kind: 'worldbook', count: 5 },
      { kind: 'script', count: 3 },
    ]);

    // The build-generated Workshop Regex and their component are gone.
    expect(groups.has('daoyuan.regex.workshop_character_injection')).toBe(false);
    expect(projected.selected.entries.filter(({ entryId }) => /^daoyuan\.regex\..+\.workshop$/u.test(entryId)))
      .toEqual([]);
    expect(projected.selected.entryGroupCount).toBe(projected.selected.entryGroups.length);
    expect(projected.selected.entryCount).toBe(projected.selected.entries.length);
  });

  it('refuses an Entry Group member the core does not own', async () => {
    const published = await snapshots();
    const [first] = published;
    if (!first) throw new Error('Expected a published CardManifest');
    const broken = {
      ...first,
      card: {
        ...first.card,
        entryGroups: [{
          id: 'daoyuan.realm.unknown',
          displayName: 'Unknown',
          description: '',
          memberEntryIds: ['daoyuan.worldbook.unknown'],
        }],
      },
    };

    expect(() => projectCardManifestAdministrationView(broken, published)).toThrow(TypeError);
  });
});
