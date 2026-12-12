import { describe, expect, it } from 'vitest';

import { automaticWikiSelectionRefusal, type WikiAutomaticSelectionHead } from './release-source';

/** Releases in SemVer order, each with the content its entry had there. */
const VERSIONS = ['0.9.0', '1.0.0-beta.1', '1.0.0', '1.0.1', '1.10.0'] as const;

type Head = Readonly<{ version: string; content: number; available: boolean }>;

describe('automaticWikiSelectionRefusal', () => {
  // With three or more releases the rule alone is order-dependent (contents A, B, A
  // completing oldest, newest, middle end on B; so does a head of a third, older
  // release); selection's `changed_source` recheck against the current
  // generation source settles that case, so only two releases are claimed here.
  it('for every two releases, contents and head that is absent, yanked, newer or theirs, converges on the newer release\'s content in either completion order', () => {
    const heads = [null, ...VERSIONS.flatMap((version) => [0, 1].flatMap((content) => [true, false]
      .map((available): Head => ({ version, content, available }))))];
    for (const [older, olderVersion] of VERSIONS.entries()) {
      for (const newerVersion of VERSIONS.slice(older + 1)) {
        for (const newerContent of [0, 1]) {
          for (const initial of heads) {
            // A head written from one of the two releases holds that release's content.
            if (initial?.version === olderVersion && initial.content !== 0) continue;
            if (initial?.version === newerVersion && initial.content !== newerContent) continue;
            // An available head of an older third release makes three releases (see above).
            const third = initial !== null && initial.available && initial.version !== olderVersion && initial.version !== newerVersion;
            if (third && VERSIONS.indexOf(initial.version as (typeof VERSIONS)[number]) < VERSIONS.indexOf(newerVersion)) continue;
            const finals = [[olderVersion, newerVersion], [newerVersion, olderVersion]].map((order) => {
              let head = initial;
              for (const version of order) {
                const content = version === newerVersion ? newerContent : 0;
                const facts: WikiAutomaticSelectionHead | null = head === null ? null : {
                  visibility: 'listed',
                  contentAuthor: 'agent',
                  sourceVersion: head.version,
                  sourceAvailable: head.available,
                  sourceContentEqual: head.content === content,
                };
                if (automaticWikiSelectionRefusal(facts, version) === null) head = { version, content, available: true };
              }
              return head?.content;
            });
            const initialWins = initial !== null && initial.available && VERSIONS.indexOf(initial.version as (typeof VERSIONS)[number]) > VERSIONS.indexOf(newerVersion);
            expect(finals).toEqual(Array(2).fill(initialWins ? initial.content : newerContent));
          }
        }
      }
    }
  });

  it('for every head an editor wrote or hid, refuses every result', () => {
    for (const contentAuthor of ['human', 'agent'] as const) {
      for (const visibility of ['listed', 'hidden'] as const) {
        if (contentAuthor === 'agent' && visibility === 'listed') continue;
        for (const sourceAvailable of [true, false]) {
          for (const sourceContentEqual of [true, false]) {
            for (const sourceVersion of VERSIONS) {
              for (const resultVersion of VERSIONS) {
                expect(automaticWikiSelectionRefusal(
                  { visibility, contentAuthor, sourceAvailable, sourceContentEqual, sourceVersion },
                  resultVersion,
                )).toBe(contentAuthor === 'human' ? 'human' : 'hidden');
              }
            }
          }
        }
      }
    }
  });
});
