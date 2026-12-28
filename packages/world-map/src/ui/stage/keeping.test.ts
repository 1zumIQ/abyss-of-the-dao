import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { core } from 'zod/mini';
import { receiveReport, sending, type Reports } from './contract';
import { keepChanged, keptChanged, MAP_STORAGE_KEY } from './keeping';

/** What a browser keeps. */
let kept: Map<string, string>;
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };

describe('the land that a browser remembers', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('window', { localStorage: storage });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is untouched until a wonder has changed it, and changed ever after, for each by itself', () => {
    expect([...keptChanged()]).toEqual([]);
    keepChanged('army');
    expect([...keptChanged()]).toEqual(['army']);
    keepChanged('deer');
    keepChanged('deer');
    expect([...keptChanged()]).toEqual(['army', 'deer']);
  });

  it('only persists reports from encounters that replace land', () => {
    const page = sending<Reports>((call) => { if (call[0] === 'onChanged') keepChanged(call[1]); });
    expect(() => receiveReport(page, ['onChanged', 'kun'])).toThrow(core.$ZodError);
    expect(kept.has(MAP_STORAGE_KEY)).toBe(false);
    receiveReport(page, ['onChanged', 'army']);
    expect([...keptChanged()]).toEqual(['army']);
  });

  // These bytes lie in the browsers of readers.
  it('is still read as the first version wrote it down', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"changed":["deer"]}}');
    expect([...keptChanged()]).toEqual(['deer']);
  });

  it('keeps what else has been changed', () => {
    kept.set(MAP_STORAGE_KEY, '{"schemaVersion":1,"data":{"changed":["whale","market"]}}');
    expect([...keptChanged()]).toEqual([]);
    keepChanged('deer');
    expect(JSON.parse(kept.get(MAP_STORAGE_KEY) ?? '')).toEqual({ schemaVersion: 1, data: { changed: ['whale', 'market', 'deer'] } });
  });

  it.each(['no JSON', '{"schemaVersion":99,"data":{}}', '{"schemaVersion":1,"data":{"changed":"deer"}}'])('is untouched where %s is written down', (written) => {
    kept.set(MAP_STORAGE_KEY, written);
    expect([...keptChanged()]).toEqual([]);
  });

  it('is untouched on every visit where the browser keeps nothing', () => {
    vi.stubGlobal('window', { get localStorage() { throw new DOMException('denied', 'SecurityError'); } });
    keepChanged('deer');
    expect([...keptChanged()]).toEqual([]);
  });
});
