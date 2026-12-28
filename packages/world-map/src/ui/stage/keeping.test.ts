import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepWoken, keptWoken, MAP_STORAGE_KEY } from './keeping';

/** What a browser keeps. */
let kept: Map<string, string>;
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };

describe('what a browser remembers', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('window', { localStorage: storage });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is every wonder that has been woken, once', () => {
    expect(keptWoken()).toEqual([]);
    keepWoken('army');
    expect(keptWoken()).toEqual(['army']);
    keepWoken('deer');
    keepWoken('deer');
    expect(keptWoken()).toEqual(['deer', 'army']);
  });

  // These bytes lie in the browsers of readers.
  it('is still read as the first version wrote it down', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"woken":["deer"]}}');
    expect(keptWoken()).toEqual(['deer']);
  });

  it('keeps what this map does not know', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"woken":["whale"]}}');
    expect(keptWoken()).toEqual([]);
    keepWoken('deer');
    expect(JSON.parse(kept.get(MAP_STORAGE_KEY) ?? '')).toEqual({ schemaVersion: 1, data: { woken: ['whale', 'deer'] } });
  });

  it.each(['no JSON', '{"schemaVersion":99,"data":{}}', '{"schemaVersion":1,"data":{"woken":"deer"}}'])('is nothing where %s is written down', (written) => {
    kept.set(MAP_STORAGE_KEY, written);
    expect(keptWoken()).toEqual([]);
  });

  it('is nothing on every visit where the browser keeps nothing', () => {
    vi.stubGlobal('window', { get localStorage() { throw new DOMException('denied', 'SecurityError'); } });
    keepWoken('deer');
    expect(keptWoken()).toEqual([]);
  });
});
