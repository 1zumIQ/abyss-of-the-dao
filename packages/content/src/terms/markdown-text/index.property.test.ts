import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { loreRecordSchema } from '@daoyuan/content/lore/domain/contracts';
import {
  buildVersionTermLinks,
  createResolvedTermMatcher,
  type CatalogTermLinks,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { versionTermLinkSourcesInBody } from './index';

const VERSION = REGISTERED_VERSION_KEYS[0];

// Terms that nest and overlap, so a longer term can hide a shorter one.
const termArb = fc.constantFrom('林若悠', '若悠', '林', '玉灵宫', '灵宫', '炼气', '炼气期', ' 林 ');
const characterArb = fc.record({
  name: fc.constantFrom('林若悠', '若悠', '玉灵宫', '韩立'),
  aliases: fc.array(termArb, { maxLength: 2 }),
});
const loreArb = fc.record({
  id: fc.integer({ min: 0, max: 3 }),
  category: fc.constantFrom(...loreRecordSchema.shape.category.options.slice(0, 2)),
  title: fc.constantFrom('炼气期', '玉灵宫', '东极青木域'),
  keys: fc.array(termArb, { maxLength: 2 }),
});
const paragraphArb = fc.array(fc.oneof(termArb.map((term) => term.trim()), fc.constantFrom('在', '，', '修行')), { minLength: 1, maxLength: 8 })
  .map((parts) => parts.join(''));

/** One candidate per entry page, as a body's term section resolves links. */
function candidates(links: CatalogTermLinks): TermResolutionCandidate[] {
  return [
    ...links.characters.map((link) => ({ kind: 'character' as const, link })),
    ...links.lore.map((link) => ({ kind: 'lore' as const, link })),
  ].map(({ kind, link }) => ({
    id: `${kind}:${link.href}`,
    kind,
    title: link.target?.kind === 'character' ? link.target.name : link.target?.entry.title ?? '',
    terms: link.terms,
    href: link.href,
  }));
}

describe('term link sources narrowed to a body', () => {
  it('links every paragraph exactly as the whole version would', () => {
    fc.assert(
      fc.property(
        fc.array(characterArb, { maxLength: 5 }),
        fc.array(loreArb, { maxLength: 5 }),
        fc.array(paragraphArb, { minLength: 1, maxLength: 3 }),
        (characters, lore, paragraphs) => {
          const narrowed = versionTermLinkSourcesInBody(VERSION, paragraphs.join('\n\n'), { characters, lore });
          expect(characters.filter((source) => narrowed.characters.includes(source))).toEqual(narrowed.characters);
          expect(lore.filter((source) => narrowed.lore.includes(source))).toEqual(narrowed.lore);

          const whole = createResolvedTermMatcher(candidates(buildVersionTermLinks(VERSION, { characters, lore })));
          const body = createResolvedTermMatcher(candidates(buildVersionTermLinks(VERSION, narrowed)));
          const links = (matcher: typeof whole, text: string) => matcher.findMatches(text)
            // The card shows each candidate's title.
            .map(({ start, end, primary, candidates: all }) => [start, end, primary.id, all.map(({ id, title }) => [id, title])]);
          for (const paragraph of paragraphs) {
            expect(links(body, paragraph)).toEqual(links(whole, paragraph));
          }
        },
      ),
      { numRuns: 200, seed: 20261229 },
    );
  });
});
