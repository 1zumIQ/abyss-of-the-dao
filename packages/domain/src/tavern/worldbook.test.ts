import { describe, expect, it } from 'vitest';

import {
  TAVERN_WORLDBOOK_POSITIONS,
  TAVERN_WORLDBOOK_ROLES,
  TAVERN_WORLDBOOK_SECONDARY_LOGIC,
  workshopTavernWorldbookEntrySchemaV2,
} from './worldbook';

const { position, strategy } = workshopTavernWorldbookEntrySchemaV2.shape;

describe('Worldbook codes', () => {
  it.each([
    ['position', TAVERN_WORLDBOOK_POSITIONS, position.shape.type.options],
    ['role', TAVERN_WORLDBOOK_ROLES, position.shape.role.options],
    ['secondary logic', TAVERN_WORLDBOOK_SECONDARY_LOGIC, strategy.shape.keysSecondary.shape.logic.options],
  ])('gives every %s of the entry contract exactly one code', (_name, codes, options) => {
    expect([...codes].sort()).toEqual([...options].sort());
  });

  // SillyTavern stores these numbers and signed Worldbook bodies carry them.
  it('keeps the numbers SillyTavern stores', () => {
    expect(TAVERN_WORLDBOOK_POSITIONS.indexOf('at_depth')).toBe(4);
    expect(TAVERN_WORLDBOOK_POSITIONS.indexOf('before_example_messages')).toBe(5);
    expect(TAVERN_WORLDBOOK_ROLES).toEqual(['system', 'user', 'assistant']);
    expect(TAVERN_WORLDBOOK_SECONDARY_LOGIC).toEqual(['and_any', 'not_all', 'not_any', 'and_all']);
  });
});
