import {
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';

import type { RegistryEntryKind } from './behavior';

/**
 * Worldbook and Character entries render their projected ModalAsset; a source
 * page is only the paginated fallback.
 */
export const worldbookRegistryKind = {
  sourceModal: () => null,
  modalAsset: {
    labelKey: 'worldbook',
    imagePlacement: 'top',
    groupImages: projectDefaultModalImageGroups,
  },
} satisfies RegistryEntryKind;

export const characterRegistryKind = {
  sourceModal: () => null,
  modalAsset: {
    labelKey: 'character',
    imagePlacement: 'side',
    groupImages: projectCharacterModalImageGroups,
  },
} satisfies RegistryEntryKind;

const ENTITY_REGISTRY_KINDS = { worldbook: worldbookRegistryKind, character: characterRegistryKind };

/**
 * The layout of a projected ModalAsset. The ModalAsset view imports this
 * module alone, so its closure stays free of the source renderers.
 */
export function registryModalAssetPresentation(
  kind: keyof typeof ENTITY_REGISTRY_KINDS,
): NonNullable<RegistryEntryKind['modalAsset']> {
  return ENTITY_REGISTRY_KINDS[kind].modalAsset;
}
