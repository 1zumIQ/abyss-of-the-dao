import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDecoders, filmed } from '../../../testing/films';
import { FILMS, FRAMES_A_SECOND, type FilmId } from '../art/films';
import type { Screen, Texture } from './device';
import { createFilms, type Films } from './films';

/** One whose pictures say how they go on to the next, and one whose colours take half of each sheet. */
const [WATER, BODY] = ['kun-breach', 'deer-rise'] as const satisfies readonly FilmId[];
const at = (frame: number) => frame / FRAMES_A_SECOND;

describe('a film', () => {
  const life = { current: createLifetime(liveRunner) };
  let browser: ReturnType<typeof createDecoders>;
  /** What the graphics card holds: how large each texture is, and the picture on it. */
  const screens = new Map<Texture, { width: number; height: number; shows?: number }>();
  /** The files that were asked for, and how each of them comes. */
  const asked: string[] = [];
  let comes: (file: Uint8Array<ArrayBuffer>) => ReadableStream<Uint8Array<ArrayBuffer>> | Promise<never>;
  const whole = (...parts: readonly Uint8Array<ArrayBuffer>[]) => new ReadableStream<Uint8Array<ArrayBuffer>>({ start(stream) { for (const part of parts) stream.enqueue(part); stream.close(); } });

  const open = () => createFilms({
    screen(width, height) {
      const held: { width: number; height: number; shows?: number } = { width, height };
      const screen: Screen = { show: ({ timestamp }) => { held.shows = timestamp; }, release: () => { screens.delete(screen); } };
      screens.set(screen, held);
      return screen;
    },
  }, life.current);
  /** The page's own time, in milliseconds. */
  let now = 0;
  /** Plays films from frame to frame, each as wide as it is wanted. */
  const play = (films: Films, ...wanted: readonly (readonly [film: FilmId, frame: number, width?: number])[]) => { films.play(wanted.map(([film, frame, width = 64]) => ({ film, at: at(frame), width })), now); };
  /** Goes on until a film has been given to a decoder, and gives that. */
  const begun = async (films: Films, count: number, ...wanted: Parameters<typeof play> extends [Films, ...infer Rest] ? Rest : never) => {
    await vi.waitFor(() => { play(films, ...wanted); expect(browser.decoders.filter(({ asked: given }) => given.length > 0)).toHaveLength(count); });
    return browser.decoders[count - 1];
  };
  const shown = (films: Films, film: FilmId, frame: number) => {
    const now = films.show({ film, at: at(frame) });
    return now && [screens.get(now.picture)?.shows, screens.get(now.next)?.shows, now.share];
  };

  beforeEach(() => {
    life.current = createLifetime(liveRunner);
    screens.clear();
    [asked.length, now] = [0, 0];
    comes = (file) => whole(file);
    browser = createDecoders(['av01', 'hvc1']);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    vi.stubGlobal('EncodedVideoChunk', browser.EncodedVideoChunk);
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      const film = (Object.keys(FILMS) as FilmId[]).find((id) => url.includes(id)) ?? WATER;
      return new Response(await comes(filmed({ count: FILMS[film].frames }).file));
    });
  });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  it('shows the two pictures between which it is, and keeps none that is over', async () => {
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    expect(shown(films, WATER, 0)).toBeUndefined();
    decoder.let(8);
    play(films, [WATER, 2.25]);
    expect(shown(films, WATER, 2.25)).toEqual([2, 3, 0.25]);
    expect([...screens.values()].map(({ shows }) => shows)).toEqual([2, 3]);
    expect(Math.min(...decoder.open)).toBeGreaterThan(3);
  });

  it('holds one picture where it does not tell how it goes on', async () => {
    const films = open();
    (await begun(films, 1, [BODY, 0])).let(8);
    play(films, [BODY, 4.5]);
    expect(shown(films, BODY, 4.5)).toEqual([4, 4, 0]);
    expect(screens.size).toBe(1);
  });

  it('has its first pictures decoded a little before it begins, and never more than a few ahead', async () => {
    let ends = false;
    comes = (file) => new ReadableStream({ start(stream) { stream.enqueue(file); }, pull(stream) { stream.close(); ends = true; } });
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, -60]); expect(ends).toBe(true); });
    await new Promise((done) => { setImmediate(done); });
    expect(films.pace({ film: WATER, at: at(-60) })).toBe('goes');
    // Until then it takes no decoder from anybody else.
    expect(browser.decoders).toEqual([]);
    const decoder = await begun(films, 1, [WATER, -12]);
    const few = decoder.asked.length;
    expect(few).toBeGreaterThan(2);
    expect(few).toBeLessThan(FRAMES_A_SECOND / 3);
    decoder.let(few);
    play(films, [WATER, -3]);
    expect(decoder.asked).toEqual([]);
  });

  it('holds all else up until its first pictures are there, and again where it falls behind', async () => {
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    const pace = (frame: number) => { play(films, [WATER, frame]); return films.pace({ film: WATER, at: at(frame) }); };
    expect(pace(0)).toBe('waits');
    decoder.let(4);
    expect(pace(0)).toBe('goes');
    expect(pace(7)).toBe('waits');
    // The fourth comes after one that is decoded later.
    expect(shown(films, WATER, 7)).toEqual([2, 2, 0]);
    decoder.let(8);
    expect(pace(7)).toBe('goes');
  });

  it('stays on its last picture', async () => {
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    const last = FILMS[WATER].frames - 1;
    decoder.keepsUp = true;
    decoder.let(8);
    for (let frame = 0; frame < last + 20; frame += 1) play(films, [WATER, frame]);
    expect(shown(films, WATER, last + 19.5)).toEqual([last, last, 0]);
    expect(films.pace({ film: WATER, at: at(last + 60) })).toBe('goes');
  });

  it('is decoded while the rest of its file is on its way', async () => {
    let more: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | undefined;
    const { file, pictures } = filmed({ count: FILMS[WATER].frames });
    comes = () => new ReadableStream({ start(stream) { more = stream; stream.enqueue(file.slice(0, 100)); stream.enqueue(file.slice(100, pictures + 40)); } });
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    // The first three have ten, eleven and twelve bytes. The fourth is not there as a whole.
    expect(decoder.asked).toEqual([0, 2, 1]);
    more?.enqueue(file.slice(pictures + 40));
    more?.close();
    await vi.waitFor(() => { play(films, [WATER, 0]); expect(decoder.asked.length).toBeGreaterThan(3); });
  });

  it('loads after those before it, plays beside them, and is let go once nobody wants it any more', async () => {
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, 0], ['kun-dive', -90]); expect(asked).toHaveLength(2); });
    await vi.waitFor(() => { play(films, [WATER, 1], ['kun-dive', 0]); expect(browser.decoders).toHaveLength(2); });
    const [first, second] = browser.decoders;
    first.let(8);
    play(films, ['kun-dive', 0]);
    expect([first.state, second.state]).toEqual(['closed', 'configured']);
    expect([first.open.size, screens.size]).toEqual([0, 0]);
  });

  it('gives back all that it holds when the map ends', async () => {
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    decoder.let(6);
    play(films, [WATER, 1]);
    life.current.close();
    decoder.let(2);
    expect([decoder.open.size, screens.size]).toEqual([0, 0]);
  });

  it('begins and goes on to its end with a decoder that keeps pictures to itself', async () => {
    browser = createDecoders(['av01'], 5);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    decoder.keepsUp = true;
    decoder.let(9);
    const last = FILMS[WATER].frames - 1;
    for (let frame = 0; frame < last + 3; frame += 1) {
      play(films, [WATER, frame]);
      expect(films.pace({ film: WATER, at: at(frame) }), `${frame}`).toBe('goes');
    }
    expect(shown(films, WATER, last + 2)).toEqual([last, last, 0]);
  });

  it('waits until the rest of its file will come in time, and not again for every picture', async () => {
    let more: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | undefined;
    const { file } = filmed({ count: FILMS[WATER].frames });
    const share = (from: number, to: number) => file.slice(from * file.length, to * file.length);
    comes = () => new ReadableStream({ start(stream) { more = stream; stream.enqueue(share(0, 0.7)); } });
    const films = open();
    const decoder = await begun(films, 1, [WATER, 0]);
    decoder.keepsUp = true;
    decoder.let(9);
    // What is there took so long that the rest takes longer than the film.
    now = 20_000;
    play(films, [WATER, 0]);
    expect(shown(films, WATER, 0)).toBeDefined();
    expect(films.pace({ film: WATER, at: 0 })).toBe('waits');
    more?.enqueue(share(0.7, 0.8));
    await vi.waitFor(() => { play(films, [WATER, 0]); expect(films.pace({ film: WATER, at: 0 })).toBe('goes'); });
  });

  describe('of which nothing more comes', () => {
    let test: TestRunner;
    const { file, pictures } = filmed({ count: FILMS[WATER].frames });
    const pace = (films: Films, frame: number) => { play(films, [WATER, frame]); return films.pace({ film: WATER, at: at(frame) }); };
    beforeEach(() => {
      test = makeTestRunner();
      life.current = createLifetime(test.runner);
    });
    afterEach(() => {
      life.current.close();
      return test.dispose();
    });

    it('is given up after a while, and ends what it belongs to if it has not begun', async () => {
      comes = () => new ReadableStream({ start(stream) { stream.enqueue(file.slice(0, pictures)); } });
      const films = open();
      await vi.waitFor(() => { expect(pace(films, 0)).toBe('waits'); expect(browser.decoders[0]?.state).toBe('configured'); });
      await test.advance('19 seconds');
      expect(pace(films, 0)).toBe('waits');
      await test.advance('2 seconds');
      expect(pace(films, 0)).toBe('ends');
    });

    it('stays where it is, and lets all else go on, if it has', async () => {
      comes = () => new ReadableStream({ start(stream) { stream.enqueue(file.slice(0, pictures + 1000)); } });
      const films = open();
      (await begun(films, 1, [WATER, 0])).keepsUp = true;
      browser.decoders[0].let(9);
      expect(pace(films, 1)).toBe('goes');
      expect(pace(films, 150)).toBe('waits');
      await test.advance('21 seconds');
      expect(pace(films, 150)).toBe('goes');
      expect(shown(films, WATER, 150)).toBeDefined();
    });

    it('is not waited for where its file is cut off', async () => {
      comes = () => whole(file.slice(0, pictures + 1000));
      const films = open();
      (await begun(films, 1, [WATER, 0])).keepsUp = true;
      browser.decoders[0].let(9);
      expect(pace(films, 1)).toBe('goes');
      await vi.waitFor(() => { expect(pace(films, 150)).toBe('goes'); });
    });

    it('loses no time while the reader looks at another page', async () => {
      let more: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | undefined;
      comes = () => new ReadableStream({ start(stream) { more = stream; } });
      const films = open();
      await vi.waitFor(() => { expect(pace(films, 0)).toBe('waits'); expect(more).toBeDefined(); });
      // No frame is painted from now on, and all of it comes.
      more?.enqueue(file);
      more?.close();
      await vi.waitFor(() => { expect(browser.decoders).toHaveLength(1); });
      browser.decoders[0].let(9);
      await test.advance('1 minute');
      expect(pace(films, 0)).toBe('goes');
    });
  });

  it('goes on while it still loads and another one before it has to wait for that', async () => {
    comes = (file) => new ReadableStream({ start(stream) { stream.enqueue(file.slice(0, file.length - 1)); } });
    const films = open();
    (await begun(films, 1, [BODY, 0])).keepsUp = true;
    browser.decoders[0].let(9);
    for (let frame = 1; frame <= 20; frame += 1) play(films, [WATER, -60], [BODY, frame]);
    expect(asked).toHaveLength(1);
    expect(shown(films, BODY, 20)).toEqual([20, 20, 0]);
    expect(films.pace({ film: BODY, at: at(20) })).toBe('goes');
  });

  it('does not wait for one that is not due yet', async () => {
    comes = () => new Promise(() => {});
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, -60]); expect(asked).toHaveLength(1); });
    play(films, [WATER, -60], ['deer-lie', -60]);
    expect(asked).toHaveLength(1);
    play(films, [WATER, -60], ['deer-lie', 0]);
    expect(asked).toHaveLength(2);
  });

  it('ends what it belongs to where it cannot be loaded', async () => {
    comes = () => Promise.reject(new TypeError('offline'));
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, 0]); expect(films.pace({ film: WATER, at: 0 })).toBe('ends'); });
    expect(shown(films, WATER, 3)).toBeUndefined();
  });

  it('goes on with another decoder once the browser has taken the first one back, as from a page that was hidden for long', async () => {
    const films = open();
    const first = await begun(films, 1, [BODY, 0]);
    first.keepsUp = true;
    first.let(Infinity);
    for (let frame = 0; frame <= 20; frame += 1) play(films, [BODY, frame]);
    expect(shown(films, BODY, 20)?.[0]).toBe(20);
    first.fails('QuotaExceededError');
    play(films, [BODY, 24]);
    const second = browser.decoders[1];
    // That comes from its beginning, and all that it belongs to waits until it is as far.
    expect(second.asked[0]).toBe(0);
    expect(films.pace({ film: BODY, at: at(24) })).toBe('waits');
    const seen = Array.from({ length: 12 }, () => { second.let(3); play(films, [BODY, 24]); return shown(films, BODY, 24)?.[0] ?? NaN; });
    // What had shown stays meanwhile, and nothing before that shows once more.
    expect([seen[0], seen.at(-1)]).toEqual([20, 24]);
    expect(seen).toEqual([...seen].sort((one, other) => one - other));
    expect(films.pace({ film: BODY, at: at(24) })).toBe('goes');
    expect([asked.length, first.open.size, screens.size]).toEqual([1, 0, 1]);
  });

  it('is asked for again a while after it could not be had, if it is still wanted', async () => {
    comes = () => Promise.reject(new TypeError('offline'));
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, -30]); expect(films.pace({ film: WATER, at: at(-30) })).toBe('ends'); });
    comes = (file) => whole(file);
    now += 3000;
    play(films, [WATER, -30]);
    expect(asked).toHaveLength(1);
    now += 3000;
    play(films, [WATER, -30]);
    await vi.waitFor(() => { expect(asked).toHaveLength(2); });
    expect(films.pace({ film: WATER, at: at(-30) })).toBe('goes');
  });

  it('is not asked for again once it is due, for all that it belongs to has gone on without it', async () => {
    comes = () => Promise.reject(new TypeError('offline'));
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, -30]); expect(films.pace({ film: WATER, at: at(-30) })).toBe('ends'); });
    now += 6000;
    play(films, [WATER, 3]);
    expect(asked).toHaveLength(1);
  });

  it('holds nothing up once it breaks on its way', async () => {
    let more: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | undefined;
    const { file, pictures } = filmed({ count: FILMS[WATER].frames });
    comes = () => new ReadableStream({ start(stream) { more = stream; stream.enqueue(file.slice(0, pictures + 200)); } });
    const films = open();
    (await begun(films, 1, [WATER, 0])).let(8);
    play(films, [WATER, 1]);
    more?.error(new TypeError('offline'));
    await vi.waitFor(() => { expect(films.pace({ film: WATER, at: at(90) })).toBe('goes'); });
  });

  it.each([
    ['AV1 where the browser knows that', ['av01', 'hvc1'], ''], ['HEVC where it does not', ['hvc1'], '-hevc'],
  ])('comes in %s, no larger than one sees it', async (_, knows, kind) => {
    browser = createDecoders(knows);
    vi.stubGlobal('VideoDecoder', browser.VideoDecoder);
    const films = open();
    await begun(films, 1, [WATER, 0]);
    expect(films.able).toBe(true);
    expect(asked[0]).toContain(`${WATER}${kind}-small.mp4`);
  });

  it.each([['knows none of its kinds', ['vp9']], ['has no decoder at all', undefined]])('is not to be had where the browser %s', async (_, knows) => {
    vi.stubGlobal('VideoDecoder', knows && createDecoders(knows).VideoDecoder);
    const films = open();
    await vi.waitFor(() => { play(films, [WATER, -30]); expect(films.able).toBe(false); });
    expect(films.pace({ film: WATER, at: at(-30) })).toBe('ends');
    expect(asked).toEqual([]);
  });

  it.each([
    ['the small file, halved,', 470, '-small', [960, 410]], ['the small file', 900, '-small', [1920, 820]], ['the large file', 1900, '', [3840, 1640]],
  ] as const)('is kept no finer than one sees it: %s where it is %i pixels wide', async (_, width, kind, size) => {
    const films = open();
    (await begun(films, 1, [BODY, 0, width])).let(8);
    play(films, [BODY, 1, width]);
    expect(asked[0]).toContain(`${BODY}${kind}.mp4`);
    expect([...screens.values()].map(({ width: wide, height }) => [wide, height])).toEqual([size]);
  });

  it('is kept as fine as the canvas shows it, also once that has another size', async () => {
    const films = open();
    (await begun(films, 1, [BODY, 0, 470])).let(8);
    const widths = ([[1, 470], [2, 900], [3, 470]] as const).map(([frame, width]) => { play(films, [BODY, frame, width]); return [...screens.values()].map((screen) => screen.width); });
    expect(widths).toEqual([[960], [1920], [960]]);
  });
});
