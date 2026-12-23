import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_ENTRY_CONTENT_VERSIONS,
  installableWorkshopEntryKindSchemaAt,
  installableWorkshopEntryKindsAt,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { isWorkshopInstallableEntry } from '@daoyuan/domain/entry-content/facts';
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

  it('reads an entry as installable exactly when its kind is', () => {
    for (const type of WORKSHOP_ENTRY_KINDS) {
      expect(isWorkshopInstallableEntry({ type })).toBe(WORKSHOP_ENTRY_KIND_FACTS[type].installable);
    }
  });
});
