import 'server-only';

import type { WikiDatasetStore } from '../store';

export type MemoryWikiDatasetStore = WikiDatasetStore & Readonly<{
  values: Map<string, Readonly<{ value: string; metadata: unknown }>>;
  /** Keys in the order they were written. */
  writes: string[];
}>;

/** In-memory store with paginated listings, for tests. */
export function createMemoryWikiDatasetStore(pageSize = 3): MemoryWikiDatasetStore {
  const values = new Map<string, Readonly<{ value: string; metadata: unknown }>>();
  const writes: string[] = [];
  return {
    values,
    writes,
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
}
