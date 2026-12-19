import { workshopDirectoryController } from '@daoyuan/domain/tavern/directory-contract';
import {
  lowestWorkshopEntryContentVersion,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';
import {
  DAOYUAN_CORE_ID,
  type WorkshopEntryPatchOperation,
} from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopCharacterPoolSlotPatch,
} from '@daoyuan/domain/tavern/character-regex-contract';

const { coreVersions, dlcPackageId, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;

/** The exact core versions the official character-pool DLC has a release for. */
export const WORKSHOP_CHARACTER_POOL_DLC_CORE_VERSIONS = coreVersions;

export type WorkshopCharacterPoolDlcCoreVersion = (typeof coreVersions)[number];

type InjectionTarget = Readonly<{
  operation: 'replace';
  target: Readonly<{ packageId: typeof DAOYUAN_CORE_ID; entryId: string }>;
}>;

export type WorkshopCharacterPoolDlcReplacement = InjectionTarget & (
  | Readonly<{ type: 'regex'; patch: readonly WorkshopEntryPatchOperation[] }>
  | Readonly<{ type: 'worldbook'; textPatch: typeof workshopDirectoryController.controllers[number]['textPatch'] }>
);

/** The content of one release of `dlc:daoyuan.workshop_character_pool`. */
export type WorkshopCharacterPoolDlcRelease = Readonly<{
  packageId: typeof dlcPackageId;
  /** Equal to the exact core version it requires, so historical ranges keep their meaning. */
  version: WorkshopCharacterPoolDlcCoreVersion;
  /** The lowest Entry Content version that carries replacements. */
  contentVersion: WorkshopEntryContentVersion;
  dependencies: Readonly<Record<typeof DAOYUAN_CORE_ID, WorkshopCharacterPoolDlcCoreVersion>>;
  conflicts: Readonly<Record<string, string>>;
  /** Regex slots in contract order, followed by the controllers on supported cards. */
  entries: readonly WorkshopCharacterPoolDlcReplacement[];
}>;

function isCharacterPoolDlcCoreVersion(coreVersion: string): coreVersion is WorkshopCharacterPoolDlcCoreVersion {
  return (coreVersions as readonly string[]).includes(coreVersion);
}

/**
 * The official character-pool DLC release for one exact supported core
 * version: it requires exactly that core, conflicts with nothing and patches
 * the eight original Regex and, from 5.7.0, the directory controllers. Each Regex patch
 * changes only the slot's find expression and replacement to the reviewed
 * Workshop template; the card's host ID, script name, placement and switch
 * stay. It adds no entry of its own.
 *
 * Preview and Tavern derive the same declarations without a download.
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
    return Object.freeze({
      ...entry,
      target: Object.freeze(entry.target),
      patch: Object.freeze(entry.patch.map((operation) => Object.freeze(operation))),
    });
  });
  if (coreVersion === workshopDirectoryController.version) {
    for (const { entryId, textPatch } of workshopDirectoryController.controllers) {
      entries.push({
        type: 'worldbook',
        operation: 'replace',
        target: { packageId: DAOYUAN_CORE_ID, entryId },
        textPatch,
      });
    }
  }
  const release = {
    packageId: dlcPackageId,
    version: coreVersion,
    contentVersion: lowestWorkshopEntryContentVersion(entries),
    dependencies: Object.freeze({ [DAOYUAN_CORE_ID]: coreVersion }),
    conflicts: Object.freeze({}),
    entries: Object.freeze(entries),
  };
  return Object.freeze(release);
}

/** Every official character-pool DLC release, one per supported core version, in core order. */
export function buildWorkshopCharacterPoolDlcReleases(): readonly WorkshopCharacterPoolDlcRelease[] {
  return Object.freeze(coreVersions.map(buildWorkshopCharacterPoolDlcRelease));
}

/** Each built-in declaration addresses exactly one stable original. */
export function injectionReplacements(version: string) {
  return buildWorkshopCharacterPoolDlcRelease(version).entries.map(({ type, target, ...edits }) => ({
    entryId: target.entryId, kind: type, target, ...edits,
  }));
}
