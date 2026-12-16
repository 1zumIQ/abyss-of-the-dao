import {
  lowestWorkshopEntryContentVersion,
  workshopReplacementEntrySchema,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  DAOYUAN_CORE_ID,
  type WorkshopEntryPatchOperation,
} from '@daoyuan/domain/entry-patch';
import {
  packageVersionSchema,
  semverRangeSchema,
} from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
} from '@daoyuan/domain/tavern/character-regex-contract';

const { coreVersions, dlcPackageId, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/** The exact core versions the official character-pool DLC has a release for. */
export const WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS = coreVersions;

export type WorkshopCharacterPoolDlcCoreVersion = (typeof coreVersions)[number];

/**
 * One replacement entry of the DLC, in the shape a package declares it:
 * a `regex` replacement of one built-in character-pool Regex of the core.
 * The authoring API assigns its entry ID when the release is authored.
 */
export type WorkshopCharacterPoolDlcReplacement = Readonly<{
  type: 'regex';
  operation: 'replace';
  target: Readonly<{ packageId: typeof DAOYUAN_CORE_ID; entryId: string }>;
  patch: readonly WorkshopEntryPatchOperation[];
}>;

/** The content of one release of `dlc:daoyuan.workshop_character_pool`. */
export type WorkshopCharacterPoolDlcRelease = Readonly<{
  packageId: typeof dlcPackageId;
  /** Equal to the exact core version it requires, so historical ranges keep their meaning. */
  version: WorkshopCharacterPoolDlcCoreVersion;
  /** The lowest Entry Content version that carries replacements. */
  contentVersion: WorkshopEntryContentVersion;
  dependencies: Readonly<Record<typeof DAOYUAN_CORE_ID, WorkshopCharacterPoolDlcCoreVersion>>;
  conflicts: Readonly<Record<string, string>>;
  /** Exactly one replacement per character-pool slot, in contract slot order, and no additions. */
  entries: readonly WorkshopCharacterPoolDlcReplacement[];
}>;

const regexReplacementSchema = workshopReplacementEntrySchema('regex', 'released');

function isCharacterPoolDlcCoreVersion(coreVersion: string): coreVersion is WorkshopCharacterPoolDlcCoreVersion {
  return (coreVersions as readonly string[]).includes(coreVersion);
}

/**
 * The official character-pool DLC release for one exact supported core
 * version: it requires exactly that core, conflicts with nothing and patches
 * the eight source character-pool Regex of the core in place. Each patch
 * changes only the slot's find expression and replacement to the reviewed
 * Workshop template; the card's host ID, script name, placement and switch
 * stay. It adds no entry of its own.
 *
 * The generator is pure. Publishing a release is an operator action through
 * the authoring API, never a side effect of building it.
 */
export function buildWorkshopCharacterPoolDlcRelease(coreVersion: string): WorkshopCharacterPoolDlcRelease {
  if (!isCharacterPoolDlcCoreVersion(coreVersion)) {
    throw new RangeError(`Core ${coreVersion} has no official character-pool DLC release`);
  }
  const entries = members.map(({ sourceEntryId }, slotIndex): WorkshopCharacterPoolDlcReplacement => {
    const entry = {
      type: 'regex',
      operation: 'replace',
      target: { packageId: DAOYUAN_CORE_ID, entryId: sourceEntryId },
      patch: workshopCharacterPoolSlotPatch(coreVersion, slotIndex).map((operation) => ({ ...operation })),
    } as const;
    regexReplacementSchema.parse(entry);
    return Object.freeze({
      ...entry,
      target: Object.freeze(entry.target),
      patch: Object.freeze(entry.patch.map((operation) => Object.freeze(operation))),
    });
  });
  const release = {
    packageId: packageIdSchemaV1.parse(dlcPackageId) as typeof dlcPackageId,
    version: packageVersionSchema.parse(coreVersion) as WorkshopCharacterPoolDlcCoreVersion,
    contentVersion: lowestWorkshopEntryContentVersion(entries),
    dependencies: Object.freeze({ [DAOYUAN_CORE_ID]: semverRangeSchema.parse(coreVersion) as typeof coreVersion }),
    conflicts: Object.freeze({}),
    entries: Object.freeze(entries),
  };
  return Object.freeze(release);
}

/** Every official character-pool DLC release, one per supported core version, in core order. */
export function buildWorkshopCharacterPoolDlcReleases(): readonly WorkshopCharacterPoolDlcRelease[] {
  return Object.freeze(coreVersions.map(buildWorkshopCharacterPoolDlcRelease));
}
