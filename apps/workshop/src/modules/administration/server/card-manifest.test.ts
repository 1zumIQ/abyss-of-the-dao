import {
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { describe, expect, it } from 'vitest';

import { projectCardManifestAdministrationView } from './card-manifest';

describe('CardManifest administration projector', () => {
  it('projects the evolving canonical snapshot into the stable HTTP DTO', async () => {
    const snapshots = await Promise.all(
      publishedCardCoreVersions.map(loadPublishedCardManifestSnapshot),
    );
    const selected = snapshots.find(
      ({ manifest }) => manifest.coreVersion === '5.1.0',
    );
    expect(selected).toBeDefined();
    if (!selected) throw new Error('Expected the published v5.1.0 CardManifest');
    expect(selected.manifest.entries.some(
      ({ sourceBinding }) => sourceBinding.tavernObservableHash !== undefined,
    )).toBe(true);

    const projected = projectCardManifestAdministrationView(
      selected,
      snapshots,
    );

    expect(projected.selected.coreVersion).toBe('5.1.0');
    expect(projected.selected.components.length).toBeGreaterThan(0);
    for (const component of projected.selected.components) {
      for (const entry of component.entries) {
        expect(entry.sourceBinding).not.toHaveProperty('tavernObservableHash');
      }
    }
  });
});
