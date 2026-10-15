import { describe, expect, it } from 'vitest';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { authoringDraftDataSchemaV2 } from '@/modules/content/domain/draft';
import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@/modules/content/domain';

import {
  createQuickCharacterCommandSchemaV1,
  quickCharacterNameSchema,
  quickCharacterTitle,
} from './quick-character-contracts';
import { createQuickCharacterDraft } from './quick-character';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const identities = {
  entryId: () => entryId,
  regexId: () => '8fe60ef7-435d-4d58-81c6-2333a193ec1c',
};

describe('quick character draft', () => {
  it('creates one ordinary character with its name key and pinned compatible dependency', () => {
    const draft = createQuickCharacterDraft('白雪', '3.2.0', identities);
    expect(authoringDraftDataSchemaV2.safeParse(draft).success).toBe(true);
    expect(draft.displayName).toBe(quickCharacterTitle('白雪'));
    expect(draft.version).toBe('1.0.0');
    expect(Object.keys(draft.entries)).toEqual([entryId]);
    expect(draft.ordering.worldbookOrder).toEqual([entryId]);
    expect(draft.dependencies).toEqual({
      [WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop]: '^3.2.0',
    });
    expect(draft.entries[entryId]).toMatchObject({
      type: 'character',
      content: {
        displayName: '白雪',
        worldbook: {
          keys: ['白雪'],
          secondary_keys: [],
          constant: false,
          position: 'after_char',
          extensions: {
            position: 1,
            vectorized: false,
            exclude_recursion: true,
            prevent_recursion: true,
          },
        },
      },
    });
  });

  it('rejects invalid names and never accepts a literal latest dependency', () => {
    for (const name of ['', ' 白雪', '白雪 ', '雪'.repeat(WORKSHOP_IMAGE_NAME_MAX_LENGTH + 1), '角色：白雪', '角色:白雪', '白_雪']) {
      expect(quickCharacterNameSchema.safeParse(name).success).toBe(false);
    }
    expect(() => createQuickCharacterDraft('白雪', 'latest', identities)).toThrow();
  });

  it.each([1, WORKSHOP_IMAGE_NAME_MAX_LENGTH])(
    'preserves an accepted name of %i characters in the generated draft',
    (length) => {
      const name = '雪'.repeat(length);
      const draft = createQuickCharacterDraft(name, '3.2.0', identities);

      expect(draft.displayName).toContain(name);
      expect(draft.entries[entryId]).toMatchObject({
        type: 'character',
        content: { displayName: name, worldbook: { keys: [name] } },
      });
    },
  );

  it('decodes the new creation command without accepting caller-supplied package controls', () => {
    const command = createQuickCharacterCommandSchemaV1.parse({
      schemaVersion: 1,
      data: {
        clientRequestId: entryId.slice('entry_'.length),
        characterName: '白雪',
        slug: 'other',
        authoringMode: 'full',
        dependencies: {},
      },
    });
    expect(command.data).toEqual({
      clientRequestId: entryId.slice('entry_'.length), characterName: '白雪',
    });
  });
});
