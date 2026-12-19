import { describe, expect, it } from 'vitest';

import {
  createBlankAuthoringDraft,
} from './blank-draft';
import {
  createDraftEntry,
} from './entry-mutations';

import { rewriteDraftResourceReferences } from '@daoyuan/domain/resource-references/draft';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';

function entriesWithReference(reference: string) {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Snow lore' },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[entryId];
  if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new TypeError('Expected a Worldbook addition fixture');
  return {
    [entryId]: {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, content: reference },
      },
    },
  };
}

const invalidStyleOrders: Array<{
  styles: Record<string, string>;
  styleOrder: string[];
}> = [
  { styles: { 'assets/theme.css': '' }, styleOrder: [] },
  { styles: {}, styleOrder: ['assets/theme.css'] },
  { styles: { 'assets/theme.css': '' }, styleOrder: ['assets/theme.css', 'assets/theme.css'] },
];

describe('Draft resource references', () => {
  it('rewrites package-root Markdown entry content, README and every CSS file', () => {
    const result = rewriteDraftResourceReferences({
      entries: entriesWithReference('![entry](./assets/snow.webp)'),
      readme: '![snow](./assets/snow.webp)',
      styles: {
        'assets/theme.css': '.hero { background: url(./snow.webp); }',
        'assets/themes/night.css': '.hero { background: url(../snow.webp); }',
      },
      styleOrder: ['assets/theme.css', 'assets/themes/night.css'],
    }, {
      fromPath: 'assets/snow.webp',
      toPath: 'assets/portraits/snow.webp',
    });

    expect(result.changed).toBe(true);
    expect(result.entryContents[entryId]).toContain('./assets/portraits/snow.webp');
    expect(result.readme).toContain('./assets/portraits/snow.webp');
    expect(result.styles['assets/theme.css']).toContain('./portraits/snow.webp');
    expect(result.styles['assets/themes/night.css']).toContain('../portraits/snow.webp');
  });

  it('preserves null README and returns unchanged sources when nothing matches', () => {
    const styles = { 'assets/theme.css': '.hero { color: red; }' };
    expect(rewriteDraftResourceReferences({
      entries: {},
      readme: null,
      styles,
      styleOrder: ['assets/theme.css'],
    }, {
      fromPath: 'assets/snow.webp',
      toPath: null,
    })).toEqual({
      entryContents: {},
      readme: null,
      styles,
      changed: false,
    });
  });

  it.each(invalidStyleOrders)(
    'rejects a style order that is not an exact permutation',
    ({ styles, styleOrder }) => {
      let error: unknown;
      try {
        rewriteDraftResourceReferences({
          entries: {},
          readme: null,
          styles,
          styleOrder,
        }, {
          fromPath: 'assets/snow.webp',
          toPath: null,
        });
      } catch (caught) {
        error = caught;
      }
      expect(error).toMatchObject({ code: 'STYLE_ORDER_INVALID' });
    },
  );
});
