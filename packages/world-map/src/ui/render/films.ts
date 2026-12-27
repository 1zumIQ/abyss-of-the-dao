import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { FILMS, FRAMES_A_SECOND, SHEETS, type FilmId, type Playing } from '../art/films';
import { printsOf, type Print } from '../art/pictures';
import type { Device, Screen, Texture } from './device';
import { RETRY_MS } from './pictures';
import { lengthOf, reelOf, type Reel } from './reel';

/** Pictures that are given to a decoder ahead of the one that shows, and those that have to have come out of it before a film begins. Many a decoder keeps some to itself until it gets more, so the first is far larger. */
const [AHEAD, BEGINS_WITH] = [9, 3];
/** So many seconds before it begins a film is due, and gets its first pictures decoded. */
const SOON = 0.6;
/** A film may fall so many pictures behind before all that belongs to it waits. */
const LATE = 2;
/** After so long without anything new of a film that has to stand still for that, the rest of it is not to be had. */
const PATIENCE = '20 seconds';
/** A coarser file will do where it has at least such a share of the pixels that one can see. */
const ENOUGH = 0.875;
/** What a film holds are numbers, and no browser is to bend them on their way. Some go by what they are told here, others by the film, which says the same. */
const COLOURS = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false } as const satisfies VideoColorSpaceInit;

/** A film that is wanted, and how many pixels across it is worth showing with. */
export type Wanted = Playing & Readonly<{ width: number }>;
/** The two pictures between which a film is, and how far it is on its way to the second. */
type Shown = Readonly<{ picture: Texture; next: Texture; share: number }>;
/** Whether time can go on for what a film belongs to: it stands still while that has not come or has fallen behind, and ends where nothing of it can be had. */
export type Pace = 'goes' | 'waits' | 'ends';
export type Films = Readonly<{
  /** Whether this browser can decode films. That is found out for the first one, and not known before. */
  readonly able: boolean | undefined;
  /** Plays these films, each once from its beginning, and lets go of all others, at a time of the page. One that is not due yet loads after those before it. */
  play(wanted: readonly Wanted[], now: number): void;
  show(playing: Playing): Shown | undefined;
  pace(playing: Playing): Pace;
}>;

/** How many pixels across a film is worth showing with where an 亿里 has so many of the canvas. On a very fine screen half as many look as good. */
export function finely(film: FilmId, scale: number, ratio: number): number {
  const [west, , east] = FILMS[film].area;
  return ((east - west) * scale) / Math.max(1, ratio / 2);
}

/** The number of the picture that is due at a time. A film stays on its last one. */
const dueAt = ({ film, at }: Playing) => Math.min(Math.floor(at * FRAMES_A_SECOND), FILMS[film].frames - 1);

/**
 * A film that is loaded and decoded picture after picture, a few before they show, from the time of the page on at which it was asked for. The browser does both beside everything else. It has a decoder only from
 * shortly before it shows, and gets another one if the browser takes that back.
 */
function createFilm(device: Pick<Device, 'screen'>, life: Lifetime, film: FilmId, print: Print, askedAt: number) {
  /** One that tells how it goes on to its next picture has that at hand as well. */
  const most = 'east' in SHEETS[FILMS[film].sheet] ? 2 : 1;
  let [file, come]: [Uint8Array<ArrayBuffer>, number] = [new Uint8Array(), 0];
  let reel: Reel | undefined;
  let decoder: VideoDecoder | undefined;
  let [asked, decoded] = [0, 0];
  let [loaded, broken] = [false, false];
  /** When it turned out to be broken. */
  let brokenAt: number | undefined;
  /** Whether it is about to show, whether it has shown and gone on, and whether it stands still for what it shows next. */
  let [due, begun, stands] = [false, false, true];
  /** What has been decoded and is still to come, in the order in which it shows. */
  const waiting: VideoFrame[] = [];
  /** The pictures on the graphics card, the latest last. */
  const screens: { number: number; width: number; screen: Screen }[] = [];
  const breaks = () => { broken = true; };
  const patience = life.slot();

  /** Gives back what has been decoded and does not show yet. */
  const empty = () => { for (const picture of waiting.splice(0)) picture.close(); };
  life.defer(() => {
    empty();
    for (const { screen } of screens) screen.release();
  });

  /** Makes a decoder, which begins with the first picture. */
  function decoderOf({ description }: Reel): VideoDecoder {
    [asked, decoded] = [0, 0];
    const made = life.acquire(() => new VideoDecoder({
      output(picture) {
        decoded += 1;
        patience.clear();
        if (life.closed) picture.close();
        else waiting.push(picture);
      },
      error({ name }) {
        if (name !== 'QuotaExceededError') {
          breaks();
          return;
        }
        // The browser takes it back where nothing has come out of it for a while, as in a page that was hidden.
        decoder = undefined;
        empty();
      },
    }), (own) => { if (own.state !== 'closed') own.close(); });
    made.configure({ codec: print.codec, description, colorSpace: COLOURS, optimizeForLatency: true });
    return made;
  }

  function feed() {
    if (!reel || broken) return;
    decoder ??= decoderOf(reel);
    const own = decoder;
    while (own.state === 'configured' && asked < reel.shots.length && asked - decoded + waiting.length < AHEAD) {
      const { from, to, whole, number } = reel.shots[asked];
      if (to > come) return;
      // The map has a clock of its own, so a picture carries its number for a time.
      own.decode(new EncodedVideoChunk({ type: whole ? 'key' : 'delta', timestamp: number, data: file.subarray(from, to) }));
      asked += 1;
      // It would keep the last ones to itself in case more came.
      if (asked === reel.shots.length) life.await(Effect.tryPromise(() => own.flush()), ({ kind }) => { if (kind === 'failed' && own === decoder) breaks(); });
    }
  }

  life.await(Effect.tryPromise(async (signal) => {
    const { body, headers } = await fetch(print.url, { signal });
    file = new Uint8Array(Number(headers.get('content-length')));
    const reader = body?.getReader();
    for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
      if (come + part.value.length > file.length) {
        const larger = new Uint8Array((come + part.value.length) * 2);
        larger.set(file.subarray(0, come));
        file = larger;
      }
      file.set(part.value, come);
      come += part.value.length;
      patience.clear();
      reel ??= reelOf(file, come);
      // No frame may be painted for a long time, as while the reader looks at another page.
      if (due) feed();
    }
    if (!reel || lengthOf(reel) > come) throw new Error('A file without all of its film');
  }), ({ kind }) => {
    loaded = true;
    if (kind === 'failed') breaks();
  });

  /** Whether every picture after the one that shows will be there by its time, if the rest of the file comes as fast as what is there. */
  function lasts(shown: number, now: number) {
    if (loaded || !reel) return loaded;
    const comesInTime = ({ to, number }: Reel['shots'][number]) => to <= come || (to - come) * (now - askedAt) <= come * ((number - shown) / FRAMES_A_SECOND) * 1000;
    return reel.shots.every(comesInTime);
  }

  /** Brings a picture to the graphics card, in the place of one that is over. */
  function put(picture: VideoFrame, wanted: number) {
    const over = screens.length < most ? undefined : screens.shift();
    // It is kept whole, or halved where that is still as fine as it shows. At any size between the two it would lose more. The canvas may have another size by now.
    const width = wanted * 2 > print.width ? print.width : print.width / 2;
    const screen = over?.width === width ? over.screen : device.screen(width, (print.height * width) / print.width);
    if (screen !== over?.screen) over?.screen.release();
    screen.show(picture);
    screens.push({ number: picture.timestamp, width, screen });
  }

  return {
    /** Whether nothing more of it is on its way. */
    get settled() { return loaded || broken; },
    /** Whether it could not be had, and that is so long ago that it may be by now. */
    lost: (now: number) => !begun && brokenAt !== undefined && now - brokenAt >= RETRY_MS,
    play(playing: Playing, width: number, now: number) {
      if (broken) brokenAt ??= now;
      due = playing.at >= -SOON;
      if (!due) return;
      const number = dueAt(playing);
      if (playing.at >= 0 && decoded >= BEGINS_WITH) {
        const over = waiting.splice(0, waiting.filter(({ timestamp }) => timestamp < number + most).length);
        // With another decoder it comes once more from its beginning, and what has shown stays until it is that far.
        const shown = screens.at(-1)?.number ?? -1;
        const latest = over.filter(({ timestamp }) => timestamp <= number).at(-1);
        for (const picture of over) {
          if (picture.timestamp > shown && (picture === latest || picture.timestamp > number)) put(picture, width);
          picture.close();
        }
      }
      feed();
      if (playing.at < 0) return;
      const late = (screens.at(-1)?.number ?? -Infinity) < number - LATE;
      // On a slow line it would stop again and again if it went on with every picture that comes.
      stands = late || (stands && !lasts(number, now));
      begun ||= !stands;
      if (stands && !broken && !patience.armed) patience.arm(PATIENCE, breaks);
    },
    show(playing: Playing): Shown | undefined {
      const number = dueAt(playing);
      const now = screens.filter((one) => one.number <= number).at(-1);
      if (!now) return undefined;
      const next = screens.find((one) => one.number === number + 1);
      return { picture: now.screen, next: (next ?? now).screen, share: next ? (playing.at * FRAMES_A_SECOND) % 1 : 0 };
    },
    pace(playing: Playing): Pace {
      // One that breaks on its way stays where it is, and holds nothing up.
      if (broken) return begun ? 'goes' : 'ends';
      return playing.at >= 0 && stands ? 'waits' : 'goes';
    },
  };
}

/** Plays the films of the map. */
export function createFilms(device: Pick<Device, 'screen'>, life: Lifetime): Films {
  const running = new Map<FilmId, Readonly<{ life: Lifetime; film: ReturnType<typeof createFilm> }>>();
  /** Which of the ways in which films are packed this browser can decode, none where there is no such, and nothing while that is not known. */
  let way: number | null | undefined = typeof VideoDecoder === 'undefined' ? null : undefined;
  let asking = false;
  function ask(film: FilmId) {
    if (asking) return;
    asking = true;
    const ways = printsOf(film);
    const decodes = Effect.forEach(ways, ([{ codec, width, height }]) => Effect.tryPromise(() => VideoDecoder.isConfigSupported({ codec, codedWidth: width, codedHeight: height })), { concurrency: 'unbounded' });
    life.await(decodes, (outcome) => {
      const first = outcome.kind === 'succeeded' ? outcome.value.findIndex(({ supported }) => supported) : -1;
      way = first < 0 ? null : first;
    });
  }
  /** The coarsest file of a film that is fine enough, or the finest. */
  function printFor(film: FilmId, width: number, prints: readonly Print[]) {
    const [, , colours] = SHEETS[FILMS[film].sheet].colour;
    return prints.filter((print) => print.width * colours >= ENOUGH * width).at(-1) ?? prints[0];
  }

  return {
    get able() { return way === undefined ? undefined : way !== null; },
    play(wanted, now) {
      for (const [film, { life: own, film: { lost } }] of running) {
        const each = wanted.find((one) => one.film === film);
        // Once it is due nothing waits for it any more.
        if (each && (each.at >= 0 || !lost(now))) continue;
        own.close();
        running.delete(film);
      }
      for (const { film, at, width } of wanted) {
        if (way === undefined) ask(film);
        if (way === undefined || way === null) return;
        let each = running.get(film);
        if (!each) {
          if (at < -SOON && [...running.values()].some((other) => !other.film.settled)) continue;
          const own = life.child();
          each = { life: own, film: createFilm(device, own, film, printFor(film, width, printsOf(film)[way]), now) };
          running.set(film, each);
        }
        const [, , colours] = SHEETS[FILMS[film].sheet].colour;
        each.film.play({ film, at }, width / colours, now);
      }
    },
    show: (playing) => running.get(playing.film)?.film.show(playing),
    pace: (playing) => (way === null ? 'ends' : running.get(playing.film)?.film.pace(playing) ?? (playing.at < 0 ? 'goes' : 'waits')),
  };
}
