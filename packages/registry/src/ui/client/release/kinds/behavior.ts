import type { ReactElement } from 'react';

import type { projectCharacterModalImageGroups } from '@daoyuan/modal/portrait-controls';
import type { ConsumerReleaseEntryDetailPageV1 } from '@daoyuan/registry/domain/release-document-presentation';
import type { registryMessages } from '@daoyuan/registry/messages';

/** The source page of an addition: its own body as text. */
export type ConsumerReleaseEntrySourcePageV1 = Extract<
  ConsumerReleaseEntryDetailPageV1,
  Readonly<{ presentation: 'source'; operation: 'add' }>
>;

export type RegistryEntrySourceModalProps = Readonly<{
  detail: ConsumerReleaseEntrySourcePageV1;
  onClose(): void;
}>;

/** How a release entry modal presents one entry kind. */
export type RegistryEntryKind = Readonly<{
  /**
   * The structured summary of an addition's complete single-page source, or
   * null to keep the paginated source view. A replacement is always shown as
   * its target and patch source, whatever its kind.
   */
  sourceModal(props: RegistryEntrySourceModalProps): ReactElement | null;
  /** How a projected ModalAsset of this kind is laid out; only entity kinds project one. */
  modalAsset?: Readonly<{
    labelKey: keyof typeof registryMessages.en;
    groupImages: typeof projectCharacterModalImageGroups;
  }>;
}>;
