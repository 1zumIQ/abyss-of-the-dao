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
      sourceEntryId: 'daoyuan.regex.玄天界低阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.玄天界低阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_NPC_HIGH',
      sourceEntryId: 'daoyuan.regex.玄天界高阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.玄天界高阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_FAIRY_LOW',
      sourceEntryId: 'daoyuan.regex.仙界低阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.仙界低阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_FAIRY_HIGH',
      sourceEntryId: 'daoyuan.regex.仙界高阶随机npc注入',
      generatedEntryId: 'daoyuan.regex.仙界高阶随机npc注入.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_BEAUTY',
      sourceEntryId: 'daoyuan.regex.玄天界绝色榜人物注入1',
      generatedEntryId: 'daoyuan.regex.玄天界绝色榜人物注入1.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_JUESE',
      sourceEntryId: 'daoyuan.regex.玄天界绝色榜人物注入2',
      generatedEntryId: 'daoyuan.regex.玄天界绝色榜人物注入2.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_XUAN',
      sourceEntryId: 'daoyuan.regex.仙界绝色榜人物注入1',
      generatedEntryId: 'daoyuan.regex.仙界绝色榜人物注入1.workshop',
    }),
    Object.freeze({
      slot: 'RANDOM_XIAN',
      sourceEntryId: 'daoyuan.regex.仙界绝色榜人物注入2',
      generatedEntryId: 'daoyuan.regex.仙界绝色榜人物注入2.workshop',
    }),
  ] as const),
} as const);

/**
 * Reviewed `replaceString` of a generated character-pool Regex. Installed
 * Regex carry these exact bytes; the Tavern runtime recognizes its enabled
 * slots by them, so changing the template changes both producer and reader.
 */
export function workshopCharacterPoolReplaceString(
  coreVersion: string,
  slotIndex: number,
): string {
  return '<%= (await window.parent.__DaoyuanWorkshopRuntime__.characters.randLegacy({ '
    + `coreVersion: '${coreVersion}', chatId, turn: lastMessageId `
    + `}))?.[${slotIndex}] ?? '' %>`;
}
