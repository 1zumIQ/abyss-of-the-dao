import { worldbookEntityDisplayNameSchemaV1 } from './entries';

/** Authoring policy only; historical content schemas retain their existing readers. */
export function isValidCharacterName(name: string): boolean {
  return !/[:：_]/u.test(name);
}

export const characterAuthoringNameSchema = worldbookEntityDisplayNameSchemaV1.refine(
  isValidCharacterName,
  'Character names cannot contain colons or underscores.',
);
