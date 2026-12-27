import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepChanged, keptLand, MAP_STORAGE_KEY } from './keeping';

/** What a browser keeps. */
let kept: Map<string, string>;
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };

describe('the land that a browser remembers', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('window', { localStorage: storage });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is untouched until the beast has changed it, and changed ever after', () => {
    expect(keptLand()).toBe('untouched');
    keepChanged();
    expect(keptLand()).toBe('changed');
  });

  // These bytes lie in the browsers of readers.
  it('is still read as the first version wrote it down', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"changed":["deer"]}}');
    expect(keptLand()).toBe('changed');
  });

  it('keeps what else has been changed', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"changed":["whale"]}}');
    expect(keptLand()).toBe('untouched');
    keepChanged();
    expect(JSON.parse(kept.get(MAP_STORAGE_KEY) ?? '')).toEqual({ schemaVersion: 1, data: { changed: ['whale', 'deer'] } });
  });

  it.each(['no JSON', '{"schemaVersion":99,"data":{}}', '{"schemaVersion":1,"data":{"changed":"deer"}}'])('is untouched where %s is written down', (written) => {
    kept.set(MAP_STORAGE_KEY, written);
    expect(keptLand()).toBe('untouched');
  });

  it('is untouched on every visit where the browser keeps nothing', () => {
    vi.stubGlobal('window', { get localStorage() { throw new DOMException('denied', 'SecurityError'); } });
    keepChanged();
    expect(keptLand()).toBe('untouched');
  });
});
