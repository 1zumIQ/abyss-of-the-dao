import { expect, it } from 'vitest';
import { decodeCardOriginalsDocument, decodeCardOriginalsPart } from '@daoyuan/domain/card-manifest/originals';
import { bundledReleases, bundleUid } from '@daoyuan/content/workshop-identity';
import { loadVerifiedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { buildWorkshopBundleReleases } from './releases';

it('reconstructs every preinstalled addition from the published card part without changing the source kind', async () => {
  const core = await loadVerifiedCardCoreSnapshot('5.7.0');
  const source = await readRegisteredCardSourceFile(core.card.coreVersion);
  const built = await buildRegisteredCardOriginalsDocument(core.card.coreVersion, source);
  const releases = buildWorkshopBundleReleases(core, decodeCardOriginalsDocument(built.json));
  expect(releases.map(pkg => ({
    packageId: pkg.packageId,
    uids: pkg.ordering.worldbookOrder.map(id => pkg.bindings[id]!.uid),
  }))).toEqual(bundledReleases.map(({ packageId, uids }) => ({ packageId, uids })));
  for (const pkg of releases) {
    for (const id of pkg.ordering.worldbookOrder) {
      const binding = pkg.bindings[id]!;
      expect(bundleUid(pkg.packageId, id)).toBe(binding.uid);
      const part = decodeCardOriginalsPart(built.parts.get(binding.part)!, binding.part);
      expect(part.cardManifestHash).toBe(pkg.cardManifestHash);
      const entry = pkg.entries[id]!;
      if (!('content' in entry)) throw new Error('Expected a bundled addition');
      expect(part.originals[binding.entryId]).toEqual({ status: 'available', kind: entry.type, content: entry.content });
    }
  }
});
