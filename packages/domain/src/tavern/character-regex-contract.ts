import { injectionId, WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

/**
 * Reviewed relation between the card's eight character-pool Regex entries and
 * the Workshop bodies the official character-pool DLC gives them. This module
 * intentionally has no codec dependencies so generated browser projections can
 * reuse the same authority.
 *
 * `dlcPackageId` is the one official package that delivers Workshop
 * character-pool injection: each of its releases requires one exact core
 * version and patches the eight `sourceEntryId` Regex in place. `componentIds`
 * and `generatedEntryId` are the identities of the two card components that
 * shipped before it. They remain only to read history: historical relations,
 * shipped CardManifests and the plans and Ledgers of earlier runtimes.
 */
export const WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT = Object.freeze({
  coreVersions: WORKSHOP_CHARACTER_POOL_CORE_VERSIONS,
  dlcPackageId: injectionId,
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

type Members = typeof WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members;
type SlotValues<Slots extends readonly unknown[], Value> = { readonly [I in keyof Slots]: Value };
export type CharacterPoolSlots<Value> = SlotValues<Members, Value>;
export type WorkshopLegacyCharacterPools = CharacterPoolSlots<readonly string[]>;

/** Array.map preserves the contract's slot order and length, which TypeScript otherwise widens. */
export function mapCharacterPoolSlots<Value>(
  project: (member: Members[number], slot: number) => Value,
): CharacterPoolSlots<Value> {
  return Object.freeze(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(project)) as CharacterPoolSlots<Value>;
}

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

/** Replace strings accepted as the reviewed current or historical pool template. */
export function workshopCharacterPoolLegacyReplaceStrings(
  content: unknown,
  ownerVersion: string,
  slotIndex: number,
): readonly string[] {
  const current = typeof content === 'object' && content !== null && !Array.isArray(content)
    && 'replaceString' in content && typeof content.replaceString === 'string'
    ? [content.replaceString] : [];
  return [...current, ...workshopCharacterPoolSupersededReplaceStrings(ownerVersion, slotIndex)];
}

/** Whether a Regex body is a reviewed current or historical pool template. */
export function isWorkshopCharacterPoolLegacyBody(
  coreVersion: string,
  slotIndex: number,
  body: unknown,
  originalFindRegex?: string,
): boolean {
  if (typeof body !== 'object' || body === null || !('findRegex' in body) || !('replaceString' in body)) return false;
  const findRegex = body.findRegex;
  const replaceString = body.replaceString;
  return typeof findRegex === 'string' && typeof replaceString === 'string'
    && (findRegex === workshopCharacterPoolFindRegex(slotPlaceholder(slotIndex)) || findRegex === originalFindRegex)
    && workshopCharacterPoolLegacyReplaceStrings({ replaceString }, coreVersion, slotIndex).includes(replaceString);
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

/**
 * The patch one release of the character-pool DLC declares for one slot, for
 * the exact core version that release requires. It changes only the find
 * expression and the replacement of the slot's source Regex; the host ID,
 * script name, placement and switch stay the card's.
 */
export function workshopCharacterPoolSlotPatch(
  coreVersion: string,
  slotIndex: number,
): readonly [
  Readonly<{ op: 'replace'; path: '/findRegex'; value: string }>,
  Readonly<{ op: 'replace'; path: '/replaceString'; value: string }>,
] {
  return Object.freeze([
    Object.freeze({
      op: 'replace' as const,
      path: '/findRegex' as const,
      value: workshopCharacterPoolFindRegex(slotPlaceholder(slotIndex)),
    }),
    Object.freeze({
      op: 'replace' as const,
      path: '/replaceString' as const,
      value: workshopCharacterPoolReplaceString(coreVersion, slotIndex),
    }),
  ]);
}

/**
 * Whether a Regex body is the reviewed Workshop body of one slot for one core
 * version: the template the runtime recognizes its enabled slots by. The
 * merged result of each of the eight targets must be this before it is
 * written, whatever other patches the slot also received.
 */
export function isWorkshopCharacterPoolSlotBody(
  coreVersion: string,
  slotIndex: number,
  body: unknown,
): boolean {
  return typeof body === 'object' && body !== null && 'findRegex' in body && 'replaceString' in body
    && body.findRegex === workshopCharacterPoolFindRegex(slotPlaceholder(slotIndex))
    && body.replaceString === workshopCharacterPoolReplaceString(coreVersion, slotIndex);
}
