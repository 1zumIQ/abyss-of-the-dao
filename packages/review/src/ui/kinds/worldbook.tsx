import { projectDefaultModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { entityReviewKind } from './entity';
import { reviewEntryKindLabel } from './labels';

export const worldbookReviewKind = entityReviewKind({
  label: reviewEntryKindLabel('worldbook'),
  imagePlacement: 'top',
  groupImages: projectDefaultModalImageGroups,
  badge: (translateCopy) => translateCopy("regexsettings.worldbook"),
});
