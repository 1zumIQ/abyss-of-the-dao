import { projectCharacterModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { entityReviewKind } from './entity';
import { reviewEntryKindLabel } from './labels';

export const characterReviewKind = entityReviewKind({
  kind: 'character',
  label: reviewEntryKindLabel('character'),
  imagePlacement: 'side',
  groupImages: projectCharacterModalImageGroups,
  badge: (translateCopy) => translateCopy("reviewsubmissionmodal.character"),
});
