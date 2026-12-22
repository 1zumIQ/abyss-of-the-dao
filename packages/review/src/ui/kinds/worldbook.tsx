import { projectDefaultModalImageGroups } from '@daoyuan/modal/portrait-controls';

import { entityReviewKind } from './entity';

export const worldbookReviewKind = entityReviewKind({
  kind: 'worldbook',
  imagePlacement: 'top',
  groupImages: projectDefaultModalImageGroups,
});
