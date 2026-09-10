import { worldbookEntityDisplayNameSchemaV1 } from './entries';

/** Authoring policy only; historical content schemas retain their existing readers. */
export function isValidCharacterName(name: string): boolean {
  return !/[:：_]/u.test(name);
}

export const characterAuthoringNameSchema = worldbookEntityDisplayNameSchemaV1.refine(
  isValidCharacterName,
  '角色名称不能包含中英文冒号或英文下划线。',
);
