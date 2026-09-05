import { describe, expect, it } from 'vitest';
import {
  IMAGE_COMMENT_MAX_LENGTH,
  IMAGE_NAME_MAX_LENGTH,
} from '@daoyuan/catalog/images';
import {
  characterEntrySchemaV1,
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
  worldbookEntrySchemaV1,
  type RegexEntryV1,
  type WorldbookEntryV1,
} from './entries';
import {
  assetIdSchema,
  blobIdSchema,
  descriptionTextSchema,
  displayLabelSchema,
  displayTextSchema,
  entryIdSchema,
  labelSchema,
  normalizedTextSchema,
  packageSummarySchema,
  packageTitleSchema,
  WORKSHOP_DESCRIPTION_MAX_LENGTH,
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from './primitives';

const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

const createWorldbookEntry = (): WorldbookEntryV1 => ({
  id: 12,
  keys: ['道源', 'Tavern'],
  secondary_keys: [],
  comment: 'A comment\nwith LF',
  content: 'Entry content',
  constant: false,
  selective: true,
  insertion_order: 100,
  enabled: true,
  position: 'before_char',
  use_regex: true,
  extensions: {
    position: 0,
    exclude_recursion: false,
    display_index: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    selectiveLogic: 0,
    outlet_name: '',
    group: '',
    group_override: false,
    group_weight: 100,
    prevent_recursion: false,
    delay_until_recursion: false,
    scan_depth: null,
    match_whole_words: null,
    use_group_scoring: false,
    case_sensitive: null,
    automation_id: '',
    role: 0,
    vectorized: false,
    sticky: null,
    cooldown: null,
    delay: null,
    match_persona_description: false,
    match_character_description: false,
    match_character_personality: false,
    match_character_depth_prompt: false,
    match_scenario: false,
    match_creator_notes: false,
    triggers: ['normal', 'continue'],
    ignore_budget: false,
  },
});

const createRegexEntry = (): RegexEntryV1 => ({
  id: '550e8400-e29b-41d4-a716-446655440000',
  scriptName: 'Normalize names',
  disabled: false,
  runOnEdit: true,
  findRegex: '/name/gi',
  trimStrings: [],
  replaceString: 'Name',
  placement: [1, 2, 5],
  substituteRegex: 0,
  minDepth: -1,
  maxDepth: 5,
  markdownOnly: false,
  promptOnly: false,
});

describe('Workshop V1 entry primitives', () => {
  it('accepts only NFC text with LF line endings and trimmed labels', () => {
    expect(normalizedTextSchema.safeParse('é\n道源').success).toBe(true);
    expect(normalizedTextSchema.safeParse('道渊 \uD83E\uDDED').success).toBe(true);
    expect(normalizedTextSchema.safeParse('e\u0301').success).toBe(false);
    expect(normalizedTextSchema.safeParse('line\r\n').success).toBe(false);
    expect(normalizedTextSchema.safeParse('lone high \uD800').success).toBe(false);
    expect(normalizedTextSchema.safeParse('lone low \uDC00').success).toBe(false);
    expect(labelSchema.safeParse('name').success).toBe(true);
    expect(labelSchema.safeParse(' name ').success).toBe(false);
    expect(labelSchema.safeParse('').success).toBe(false);
  });

  it('accepts only canonical content identifiers', () => {
    expect(blobIdSchema.safeParse(`sha256:${'a'.repeat(64)}`).success).toBe(true);
    expect(assetIdSchema.safeParse(assetId).success).toBe(true);
    expect(entryIdSchema.safeParse(entryId).success).toBe(true);

    expect(blobIdSchema.safeParse(`sha256:${'A'.repeat(64)}`).success).toBe(false);
    expect(assetIdSchema.safeParse(assetId.toUpperCase()).success).toBe(false);
    expect(entryIdSchema.safeParse(entryId.replace('-7', '-4')).success).toBe(false);
  });

  it('owns the display text limits shared by public projections', () => {
    expect(packageTitleSchema.safeParse('t'.repeat(
      WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
    )).success).toBe(true);
    expect(packageTitleSchema.safeParse('t'.repeat(
      WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1,
    )).success).toBe(false);
    expect(packageSummarySchema.safeParse('s'.repeat(
      WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
    )).success).toBe(true);
    expect(packageSummarySchema.safeParse('s'.repeat(
      WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1,
    )).success).toBe(false);
    expect(displayTextSchema.safeParse('x'.repeat(
      WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
    )).success).toBe(true);
    expect(displayLabelSchema.safeParse('x'.repeat(
      WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1,
    )).success).toBe(false);
    expect(descriptionTextSchema.safeParse('x'.repeat(
      WORKSHOP_DESCRIPTION_MAX_LENGTH,
    )).success).toBe(true);
    expect(descriptionTextSchema.safeParse('x'.repeat(
      WORKSHOP_DESCRIPTION_MAX_LENGTH + 1,
    )).success).toBe(false);
  });
});

describe('Workshop V1 Worldbook entries', () => {
  it('parses the strict release shape', () => {
    expect(worldbookEntrySchemaV1.parse(createWorldbookEntry())).toEqual(createWorldbookEntry());
    expect(worldbookEntrySchemaV1.safeParse({
      ...createWorldbookEntry(),
      unknown: true,
    }).success).toBe(false);
  });

  it('keeps the compatibility position projection consistent', () => {
    expect(worldbookEntrySchemaV1.safeParse({
      ...createWorldbookEntry(),
      position: 'after_char',
    }).success).toBe(false);

    const afterCharacter = createWorldbookEntry();
    afterCharacter.position = 'after_char';
    afterCharacter.extensions.position = 4;
    expect(worldbookEntrySchemaV1.safeParse(afterCharacter).success).toBe(true);
  });

  it('rejects duplicate triggers and non-canonical recursion delays', () => {
    const duplicateTriggers = createWorldbookEntry();
    duplicateTriggers.extensions.triggers = ['normal', 'normal'];
    expect(worldbookEntrySchemaV1.safeParse(duplicateTriggers).success).toBe(false);

    const legacyDelay = createWorldbookEntry();
    legacyDelay.extensions.delay_until_recursion = 1;
    expect(worldbookEntrySchemaV1.safeParse(legacyDelay).success).toBe(false);
  });

  it('bounds source names that configuration presentation will display', () => {
    expect(worldbookEntrySchemaV1.safeParse({
      ...createWorldbookEntry(),
      comment: 'c'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
    }).success).toBe(true);
    expect(worldbookEntrySchemaV1.safeParse({
      ...createWorldbookEntry(),
      comment: 'c'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
    }).success).toBe(false);
  });
});

describe('Workshop V1 Regex entries', () => {
  it('accepts lowercase UUIDv4 IDs and ordered current placements', () => {
    expect(regexEntrySchemaV1.safeParse(createRegexEntry()).success).toBe(true);
    expect(regexEntrySchemaV1.safeParse({
      ...createRegexEntry(),
      id: createRegexEntry().id.toUpperCase(),
    }).success).toBe(false);
  });

  it('rejects duplicate, unordered, deprecated, and legacy placements', () => {
    for (const placement of [[1, 1], [2, 1], [0], [4]]) {
      expect(regexEntrySchemaV1.safeParse({
        ...createRegexEntry(),
        placement,
      }).success).toBe(false);
    }
  });

  it('requires maxDepth to be strictly greater than minDepth when both exist', () => {
    expect(regexEntrySchemaV1.safeParse({
      ...createRegexEntry(),
      minDepth: 5,
      maxDepth: 5,
    }).success).toBe(false);
    expect(regexEntrySchemaV1.safeParse({
      ...createRegexEntry(),
      minDepth: null,
      maxDepth: 0,
    }).success).toBe(true);
  });

  it('bounds the displayed script name', () => {
    expect(regexEntrySchemaV1.safeParse({
      ...createRegexEntry(),
      scriptName: 'r'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
    }).success).toBe(true);
    expect(regexEntrySchemaV1.safeParse({
      ...createRegexEntry(),
      scriptName: 'r'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
    }).success).toBe(false);
  });
});

describe('Workshop V1 Worldbook entities', () => {
  it.each(['角色详情:雪', '角色详情：雪', '艾琳·夜风'])(
    'keeps shipped entity names accepted by the byte schema: %s',
    (displayName) => {
      const entity = { displayName, worldbook: createWorldbookEntry(), images: [] };
      expect(worldbookEntitySchemaV1.safeParse(entity).success).toBe(true);
      expect(characterEntrySchemaV1.safeParse(entity).success).toBe(true);
    },
  );

  it('accepts upstream-aligned image metadata for characters and worldbooks', () => {
    const entity = {
      displayName: '道源',
      worldbook: createWorldbookEntry(),
      images: [{
        assetId,
        theme: '默认',
        tags: ['角色', '形态'],
        comment: '默认立绘',
      }],
    };

    expect(worldbookEntitySchemaV1.safeParse(entity).success).toBe(true);
    expect(characterEntrySchemaV1.safeParse(entity).success).toBe(true);
    expect(characterEntrySchemaV1.safeParse({ ...entity, entryId }).success).toBe(false);
  });

  it('rejects duplicate image tags', () => {
    expect(characterEntrySchemaV1.safeParse({
      displayName: '道源',
      worldbook: createWorldbookEntry(),
      images: [{ assetId, theme: '默认', tags: ['角色', '角色'] }],
    }).success).toBe(false);
  });

  it('uses the upstream image name and metadata boundaries before publication', () => {
    const entity = {
      displayName: 'c'.repeat(IMAGE_NAME_MAX_LENGTH),
      worldbook: createWorldbookEntry(),
      images: [{
        assetId,
        theme: 't'.repeat(IMAGE_NAME_MAX_LENGTH),
        tags: ['g'.repeat(IMAGE_NAME_MAX_LENGTH)],
        comment: 'm'.repeat(IMAGE_COMMENT_MAX_LENGTH),
      }],
    };
    expect(characterEntrySchemaV1.safeParse(entity).success).toBe(true);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      displayName: 'c'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      displayName: 'e\u0301',
    }).success).toBe(false);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      displayName: '名称\r别名',
    }).success).toBe(false);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      images: [{
        ...entity.images[0],
        theme: 't'.repeat(IMAGE_NAME_MAX_LENGTH + 1),
      }],
    }).success).toBe(false);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      images: [{
        ...entity.images[0],
        tags: [' tag'],
      }],
    }).success).toBe(false);
    expect(characterEntrySchemaV1.safeParse({
      ...entity,
      images: [{
        ...entity.images[0],
        comment: 'm'.repeat(IMAGE_COMMENT_MAX_LENGTH + 1),
      }],
    }).success).toBe(false);
  });
});
