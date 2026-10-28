import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

/** Authoring policy only; historical content schemas retain their existing readers. */
export function isValidCharacterName(name: string): boolean {
  return !/[:：_]/u.test(name);
}

export const characterAuthoringNameSchema = workshopDymodEntityDisplayNameSchemaV1.refine(
  isValidCharacterName,
  'Character names cannot contain colons or underscores.',
);
