import { projectCharacterModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { entityReviewKind } from './entity';

export const characterReviewKind = entityReviewKind({
  kind: 'character',
  imagePlacement: 'side',
  groupImages: projectCharacterModalImageGroups,
});
