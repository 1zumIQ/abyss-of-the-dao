import { translate, DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { projectCharacterModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { messages as detailMessages } from '../display/messages';
import { entityReviewKind } from './entity';

export const characterReviewKind = entityReviewKind({
  label: translate(detailMessages, DEFAULT_LOCALE, "entrytypelabels.character"),
  imagePlacement: 'side',
  groupImages: projectCharacterModalImageGroups,
  badge: (translateCopy) => translateCopy("reviewsubmissionmodal.character"),
});
