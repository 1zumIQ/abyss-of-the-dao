import { bundleEntryId, cardBundles, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { cardOriginalsPart, type CardOriginalsDocumentDataV1 } from '@daoyuan/domain/card-manifest/originals';
import { workshopReleaseDocumentEntrySchemaAt } from '@daoyuan/domain/dymod/contracts';
import { lowestWorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import type { PublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';

/** Build the release inputs and provenance from the same verified originals served to both readers. */
export function buildWorkshopBundleReleases(
  core: Pick<PublishedCardCoreSnapshot, 'card' | 'cardManifestHash'>,
  originals: CardOriginalsDocumentDataV1,
  selectedPackageId?: string,
) {
  const { coreVersion } = core.card;
  const bundles = cardBundles(coreVersion);
  if (!bundles.length) return [];
  if (originals.coreVersion !== coreVersion || originals.cardManifestHash !== core.cardManifestHash) {
    throw new Error('Preinstalled releases require the exact card distribution');
  }
  const sources = new Map(core.card.entries.flatMap(entry =>
    entry.sourceBinding.sourceType === 'worldbook' ? [[entry.sourceBinding.sourceId, entry] as const] : []));
  const seen = new Set<string>();
  const selected = bundles.filter(bundle => selectedPackageId === undefined || selectedPackageId === bundle.packageId);
  return selected.map(({ packageId, displayName, version, uids }) => {
    const members = uids.map(uid => {
      const definition = sources.get(uid);
      const original = definition && originals.originals[definition.entryId];
      const id = entryIdSchema.parse(bundleEntryId(uid));
      if (!definition || original?.status !== 'available' || original.kind !== definition.kind || seen.has(id)) {
        throw new Error(`Expected one verified original for ${packageId} UID ${uid}`);
      }
      seen.add(id);
      return {
        id,
        entry: { type: original.kind, content: original.content, defaultEnabled: definition.defaultEnabled },
        binding: { uid, entryId: definition.entryId, part: cardOriginalsPart(definition) },
      };
    });
    const contentVersion = lowestWorkshopEntryContentVersion(members.map(({ entry }) => entry));
    const schema = workshopReleaseDocumentEntrySchemaAt(contentVersion);
    return {
      packageId, displayName, version, contentVersion,
      dependencies: { [DAOYUAN_CORE_ID]: coreVersion },
      conflicts: {},
      entries: Object.fromEntries(members.map(({ id, entry }) => [id, schema.parse(entry)])),
      ordering: { worldbookOrder: members.map(({ id }) => id), regexOrder: [], openingPresetOrder: [] },
      cardManifestHash: core.cardManifestHash,
      bindings: Object.fromEntries(members.map(({ id, binding }) => [id, binding])),
    };
  });
}
