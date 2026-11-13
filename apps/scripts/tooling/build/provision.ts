import type { CreatorProvision } from '@daoyuan/app-manifest/provisions';

import { buildCharacterCreator } from './build-character-creator';

/** The Character Creator Regex artifact, for `creator build`. */
export const creator = {
  build: (request, context) => buildCharacterCreator({ ...request, environment: context.environment }),
} satisfies CreatorProvision;
