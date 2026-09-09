import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';

export { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT };

export const WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE =
  '>=5.2.0 <6.0.0' as const;

export const WORKSHOP_CHARACTER_POOL_SLOTS = Object.freeze(
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ slot }) => slot),
);

export type WorkshopCharacterPoolSlot =
  typeof WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[number]['slot'];

export type WorkshopLegacyCharacterPools = readonly [
  readonly string[],
  readonly string[],
  readonly string[],
  readonly string[],
  readonly string[],
  readonly string[],
  readonly string[],
  readonly string[],
];

export type WorkshopCharacterPoolCoreVersion =
  typeof WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.coreVersions[number];
