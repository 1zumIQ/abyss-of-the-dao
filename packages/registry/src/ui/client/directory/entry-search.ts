'use client';

import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import type { WorkshopConsumerRegistryClient } from '@daoyuan/registry/client';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { entrySearchTextsMatch, type ReleaseBrowseIdentity, type ReleaseBrowseView } from '@daoyuan/registry/domain/release-browse';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { readReleaseBrowse } from '../release-browse';

// One tab keeps only the searchable strings. Charge UTF-16 and the individual string slots.
const SEARCH_CACHE_BYTES = 8 * 1024 * 1024;
type TextPage = Extract<ReleaseBrowseView, { kind: 'search' }>['projection'];
type SearchRead = {
  fiber: Fiber.Fiber<TextPage, WorkshopDataError>;
  readers: number;
};

class ReleaseEntrySearch {
  readonly #cache = new Map<string, { page: TextPage; bytes: number }>();
  readonly #pending = new Map<string, SearchRead>();
  #bytes = 0;

  read(release: ReleaseBrowseIdentity, offset: number) {
    const key = `${release.documentSha256}:${offset}`;
    const known = this.#cache.get(key);
    if (known) {
      this.#cache.delete(key);
      this.#cache.set(key, known);
      return Effect.succeed(known.page);
    }
    const acquire = Effect.gen({ self: this }, function* () {
      const current = this.#pending.get(key);
      if (current) {
        current.readers++;
        return current;
      }
      const fiber = yield* Effect.forkDetach(readReleaseBrowse(release, { kind: 'search', offset }).pipe(
        Effect.map(({ projection }) => projection),
        Effect.tap((page) => Effect.sync(() => this.#remember(key, page))),
      ), { uninterruptible: false });
      const read: SearchRead = { fiber, readers: 1 };
      this.#pending.set(key, read);
      fiber.addObserver(() => {
        if (this.#pending.get(key) === read) this.#pending.delete(key);
      });
      return read;
    });
    return Effect.acquireUseRelease(
      acquire,
      (read) => Fiber.join(read.fiber),
      (read) => {
        if (--read.readers || this.#pending.get(key) !== read) return Effect.void;
        // Let a query replacement in this turn reuse an overlapping request.
        return timerSleep(0).pipe(Effect.andThen(() => read.readers ? Effect.void : Fiber.interrupt(read.fiber)));
      },
    );
  }

  #remember(key: string, page: TextPage) {
    const bytes = page.texts.reduce((total, text) => total + text.length * Uint16Array.BYTES_PER_ELEMENT + 32, 128);
    // Every scan starts at zero. A long tail must not evict the pages that
    // the very next query needs first, causing a full second download.
    if (bytes > SEARCH_CACHE_BYTES || (page.offset > 0 && this.#bytes + bytes > SEARCH_CACHE_BYTES)) return;
    for (const [id, cached] of this.#cache) {
      if (this.#bytes + bytes <= SEARCH_CACHE_BYTES) break;
      this.#cache.delete(id);
      this.#bytes -= cached.bytes;
    }
    this.#cache.set(key, { page, bytes });
    this.#bytes += bytes;
  }
}

/** Reuse only the exact texts of this pinned client. No raw document, query or result survives here. */
const searches = new WeakMap<WorkshopConsumerRegistryClient, ReleaseEntrySearch>();

export const matchReleaseEntries = Effect.fn('registry.match-release-entries')(function* (
  registry: WorkshopConsumerRegistryClient,
  packageId: string,
  version: string,
  query: string,
): Effect.fn.Return<boolean, WorkshopDataError> {
  const identity = registry.releaseIdentity(packageId, version);
  if (identity?.availability !== 'available') {
    return yield* Effect.fail(new WorkshopDataError('response-incompatible', 'Release is unavailable in the pinned Registry'));
  }
  let search = searches.get(registry);
  if (!search) {
    search = new ReleaseEntrySearch();
    searches.set(registry, search);
  }
  let offset: number | null = 0;
  while (offset !== null) {
    const page: TextPage = yield* search.read(identity, offset);
    if (entrySearchTextsMatch(page.texts, query)) return true;
    offset = page.nextOffset;
  }
  return false;
});
