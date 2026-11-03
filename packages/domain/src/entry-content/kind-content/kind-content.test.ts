import { describe, expect, it } from 'vitest';

import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';
import {
  regexEntrySchemaV1,
  worldbookEntrySchemaV1,
  worldbookExtensionsSchemaV1,
} from './index';

const regex = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: '旧名：保留',
  disabled: false,
  runOnEdit: false,
  findRegex: '/example/gu',
  trimStrings: [],
  replaceString: '',
  placement: [1, 2],
  substituteRegex: 2,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
};

describe('shared Workshop content fields', () => {
  it('preserves precise duplicate trigger and placement locations', () => {
    const triggers = worldbookExtensionsSchemaV1.shape.triggers.safeParse([
      'normal', 'swipe', 'normal', 'swipe',
    ]);
    expect(triggers.success).toBe(false);
    if (!triggers.success) {
      expect(triggers.error.issues.map(({ path }) => path)).toEqual([[2], [3]]);
    }

    const placements = regexEntrySchemaV1.shape.placement.safeParse([2, 1, 1]);
    expect(placements.success).toBe(false);
    if (!placements.success) {
      expect(placements.error.issues.map(({ path }) => path)).toEqual([[2], [1]]);
    }
  });

  it('keeps historical field boundaries and strict unknown-field rejection', () => {
    expect(worldbookEntrySchemaV1.shape.keys.parse(['x'.repeat(4_097)]))
      .toEqual(['x'.repeat(4_097)]);
    expect(regexEntrySchemaV1.shape.substituteRegex.parse(2)).toBe(2);
    expect(regexEntrySchemaV1.shape.placement.parse([1, 2, 3, 5, 6]))
      .toEqual([1, 2, 3, 5, 6]);
    expect(regexEntrySchemaV1.shape.scriptName.parse('旧名：保留'))
      .toBe('旧名：保留');
    expect(regexEntrySchemaV1.shape.scriptName.safeParse(' leading').success)
      .toBe(false);
    expect(worldbookEntrySchemaV1.shape.content.safeParse('line\r\n').success)
      .toBe(false);
    expect(worldbookEntrySchemaV1.shape.content.safeParse('e\u0301').success)
      .toBe(false);
    expect(worldbookEntrySchemaV1.shape.content.safeParse('\ud800').success)
      .toBe(false);
    expect(regexEntrySchemaV1.parse(regex)).toEqual(regex);
    expect(regexEntrySchemaV1.safeParse({ ...regex, unknown: true }).success)
      .toBe(false);
  });

  it('admits long non-ASCII entry titles and names up to the entry text capacity', () => {
    const prefix = '人物详情：辟易川<!--ACU_SKILL_META_START{"k":"';
    const suffix = '"}ACU_SKILL_META_END-->';
    const title = `${prefix}${'注'.repeat(
      WORKSHOP_CONTENT_NAME_MAX_LENGTH - prefix.length - suffix.length,
    )}${suffix}`;
    expect(title).toHaveLength(WORKSHOP_CONTENT_NAME_MAX_LENGTH);
    const extensions = worldbookExtensionsSchemaV1.shape;
    for (const schema of [
      worldbookEntrySchemaV1.shape.comment,
      extensions.outlet_name,
      extensions.group,
      extensions.automation_id,
      regexEntrySchemaV1.shape.scriptName,
    ]) {
      expect(schema.parse(title)).toBe(title);
      expect(schema.safeParse(`${title}名`).success).toBe(false);
    }
  });

  it('retains the author depth relation error at the ending depth field', () => {
    const parsed = regexEntrySchemaV1.safeParse({
      ...regex,
      minDepth: 4,
      maxDepth: 4,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.map(({ path }) => path)).toEqual([['maxDepth']]);
    }
  });
});
