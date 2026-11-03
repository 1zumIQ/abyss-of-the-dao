import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { RegistryEntryKind } from './behavior';
import { characterRegistryKind, worldbookRegistryKind } from './entity';
import { regexRegistryKind } from './regex';
import { scriptRegistryKind } from './script';

export type { RegistryEntryKind } from './behavior';
export { EntryDetailSettings, EntryModalSummaryHead } from './modal-parts';

/** Per-kind release entry modal renderers. */
const REGISTRY_ENTRY_KINDS = {
  worldbook: worldbookRegistryKind,
  character: characterRegistryKind,
  regex: regexRegistryKind,
  script: scriptRegistryKind,
} satisfies Record<WorkshopEntryKind, RegistryEntryKind>;

/** Release entry groups, one per kind, in vocabulary order. */
export const REGISTRY_ENTRY_GROUP_ORDER = Object.keys(REGISTRY_ENTRY_KINDS) as readonly WorkshopEntryKind[];

export function registryEntryKind(kind: WorkshopEntryKind): RegistryEntryKind {
  return REGISTRY_ENTRY_KINDS[kind];
}
