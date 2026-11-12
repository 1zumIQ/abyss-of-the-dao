// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { WikiDatasetEntrySummary } from '@daoyuan/content/wiki-dataset';
import type { WorkshopCitedEntry, WorkshopEntry } from '@/platform/catalog';
import { TEMPLATE_PACKAGE_ID, workshopEntryUuid, workshopLore } from '@/shared/testing/workshop-datasets';

import { workshopEntryView } from './projection';

const city = workshopLore({ index: 3, title: 'Sky City', category: 'Places' });
const source = { kind: 'builtin', version: 'v55', gitRevision: 'a'.repeat(40) } as const;

function summary(overrides: Partial<WikiDatasetEntrySummary>): WikiDatasetEntrySummary {
  return { id: 'wiki:42', kind: 'character', title: '李青', aliases: [], document: 'b'.repeat(64), source, ...overrides };
}

function view(citedEntries: readonly WorkshopCitedEntry[]) {
  const entry: WorkshopEntry<'lore'> = {
    workshopPackage: { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
    document: city,
    packageEntries: [],
    citedEntries,
  };
  return workshopEntryView(entry);
}

describe('workshopEntryView', () => {
  it('links each cited entry to its own page', () => {
    const workshopId = `workshop:${workshopEntryUuid(2)}`;
    expect(view([
      { presentation: { kind: 'builtin', version: 'v55' }, summary: summary({}) },
      { presentation: { kind: 'builtin', version: 'v55' }, summary: summary({ id: 'wiki:0', kind: 'lore', title: '灵石', category: '经济体系' }) },
      {
        presentation: { kind: 'workshop', packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
        summary: summary({ id: workshopId, kind: 'lore', title: 'Sky Sect', category: 'Factions' }),
      },
    ]).citations).toEqual([
      { title: '李青', version: 'v55', path: `/v55/characters/${encodeURIComponent('李青')}` },
      { title: '灵石', version: 'v55', path: expect.stringMatching(/^\/v55\/lore\/[^/]+\/0-/u) },
      { title: 'Sky Sect', path: `/lore/workshop/${workshopEntryUuid(2)}` },
    ]);
  });

  it('leaves out a builtin entry this deployment has no route for, and the field when nothing is cited', () => {
    expect(view([
      { presentation: { kind: 'builtin', version: 'v1' }, summary: summary({}) },
      { presentation: { kind: 'builtin', version: 'v55' }, summary: summary({ kind: 'lore', category: 'Not a game category' }) },
    ])).not.toHaveProperty('citations');
    expect(view([])).not.toHaveProperty('citations');
  });
});
