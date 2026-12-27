import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAMES } from '../art/deer';
import type { Screen } from './device';
import { createFilm, playable } from './film';
import { reelOf } from './reel';

const words = (...values: readonly number[]) => values.flatMap((value) => [value >>> 24, value >>> 16, value >>> 8, value].map((byte) => byte & 255));
const letters = (name: string) => [...name].map((letter) => letter.charCodeAt(0));
/** A box of an MP4 file, and one of those that begin with a version. */
const box = (name: string, ...content: readonly (readonly number[])[]) => { const all = content.flat(); return [...words(all.length + 8), ...letters(name), ...all]; };
const full = (name: string, ...content: readonly (readonly number[])[]) => box(name, words(0), ...content);

const SAYS = [1, 2, 3, 4];
/** Pictures of so many bytes each, in the order in which they are decoded. Every second one shows before the one that is decoded ahead of it, as in films that look both ways. */
const LENGTHS = [40, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 39];
/** An MP4 file with those pictures in two chunks. */
function filmed({ entry = 'av01', says = 'av1C', without = '' } = {}): ArrayBuffer {
  const [ticks, first, half] = [15360, 512, 8];
  const later = LENGTHS.map((_, index) => (index === 0 ? 1 : index % 2 === 1 ? 2 : 0));
  const file = (chunks: readonly number[]) => {
    const tables = {
      stsd: full('stsd', words(1), box(entry, Array.from({ length: 78 }, () => 0), box(says, SAYS))), stts: full('stts', words(1, LENGTHS.length, first)), ctts: full('ctts', words(LENGTHS.length, ...later.flatMap((frames) => [1, frames * first]))),
      stss: full('stss', words(1, 1)), stsc: full('stsc', words(2, 1, half, 1, 2, LENGTHS.length - half, 1)), stsz: full('stsz', words(0, LENGTHS.length, ...LENGTHS)), stco: full('stco', words(chunks.length, ...chunks)),
    };
    const table = box('stbl', ...Object.entries(tables).filter(([name]) => name !== without).map(([, bytes]) => bytes));
    return [...box('ftyp', letters('isom')), ...box('moov', full('mvhd', words(0)), box('trak', box('mdia', full('mdhd', words(0, 0, ticks, 0, 0)), box('minf', table)))), ...box('mdat', LENGTHS.flatMap((length, index) => Array.from({ length }, () => index)))];
  };
  const begins = file([0, 0]).length - LENGTHS.reduce((sum, length) => sum + length, 0);
  return new Uint8Array(file([begins, begins + LENGTHS.slice(0, half).reduce((sum, length) => sum + length, 0)])).buffer;
}

describe('reelOf', () => {
  it.each([['av01', 'av1C'], ['hvc1', 'hvcC']])('finds every picture of a film of the kind %s, and what its decoder has to know', (entry, says) => {
    const file = filmed({ entry, says });
    const { description, shots } = reelOf(file);
    expect([...description]).toEqual(SAYS);
    expect(shots.map(({ length }) => length)).toEqual(LENGTHS);
    for (const [index, { from, length }] of shots.entries()) expect(new Set(new Uint8Array(file, from, length))).toEqual(new Set([index]));
    expect(shots.map(({ key }) => key)).toEqual(LENGTHS.map((_, index) => index === 0));
  });

  it('knows when each of them shows, whatever the order in which they are decoded', () => {
    const times = reelOf(filmed()).shots.map(({ at }) => Math.round((at * FRAMES) / 1_000_000));
    expect(times.slice(0, 5)).toEqual([0, 2, 1, 4, 3]);
    expect(new Set(times).size).toBe(LENGTHS.length);
  });

  it('says what is missing in a file that is no film', () => {
    expect(() => reelOf(filmed({ without: 'stsz' }))).toThrow(/stsz/);
  });
});

/** A decoder that works as far as it is `let`, and hands out pictures in the order in which they show. */
class Decoder {
  static waiting: { timestamp: number; answer(): void }[] = [];
  static done = new Map<number, () => void>();
  static open = new Set<number>();
  static supported: readonly string[] = ['av01.0'];
  static isConfigSupported({ codec }: VideoDecoderConfig) { return Promise.resolve({ supported: Decoder.supported.includes(codec), config: { codec } }); }
  /** Lets it decode so many pictures. */
  static let(count: number) {
    for (const { timestamp, answer } of Decoder.waiting.splice(0, count)) Decoder.done.set(Math.round((timestamp * FRAMES) / 1_000_000), answer);
    for (let next = Decoder.out; Decoder.done.has(next); next += 1) {
      Decoder.done.get(next)?.();
      Decoder.out = next + 1;
    }
  }
  /** How many it has handed out. */
  static out = 0;
  state = 'unconfigured';
  readonly #output: (frame: VideoFrame) => void;
  constructor({ output }: VideoDecoderInit) { this.#output = output; }
  configure() { this.state = 'configured'; }
  decode({ timestamp }: EncodedVideoChunk) {
    Decoder.waiting.push({ timestamp, answer: () => {
      Decoder.open.add(timestamp);
      this.#output({ timestamp, close: () => { Decoder.open.delete(timestamp); } } as VideoFrame);
    } });
  }
  flush() { return Promise.resolve(); }
  close() { this.state = 'closed'; }
}

describe('a film', () => {
  const file = { url: '/film.mp4', codec: 'av01.0', width: 64, height: 32 };
  const life = { current: createLifetime(liveRunner) };
  let shown: number[] = [];
  const screen: Screen = { show: ({ timestamp }) => { shown.push(Math.round((timestamp * FRAMES) / 1_000_000)); }, release() {} };
  /** One that is loaded, but of which nothing has been decoded. */
  async function begin() {
    const film = createFilm(life.current, file);
    await vi.waitFor(() => { expect(Decoder.waiting.length).toBeGreaterThan(0); });
    return film;
  }

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    [shown, Decoder.waiting, Decoder.done, Decoder.out, Decoder.open, Decoder.supported] = [[], [], new Map(), 0, new Set(), ['av01.0']];
    vi.stubGlobal('VideoDecoder', Decoder);
    vi.stubGlobal('EncodedVideoChunk', class { constructor(init: EncodedVideoChunkInit) { Object.assign(this, init); } });
    vi.stubGlobal('fetch', () => Promise.resolve({ arrayBuffer: () => Promise.resolve(filmed()) }));
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  it('is ready once its first pictures are there, and decodes only a few ahead', async () => {
    const film = await begin();
    expect(film.ready).toBe(false);
    expect(Decoder.waiting.length).toBeLessThan(LENGTHS.length);
    Decoder.let(5);
    expect(film.ready).toBe(true);
  });

  it('shows the picture of a time, and keeps none that is over', async () => {
    const film = await begin();
    Decoder.let(9);
    expect(film.show(0, screen)).toBe(true);
    expect(film.show(4.5 / FRAMES, screen)).toBe(true);
    expect(shown).toEqual([0, 4]);
    expect(Math.min(...Decoder.open)).toBeGreaterThan((4 * 1_000_000) / FRAMES);
  });

  it('tells when it has fallen behind, until it has caught up', async () => {
    const film = await begin();
    Decoder.let(3);
    expect(film.show(7 / FRAMES, screen)).toBe(false);
    Decoder.let(9);
    expect(film.show(7 / FRAMES, screen)).toBe(true);
  });

  it('stays on its last picture', async () => {
    const film = await begin();
    for (let time = 0; time < 60; time += 1) {
      Decoder.let(9);
      film.show(time / FRAMES, screen);
    }
    expect(shown.at(-1)).toBe(LENGTHS.length - 1);
    expect(film.show(9, screen)).toBe(true);
  });

  it('holds nothing up where it cannot be loaded', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const film = createFilm(life.current, file);
    await vi.waitFor(() => { expect(film.ready).toBe(true); });
    expect(film.show(3, screen)).toBe(true);
    expect(shown).toEqual([]);
  });

  it('gives back every picture that it still holds when it ends', async () => {
    const film = await begin();
    Decoder.let(6);
    film.show(0, screen);
    life.current.close();
    Decoder.let(3);
    expect(Decoder.open.size).toBe(0);
  });

  it('is taken in the first kind that the browser can decode', async () => {
    const files = [{ ...file, codec: 'av01.9' }, file, { ...file, codec: 'hvc1' }];
    await expect(Effect.runPromise(playable(files))).resolves.toBe(files[1]);
    Decoder.supported = [];
    await expect(Effect.runPromise(playable(files))).resolves.toBeUndefined();
    vi.stubGlobal('VideoDecoder', undefined);
    await expect(Effect.runPromise(playable(files))).resolves.toBeUndefined();
  });
});
