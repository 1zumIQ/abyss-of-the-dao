import {
  OPENING_PRESETS_PER_PACKAGE,
  openingPresetContentSchema,
  openingPresetDataSchema,
  type OpeningPresetContent,
} from '@daoyuan/catalog/opening/contracts';
import {
  OPENING_DIRECT_FIELDS,
  OPENING_ITEM_FIELDS,
  directorySourceSchema,
  getOpeningDirectValue,
  getOpeningItemCount,
  getOpeningItemValue,
  hasOpeningAtomicValue,
  openingDirectoryCodec,
  type AtomicOptions,
  type OpeningDirectoryV1,
} from '@daoyuan/catalog/opening/directory';

/** Trusted release selection belongs to Registry; this function only projects its frozen input. */
export type OpeningDirectoryRelease = {
  packageId: string;
  version: string;
  displayName: string;
  openingPresets: Readonly<Record<string, OpeningPresetContent>>;
  openingPresetOrder: readonly string[];
};

/** Also used by author preview. Never import this release-wide projection into Scripts. */
export function buildOpeningDirectory(releases: readonly OpeningDirectoryRelease[]): OpeningDirectoryV1 {
  const sources: OpeningDirectoryV1['data']['sources'] = [];
  const presets: OpeningDirectoryV1['data']['presets'] = [];
  const atoms: AtomicOptions = {};
  const ordered = [...releases].sort((left, right) => left.packageId < right.packageId ? -1 : left.packageId > right.packageId ? 1 : 0);
  const packageIds = new Set<string>();
  for (const release of ordered) {
    if (packageIds.has(release.packageId)) throw new Error('Cannot project multiple versions of the same package');
    packageIds.add(release.packageId);
    const keys = Object.keys(release.openingPresets);
    if (keys.length > OPENING_PRESETS_PER_PACKAGE || release.openingPresetOrder.length !== keys.length
      || new Set(release.openingPresetOrder).size !== keys.length
      || !release.openingPresetOrder.every((id) => Object.hasOwn(release.openingPresets, id))) {
      throw new Error('Opening preset order must be complete and unique');
    }
    if (keys.length === 0) continue;
    const source = sources.length;
    sources.push(directorySourceSchema.parse(release));
    for (const entryId of release.openingPresetOrder) {
      const content = openingPresetContentSchema.parse(release.openingPresets[entryId]);
      presets.push({ ...openingPresetDataSchema.parse({ ...content, entryId }), source });
    }
  }
  for (const field of OPENING_DIRECT_FIELDS) {
    const refs = presets.flatMap((preset, index) => hasOpeningAtomicValue(getOpeningDirectValue(preset, field)) ? [index] : []);
    if (refs.length) atoms[field] = refs;
  }
  for (const field of OPENING_ITEM_FIELDS) {
    const refs = presets.flatMap((preset, presetIndex) => {
      const values = [];
      for (let itemIndex = 0; itemIndex < getOpeningItemCount(preset, field); itemIndex += 1) {
        if (hasOpeningAtomicValue(getOpeningItemValue(preset, field, itemIndex))) values.push({ presetIndex, itemIndex });
      }
      return values;
    });
    if (refs.length) atoms[field] = refs;
  }
  return openingDirectoryCodec.encode({ sources, presets, atoms });
}
