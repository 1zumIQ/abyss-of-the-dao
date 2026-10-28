import type { ReactElement } from 'react';

import type { projectCharacterModalImageGroups } from '@daoyuan/modal/portrait-controls';
import type { ConsumerReleaseEntryDetailPageV1 } from '@daoyuan/registry/domain/release-document-presentation';
import type { registryMessages } from '@daoyuan/registry/messages';

export type ConsumerReleaseEntrySourcePageV1 = Extract<
  ConsumerReleaseEntryDetailPageV1,
  Readonly<{ presentation: 'source' }>
>;

export type RegistryEntrySourceModalProps = Readonly<{
  detail: ConsumerReleaseEntrySourcePageV1;
  onClose(): void;
}>;

/** How a release entry modal presents one entry kind. */
export type RegistryEntryKind = Readonly<{
  /**
   * The structured summary of a complete single-page source, or null to keep
   * the paginated source view.
   */
  sourceModal(props: RegistryEntrySourceModalProps): ReactElement | null;
  /** How a projected ModalAsset of this kind is laid out; only entity kinds project one. */
  modalAsset?: Readonly<{
    labelKey: keyof typeof registryMessages.en;
    imagePlacement: 'top' | 'side';
    groupImages: typeof projectCharacterModalImageGroups;
  }>;
}>;
