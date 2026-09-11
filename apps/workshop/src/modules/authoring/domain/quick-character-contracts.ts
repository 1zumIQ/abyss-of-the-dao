import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { characterAuthoringNameSchema } from '@/modules/content/domain/character-name';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@/modules/content/domain/primitives';

const QUICK_CHARACTER_TITLE_PREFIX = '工坊角色：';

export const quickCharacterNameSchema = characterAuthoringNameSchema.max(
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH - QUICK_CHARACTER_TITLE_PREFIX.length,
);

export const createQuickCharacterCommandSchemaV1 = createEnvelopeSchema(1, z.object({
  clientRequestId: z.uuidv7(),
  characterName: quickCharacterNameSchema,
}));

export type CreateQuickCharacterCommandV1 = z.infer<typeof createQuickCharacterCommandSchemaV1>;
export type WorkshopAuthoringMode = 'full' | 'single_character';

export function quickCharacterTitle(name: string): string {
  return `${QUICK_CHARACTER_TITLE_PREFIX}${name}`;
}
