// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { createWikiDatasetReader } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import {
  buildFixtureWorkshopSearch,
  MOD_PACKAGE_ID,
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

import { planWikiPageRefresh } from './page-refresh';

type Spec = Readonly<{ kind: 'character' | 'lore'; title: string; body: string }>;

const spec: fc.Arbitrary<Spec> = fc.record({
  kind: fc.constantFrom('character', 'lore'),
  title: fc.constantFrom('Lin', 'Yun', 'Sky Sect', 'Moon Gate', 'Lin'),
  body: fc.constantFrom('a', 'b', 'Founded long ago.'),
});

function documents(specs: readonly Spec[], firstIndex: number): WikiEntryDocument[] {
  return specs.map(({ kind, title, body }, offset) => (kind === 'character'
    ? workshopCharacter({ index: firstIndex + offset, title, body })
    : workshopLore({ index: firstIndex + offset, title, body, category: 'Places' })));
}

/** Every page path an entry of this index can be refreshed under. */
const entryPathFragment = (index: number) => `/workshop/${workshopEntryUuid(index)}`;

const scenario = fc.record({
  template: fc.array(spec, { minLength: 1, maxLength: 4 }),
  mod: fc.array(spec, { minLength: 1, maxLength: 4 }),
  // Which template characters get a new body; a body is no search or index field.
  rewrites: fc.array(fc.constantFrom('a', 'b', 'c', null), { minLength: 4, maxLength: 4 }),
});

describe('Wiki page refresh planning', () => {
  it('refreshes no page of a package whose documents did not change when another package edits character bodies', async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async ({ template, mod, rewrites }) => {
        const modDocuments = documents(mod, 100);
        const templateBefore = documents(template, 1);
        const templateAfter = templateBefore.map((document, index) => (
          document.kind === 'character' && rewrites[index] ? { ...document, body: rewrites[index] } : document));
        const datasets = (templateDocuments: WikiEntryDocument[]): WorkshopDatasetFixture[] => [
          { packageId: TEMPLATE_PACKAGE_ID, title: 'Template', documents: templateDocuments },
          { packageId: MOD_PACKAGE_ID, title: 'Sky City', documents: modDocuments },
        ];
        const store = createMemoryWikiDatasetStore();
        const [searchBefore, searchAfter] = await Promise.all([
          buildFixtureWorkshopSearch(datasets(templateBefore)),
          buildFixtureWorkshopSearch(datasets(templateAfter)),
        ]);
        const previous = publishWorkshopDatasets(store, datasets(templateBefore), { search: searchBefore });
        const current = publishWorkshopDatasets(store, datasets(templateAfter), { search: searchAfter });

        const plan = await planWikiPageRefresh(
          createWikiDatasetReader({ store }),
          { kind: 'transitions', transitions: [{ previous, current }] },
        );

        expect(plan.kind).toBe('scoped');
        if (plan.kind !== 'scoped') return;
        const planned = [...plan.pages, ...plan.routes];
        for (let offset = 0; offset < mod.length; offset += 1) {
          expect(planned.filter((path) => path.includes(entryPathFragment(100 + offset)))).toEqual([]);
        }
        if (previous === current) expect(planned).toEqual([]);
      }),
      { numRuns: 25, seed: 20261229 },
    );
  });
});
