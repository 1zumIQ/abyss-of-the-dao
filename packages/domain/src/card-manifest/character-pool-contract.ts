import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  mapCharacterPoolSlots,
} from '@daoyuan/domain/tavern/character-regex-contract';

export const WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE =
  '>=5.2.0 <6.0.0' as const;

export const WORKSHOP_CHARACTER_POOL_SLOTS = mapCharacterPoolSlots(({ slot }) => slot);
export type WorkshopCharacterPoolSlot = typeof WORKSHOP_CHARACTER_POOL_SLOTS[number];
export type { WorkshopLegacyCharacterPools } from '@daoyuan/domain/tavern/character-regex-contract';

export type WorkshopCharacterPoolCoreVersion =
  typeof WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions[number];
