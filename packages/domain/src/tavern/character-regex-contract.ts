import { WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

/**
 * Reviewed relation between the legacy character-pool Regex entries and the
 * Workshop-generated runtime entries. This module intentionally has no codec
 * dependencies so generated browser projections can reuse the same authority.
 */
export const WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT = Object.freeze({
  coreVersions: WORKSHOP_CHARACTER_POOL_CORE_VERSIONS,
  componentIds: Object.freeze({
    legacy: 'daoyuan.regex.legacy_character_injection',
    workshop: 'daoyuan.regex.workshop_character_injection',
  } as const),
  members: Object.freeze([
    Object.freeze({
      slot: 'RANDOM_NPC',
      pool: 'automaticEncounters',
      sourceEntryId: 'daoyuan.regex.玄天界低阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.玄天界低阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_NPC_HIGH',
      pool: 'automaticEncounters',
      sourceEntryId: 'daoyuan.regex.玄天界高阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.玄天界高阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_FAIRY_LOW',
      pool: 'automaticEncounters',
      sourceEntryId: 'daoyuan.regex.仙界低阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.仙界低阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_FAIRY_HIGH',
      pool: 'automaticEncounters',
      sourceEntryId: 'daoyuan.regex.仙界高阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.仙界高阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_BEAUTY',
      pool: 'beautyRankings',
      sourceEntryId: 'daoyuan.regex.玄天界绝色榜人物注入1',
      generatedEntryId: 'daoyuan.regex.玄天界绝色榜人物注入1.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_JUESE',
      pool: 'beautyRankings',
      sourceEntryId: 'daoyuan.regex.玄天界绝色榜人物注入2',
      generatedEntryId: 'daoyuan.regex.玄天界绝色榜人物注入2.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_XUAN',
      pool: 'beautyRankings',
      sourceEntryId: 'daoyuan.regex.仙界绝色榜人物注入1',
      generatedEntryId: 'daoyuan.regex.仙界绝色榜人物注入1.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_XIAN',
      pool: 'beautyRankings',
      sourceEntryId: 'daoyuan.regex.仙界绝色榜人物注入2',
      generatedEntryId: 'daoyuan.regex.仙界绝色榜人物注入2.workshop',
    }),
  ] as const),
} as const);

function slotPlaceholder(slotIndex: number): string {
  const member = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slotIndex];
  if (member === undefined) {
    throw new RangeError(`Unknown character-pool slot index: ${slotIndex}`);
  }
  return member.slot;
}

/**
 * Reviewed `replaceString` of a generated character-pool Regex. Installed
 * Regex carry these exact bytes; the Tavern runtime recognizes its enabled
 * slots by them, so changing the template changes both producer and reader.
 *
 * Prompt Template evaluates this on every generation, including when the
 * Workshop Scripts are disabled, still loading or failed to start, and the
 * Runtime global is therefore absent. Any step that cannot supply a name then
 * leaves the slot's own placeholder in the prompt, which is what an inactive
 * Regex would have left, instead of throwing or inserting nothing.
 */
export function workshopCharacterPoolReplaceString(
  coreVersion: string,
  slotIndex: number,
): string {
  return '<%= (await window.parent.__DaoyuanWorkshopRuntime__?.characters?.randLegacy?.({ '
    + `coreVersion: '${coreVersion}', chatId, turn: lastMessageId `
    + `}))?.[${slotIndex}] ?? '[${slotPlaceholder(slotIndex)}]' %>`;
}

/**
 * Reviewed `findRegex` of a generated character-pool Regex: its placeholder as
 * a global expression with the opening slash SillyTavern needs to read the
 * flag. The cards' source expressions are non-global, so only the first of
 * several placeholders in an entry was replaced, and one is missing its
 * opening slash, which makes SillyTavern read `/g` as literal text. Generated
 * Regex are Workshop-owned, so they carry the corrected expression; source
 * Regex stay as the card authored them.
 */
export function workshopCharacterPoolFindRegex(slot: string): string {
  return `/\\[${slot}\\]/g`;
}

/**
 * `replaceString` values generated before the Runtime-absent fallback. Cards
 * that installed the Workshop implementation then still carry them, so
 * readers recognize these bytes as the same reviewed implementation.
 */
export function workshopCharacterPoolSupersededReplaceStrings(
  coreVersion: string,
  slotIndex: number,
): readonly string[] {
  return [
    '<%= (await window.parent.__DaoyuanWorkshopRuntime__.characters.randLegacy({ '
      + `coreVersion: '${coreVersion}', chatId, turn: lastMessageId `
      + `}))?.[${slotIndex}] ?? '' %>`,
  ];
}

/**
 * The current reviewed form of an installed generated character-pool Regex
 * whose replacement is one of the slot's superseded templates, or null when it
 * is not. Only the Workshop-owned fields change: the replacement becomes the
 * current template of the same core version and the expression the reviewed
 * global one; every other field keeps its installed value. Callers upgrade
 * only a body that equals a superseded reviewed form exactly, never one a
 * user edited.
 */
export function upgradeWorkshopCharacterPoolSupersededRegex<
  Content extends Readonly<{ findRegex: string; replaceString: string }>,
>(slotIndex: number, content: Content): Content | null {
  const slot = slotPlaceholder(slotIndex);
  const coreVersion = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions.find(
    (candidate) => workshopCharacterPoolSupersededReplaceStrings(candidate, slotIndex)
      .includes(content.replaceString),
  );
  return coreVersion === undefined
    ? null
    : {
        ...content,
        findRegex: workshopCharacterPoolFindRegex(slot),
        replaceString: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
      };
}
