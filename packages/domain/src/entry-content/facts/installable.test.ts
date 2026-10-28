import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  installableWorkshopEntryKindSchemaAt,
  installableWorkshopEntryKindsAt,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopInstallableEntry,
  workshopInstallableEntries,
} from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_KIND_FACTS, WORKSHOP_ENTRY_KINDS } from '@daoyuan/domain/entry-content/kinds';

describe('installable entry kinds', () => {
  it('derives each version\'s installable kinds from the installable fact alone', () => {
    for (const version of WORKSHOP_ENTRY_CONTENT_VERSIONS) {
      const expected = workshopEntryKindsAt(version)
        .filter((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].installable);
      expect(installableWorkshopEntryKindsAt(version)).toEqual(expected);
      expect(installableWorkshopEntryKindSchemaAt(version).options).toEqual(expected);
    }
  });

  it('keeps exactly the entries of installable kinds, in key order', () => {
    const entries = Object.fromEntries(WORKSHOP_ENTRY_KINDS.map((type, index) => [
      `entry-${String(index)}`,
      { type },
    ]));
    const installable = WORKSHOP_ENTRY_KINDS.filter((kind) => WORKSHOP_ENTRY_KIND_FACTS[kind].installable);

    expect(workshopInstallableEntries(entries).map(([, { type }]) => type)).toEqual(installable);
    for (const type of WORKSHOP_ENTRY_KINDS) {
      expect(isWorkshopInstallableEntry({ type })).toBe(WORKSHOP_ENTRY_KIND_FACTS[type].installable);
    }
  });
});
