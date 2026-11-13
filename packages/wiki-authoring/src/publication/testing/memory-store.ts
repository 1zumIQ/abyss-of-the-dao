import 'server-only';

import { wikiCurrentPointerCodec, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';

import { WikiCatalogPointerConflictError, type WikiCatalogPointerPort } from '../pointer';
import type { WikiDatasetStore } from '../store';

export type MemoryWikiCatalogPointer = WikiCatalogPointerPort & Readonly<{
  advances: Array<Readonly<{ from: string | null; to: string }>>;
}>;

export type MemoryWikiDatasetStore = WikiDatasetStore & Readonly<{
  values: Map<string, Readonly<{ value: string; metadata: unknown }>>;
  /** Keys in the order they were written. */
  writes: string[];
  /** The catalog pointer over this store's `wiki:current` copy. */
  pointer: MemoryWikiCatalogPointer;
}>;

/** In-memory store with paginated listings, for tests. */
export function createMemoryWikiDatasetStore(pageSize = 3): MemoryWikiDatasetStore {
  const values = new Map<string, Readonly<{ value: string; metadata: unknown }>>();
  const writes: string[] = [];
  const store: MemoryWikiDatasetStore = {
    values,
    writes,
    get pointer() {
      return pointer;
    },
    get: (key) => Promise.resolve(values.get(key)?.value ?? null),
    put: (key, value, { metadata }) => {
      values.set(key, { value, metadata });
      writes.push(key);
      return Promise.resolve();
    },
    list: ({ prefix, cursor }) => {
      const names = [...values.keys()].filter((name) => name.startsWith(prefix)).sort();
      const start = cursor === undefined ? 0 : Number(cursor);
      const end = start + pageSize;
      return Promise.resolve({
        keys: names.slice(start, end).map((name) => ({
          name,
          metadata: values.get(name)?.metadata,
        })),
        ...(end < names.length ? { cursor: String(end) } : {}),
      });
    },
    delete: (key) => {
      values.delete(key);
      return Promise.resolve();
    },
  };
  const pointer = createMemoryWikiCatalogPointer(values);
  return store;
}

/**
 * The catalog pointer over a memory store's `wiki:current` copy, as the Wiki
 * adopts it: tests seed the pointer by writing the copy, and an advance moves
 * it without recording a write, so `writes` lists what publication writes.
 */
function createMemoryWikiCatalogPointer(
  values: MemoryWikiDatasetStore['values'],
): MemoryWikiCatalogPointer {
  const advances: Array<Readonly<{ from: string | null; to: string }>> = [];
  const read = () => {
    const json = values.get(wikiDatasetKeys.current)?.value;
    return json === undefined ? null : wikiCurrentPointerCodec.decodeJson(json).data.catalog;
  };
  return {
    advances,
    read: () => Promise.resolve(read()),
    advance: (from, to) => {
      const current = read();
      if (current !== from && current !== to) return Promise.reject(new WikiCatalogPointerConflictError(current));
      advances.push({ from, to });
      values.set(wikiDatasetKeys.current, {
        value: wikiCurrentPointerCodec.encodeJson({ catalog: to }),
        metadata: values.get(wikiDatasetKeys.current)?.metadata,
      });
      return Promise.resolve();
    },
  };
}
