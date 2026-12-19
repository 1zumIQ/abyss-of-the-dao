import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type EntryContentResourceV1,
  type EntryContentSourceIdentity,
} from '@daoyuan/domain/entry-content/resource';
import { runPromise } from '@daoyuan/effect-kit/run';
import { readEntryContentResourcesInBatches } from './resource-entries';

// The batching contract only passes resources through, so a tagged stand-in
// lets each visit be matched to the read that produced it.
function resourceFor(source: EntryContentSourceIdentity): EntryContentResourceV1 {
  return { blobId: source.blobId } as unknown as EntryContentResourceV1;
}

describe('batched entry-content resource reads', () => {
  it('visits every item once, in input order, with its own resource, however reads interleave', async () => {
    await fc.assert(
      fc.asyncProperty(fc.scheduler(), fc.integer({ min: 0, max: 30 }), async (scheduler, count) => {
        const items = Array.from({ length: count }, (_, index) => ({ index }));
        let inFlight = 0;
        let maxInFlight = 0;
        let started = 0;
        const visits: number[] = [];
        const resolver = {
          read: (source: EntryContentSourceIdentity) => {
            started += 1;
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            return scheduler.schedule(Promise.resolve(resourceFor(source))).then((resource) => {
              inFlight -= 1;
              return resource;
            });
          },
        };

        const done = runPromise(readEntryContentResourcesInBatches(
          items,
          ({ index }) => ({ privateObjectId: `object-${index}`, blobId: `blob-${index}` }),
          resolver,
          (item, resource) => {
            expect(resource).toEqual({ blobId: `blob-${item.index}` });
            // A batch is visited only once all of its reads settled, before the next batch starts.
            expect(inFlight).toBe(0);
            expect(started).toBe(Math.min(count, Math.ceil((item.index + 1) / 8) * 8));
            visits.push(item.index);
          },
        ));
        await scheduler.waitFor(done);

        expect(visits).toEqual(items.map(({ index }) => index));
        expect(started).toBe(count);
        expect(maxInFlight).toBeLessThanOrEqual(8);
      }),
      { numRuns: 100, seed: 20261237 },
    );
  });
});
