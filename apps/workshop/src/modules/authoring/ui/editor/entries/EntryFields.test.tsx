import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
} from '@/modules/authoring/domain';

import { WorldbookFields } from './EntryFields';
import {
  WORLDBOOK_ADVANCED_FIELD_METADATA,
  worldbookAdvancedControlId,
  worldbookAdvancedDescriptionId,
} from './advanced-field-metadata';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
const idPrefix = 'entry-fields-test';

function worldbookContent() {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Snow lore' },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
      variantId: () => 'variant_01890d57-02d8-7cc1-98a1-123456789ab2',
    },
  );
  const entry = created.draft.entries[created.entryId];
  if (entry?.type !== 'worldbook') throw new TypeError('Expected a Worldbook fixture');

  return {
    ...entry.content,
    content: 'Line one\nLine two',
    extensions: {
      ...entry.content.extensions,
      delay_until_recursion: 3,
    },
  };
}

describe('WorldbookFields advanced group summaries', () => {
  it('shows the modified count on groups whose fields differ from defaults', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    // delay_until_recursion: 3 使「不延迟」与「递归次数 2」两项偏离默认。
    expect(markup).toContain('已修改 2 项');
  });

  it('hides the modified count when every advanced field stays at its default', () => {
    const content = worldbookContent();
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={{ ...content, extensions: { ...content.extensions, delay_until_recursion: false } }}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    expect(markup).not.toContain('已修改');
  });
});

describe('WorldbookFields advanced metadata', () => {
  it('keeps every advanced control linked to meaning, default, and valid range copy', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    for (const [field, metadata] of Object.entries(WORLDBOOK_ADVANCED_FIELD_METADATA)) {
      const controlId = worldbookAdvancedControlId(
        idPrefix,
        field as keyof typeof WORLDBOOK_ADVANCED_FIELD_METADATA,
      );
      const descriptionId = worldbookAdvancedDescriptionId(
        idPrefix,
        field as keyof typeof WORLDBOOK_ADVANCED_FIELD_METADATA,
      );

      expect(controlId).toBe(`${idPrefix}-${metadata.controlSuffix}`);
      expect(markup).toContain(`id="${controlId}"`);
      expect(markup).toContain(`aria-describedby="${descriptionId}"`);
      expect(markup).toContain(`id="${descriptionId}"`);
      expect(markup).toContain(metadata.meaning);
      expect(markup).toContain(metadata.defaultValue);
      expect(markup).toContain(metadata.validRange);
    }

    expect(new Set(
      Object.values(WORLDBOOK_ADVANCED_FIELD_METADATA).map(({ controlSuffix }) => controlSuffix),
    ).size).toBe(Object.keys(WORLDBOOK_ADVANCED_FIELD_METADATA).length);
  });

  it('uses the shared inert long-text editor for reusable Worldbook content', () => {
    const markup = renderToStaticMarkup(
      <WorldbookFields
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );

    expect(markup).toContain('data-language="text"');
    expect(markup).toContain('c-entries-fields__long-text');
    expect(markup).not.toContain('c-entries-fields__content');
  });
});
