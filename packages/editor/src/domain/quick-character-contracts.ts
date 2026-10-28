import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/identity-contracts';
import { characterAuthoringNameSchema } from '@daoyuan/domain/mod-content/character-name';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';

const QUICK_CHARACTER_TITLE_PREFIX = 'MOD: ';

/** The name must fit both the entity name and the derived package title. */
export const QUICK_CHARACTER_NAME_MAX_LENGTH = Math.min(
  WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH - QUICK_CHARACTER_TITLE_PREFIX.length,
);

export const quickCharacterNameSchema = characterAuthoringNameSchema.max(
  QUICK_CHARACTER_NAME_MAX_LENGTH,
);

export const createQuickCharacterCommandSchemaV1 = createEnvelopeSchema(1, z.object({
  clientRequestId: z.uuidv7(),
  characterName: quickCharacterNameSchema,
}));

export type CreateQuickCharacterCommandV1 = z.infer<typeof createQuickCharacterCommandSchemaV1>;

export function quickCharacterTitle(name: string): string {
  return `${QUICK_CHARACTER_TITLE_PREFIX}${name}`;
}
