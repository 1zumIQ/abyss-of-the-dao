import { createLifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AT_REST } from '../../../testing/frame';
import { Bitmap, createSurroundings } from '../../../testing/map';
import { changedBy } from '../art/lands';
import { LINK } from '../art/link';
import { LINK_TIME } from '../life/link';
import { LOGIN_TIME } from '../life/login';
import type { Recording, Texture } from './device';
import { createEncounters } from './encounters';
import { createPainting } from './painting';
import type { Pipeline } from './pipelines';

const SIZE = { width: 1200, height: 800, ratio: 1 };
const [EAST, NORTH] = LINK.rift;
/** Where the reader is as they touch the rift, and the view on which the login leaves them. */
const [AT_RIFT, OPENING] = [{ east: EAST, north: NORTH, scale: .5 }, { east: 750, north: -210, scale: .08 }];
/** Seconds from the press at which the dive, the five senses and the panel are under way. */
const [DIVE, SENSES, PANEL] = [LOGIN_TIME.dives + 1, LOGIN_TIME.checks + .1, LOGIN_TIME.agrees].map((since) => LINK_TIME.stands + since);
const ON_THE_WAY: readonly Pipeline[] = ['passage', 'loginVoid', 'loginLetters'];
const LATER: readonly Pipeline[] = ['loginBars', 'loginDiscs', 'loginPlates', 'legend', 'woven'];

describe('the login behind the rift', () => {
  const life = { current: createLifetime(liveRunner) };
  beforeEach(() => { life.current = createLifetime(liveRunner); });
  afterEach(() => {
    life.current.close();
    vi.unstubAllGlobals();
  });

  /** A map whose driver has not made some shaders yet. A frame tells what is drawn under the clouds that lie before a map without pictures, and on which targets. */
  function begin() {
    const { device } = createSurroundings();
    const cast = createEncounters();
    const missing = new Set<Pipeline>();
    const sheets = new Set<Texture>();
    let recording: Recording | undefined;
    const painting = createPainting({
      ...device, ready: (...names) => names.every((name) => !missing.has(name)), submit: (next) => { recording = next; },
      *texture(source) {
        yield;
        const texture: Texture = { release() { sheets.delete(texture); } };
        if ('width' in source && source.width === 777) sheets.add(texture);
        return texture;
      },
    }, life.current, false, cast, () => {});
    painting.resize(SIZE, { resting: 1, moving: 1 });
    cast.link.inscribe({ sheet: new Bitmap(777), lines: new Map([['language', '简体中文'], ['destination', '玄天界']]), cells: new Map(['language', 'destination'].map((said) => [said, { x: 0, y: 0, width: 200, height: 50 }])) });
    let now = 0;
    const paint = (since?: number) => {
      now += 1000 / 60;
      painting.draw(since === undefined || since < LINK_TIME.bare ? AT_RIFT : OPENING, {
        ...AT_REST, now, clock: 100 + now / 1000, stage: SIZE, pointed: null, pointer: null, pressed: {}, changed: changedBy([]), awake: since === undefined ? {} : { link: since },
      });
      const passes = recording?.passes ?? [];
      return { on: passes.map(({ on }) => on), drawn: passes.flatMap(({ moves }) => moves.map(({ pipeline }) => pipeline)).filter((name) => name !== 'veil') };
    };
    return { paint, missing, sheets, pace: () => painting.pace('link') };
  }

  it('sets out as soon as the driver has made what the way in takes, and dives once all else is there', () => {
    const { paint, missing, pace } = begin();
    for (const name of [...ON_THE_WAY, ...LATER]) missing.add(name);
    paint(0);
    expect(pace()).toBe('waits');
    for (const name of ON_THE_WAY) missing.delete(name);
    paint(0);
    expect(pace()).toBe('goes');
    paint(LINK_TIME.stands);
    expect(pace()).toBe('waits');
    missing.clear();
    expect(pace()).toBe('goes');
  });

  it('has drawn with every shader before the reader dives, though nobody has hovered over the rift', () => {
    const { paint } = begin();
    const drawn = new Set<Pipeline>();
    for (let since = 0; since < LINK_TIME.stands + LOGIN_TIME.dives; since += 1 / 60) for (const name of paint(since).drawn) drawn.add(name);
    expect([...ON_THE_WAY, ...LATER].filter((name) => !drawn.has(name))).toEqual([]);
  });

  it.each([
    ['the dive', DIVE, ['loginVoid', 'loginBars']], ['the senses', SENSES, ['loginVoid', 'loginDiscs', 'loginPlates', 'loginLetters']], ['the panel', PANEL, ['loginVoid', 'loginPlates', 'legend', 'loginLetters', 'loginDiscs']],
  ] as const)('draws %s over all of the map, of which nothing is painted meanwhile', (_, since, expected) => {
    const { paint } = begin();
    // By then every shader is warm.
    for (let frame = 0; frame < 60; frame += 1) paint(LINK_TIME.stands);
    const { on, drawn } = paint(since);
    expect(on).toEqual(['signs']);
    expect(new Set(drawn)).toEqual(new Set(expected));
  });

  it('has the whole map painted again before the world is woven from it, while the panel still stands', () => {
    const { paint } = begin();
    const whole = paint().on;
    expect(whole.length).toBeGreaterThan(1);
    expect(paint(LINK_TIME.bare - .01).on).toEqual(whole);
    const { on, drawn } = paint(LINK_TIME.stands + LOGIN_TIME.folds - .02);
    expect(on).toEqual(whole);
    expect(drawn).toContain('loginVoid');
    expect(paint(LINK_TIME.weaves).drawn).toContain('woven');
  });

  it('keeps the page\'s letters on the graphics card only from the title until the login is over', () => {
    const { paint, sheets } = begin();
    const held = (since?: number) => { paint(since); return sheets.size; };
    expect([held(), held(1), held(LINK_TIME.stands), held(PANEL), held(), held(LINK_TIME.stands)]).toEqual([0, 0, 1, 1, 0, 1]);
  });
});
