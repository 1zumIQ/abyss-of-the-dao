import { translate, DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { projectDefaultModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { messages as detailMessages } from '../display/messages';
import { entityReviewKind } from './entity';

export const worldbookReviewKind = entityReviewKind({
  label: translate(detailMessages, DEFAULT_LOCALE, "regexplacementlabels.worldbook"),
  imagePlacement: 'top',
  groupImages: projectDefaultModalImageGroups,
  badge: (translateCopy) => translateCopy("regexsettings.worldbook"),
});
