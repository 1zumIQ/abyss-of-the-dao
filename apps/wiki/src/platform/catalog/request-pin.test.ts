import { describe, expect, it } from 'vitest';

import { wikiCatalogCodec, wikiCurrentPointerCodec, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { createWikiDatasetReader } from '@daoyuan/data/dataset-reader';

import { createCatalogRequestPin, runWithCatalogRequestPin } from './request-pin';

function catalogStore() {
  const values = new Map<string, string>();
  const state = { pointer: null as string | null, pointerReads: 0 };
  const publish = (fingerprint: string) => {
    const json = wikiCatalogCodec.encodeJson({ fingerprint, datasets: [] });
    const revision = fingerprint;
    values.set(wikiDatasetKeys.catalog(revision), json);
    state.pointer = wikiCurrentPointerCodec.encodeJson({ catalog: revision });
  };
  return {
    state,
    publish,
    store: {
      async getPointer() {
        state.pointerReads += 1;
        return state.pointer;
      },
      async getReferenced(key: string) {
        return values.get(key) ?? null;
      },
      async getRequested(key: string) {
        return values.get(key) ?? null;
      },
    },
  };
}

const first = '1'.repeat(64);
const second = '2'.repeat(64);

describe('catalog request pin', () => {
  it('resolves the published catalog once per request and sees a new pointer in the next request', async () => {
    const memory = catalogStore();
    memory.publish(first);
    const reader = createWikiDatasetReader({ store: memory.store, pin: createCatalogRequestPin() });

    const firstRequest = await runWithCatalogRequestPin(async () => {
      const before = await reader.catalog();
      memory.publish(second);
      await Promise.resolve();
      const [after] = await Promise.all([reader.catalog(), reader.dataset('builtin:v55')]);
      return [before.revision, after.revision];
    });
    expect(firstRequest).toEqual([first, first]);
    expect(memory.state.pointerReads).toBe(1);

    await expect(runWithCatalogRequestPin(() => reader.catalog())).resolves.toMatchObject({ revision: second });
    expect(memory.state.pointerReads).toBe(2);
  });

  it('keeps concurrent requests apart', async () => {
    const memory = catalogStore();
    memory.publish(first);
    const reader = createWikiDatasetReader({ store: memory.store, pin: createCatalogRequestPin() });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });

    const older = runWithCatalogRequestPin(async () => {
      await reader.catalog();
      await released;
      return (await reader.catalog()).revision;
    });
    await Promise.resolve();
    memory.publish(second);
    const newer = await runWithCatalogRequestPin(async () => (await reader.catalog()).revision);
    release();

    expect([await older, newer]).toEqual([first, second]);
  });

  it('resolves every time outside a request and retries a failed resolution', async () => {
    const memory = catalogStore();
    const reader = createWikiDatasetReader({ store: memory.store, pin: createCatalogRequestPin() });

    await runWithCatalogRequestPin(async () => {
      await expect(reader.catalog()).rejects.toMatchObject({ name: 'WikiDatasetUnavailableError' });
      memory.publish(first);
      await expect(reader.catalog()).resolves.toMatchObject({ revision: first });
    });
    await reader.catalog();
    await reader.catalog();
    expect(memory.state.pointerReads).toBe(4);
  });
});
