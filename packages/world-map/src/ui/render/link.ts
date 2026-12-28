import { CELL_HEIGHT, SAYS, type Legend, type Said } from '../art/legend';
import { KNOTS, LINK, SENSES } from '../art/link';
import { overlap } from '../art/ground';
import { SEA_PICTURE } from '../art/index';
import { CAPITALS, setLine, THICK } from '../art/thread-type';
import {
  BECKONS, clothAway, flightAt, hemAt, knotsAt, lightAt, LINK_TIME, pullAt, ringsAt, roomAt, sashes, sealAt, settlesAt, spokenAt, STOPS, THREAD, threadAt, weavingAt, type Login,
} from '../life/link';
import { smooth } from '../math';
import { atOnce, type Texture } from './device';
import type { Encounter, Drawing } from './encounter';
import { areaOf, type Look } from './look';
import { gridOf, QUAD, WHOLE } from './meshes';
import type { Draw } from './recorder';

const { bare, dives, ties, parts, weaves } = LINK_TIME;
const TITLE = 'THREAD IN';
type Ink = readonly [red: number, green: number, blue: number];
const [INK, CINNABAR, PALE, FAINT]: readonly Ink[] = [[.078, .137, .247], [.78, .235, .165], [.90, .945, .975], [.36, .43, .54]];
/** Pieces across a sash and along it, fine enough for it to turn over without a kink in its stripes. */
const [ACROSS, ALONG] = [7, 150];
/** What the title is drawn with, and then all else. */
const TITLED = ['bleach', 'capital', 'cord', 'legend'] as const;
const PIPELINES = [...TITLED, 'warp', 'sash', 'cloth', 'knot', 'seal', 'woven'] as const;
/** From this second on the login needs all of them. Until then the title stands, and it can stand a little longer. */
const READY_BY = .4;
/** Seconds a frame may take on average. A device that is slower goes without the narrow sashes and the far threads of the warp. All that the login has to say stays. */
const KEEPS_UP = .026;
/** Half of what the words in the roundel take of the thread. */
const ROOM = .092;

/** Whether the rift is in sight and near enough to be told from the wall. */
const isNear = (look: Look) => LINK.reach * 2 * look.view.scale > LINK.meantFrom * .7 && overlap(look.ground, LINK.body);

/** Half of what shows of the picture, in shares of its shorter side. */
const halvesOf = ({ width, height }: Look) => { const short = Math.min(width, height); return [width / short / 2, height / short / 2] as const; };

export function createLink({ mesh, quad, surroundings, show, blank, device }: Parameters<Encounter['mount']>[0], login: Pick<Login, 'legend' | 'stay' | 'beckoning'>): Drawing {
  const whole = mesh({ row: 'corner', data: WHOLE });
  const silk = [false, true].map((plain) => mesh({ row: 'corner', data: gridOf(ACROSS, ALONG) }, { row: 'sash', data: sashes(plain) }));
  /** How long a frame has taken of late. */
  let took = 1 / 60;
  const knots = mesh({ row: 'corner', data: QUAD }, { row: 'knot' });
  const capitals = mesh({ row: 'corner', data: QUAD }, { row: 'capital' });
  const strand = mesh({ row: 'corner', data: gridOf(1, 40) });
  const { grainMap, scene } = surroundings;
  const textures = { grainMap };
  let sheet: Readonly<{ legend: Legend; texture: Texture; width: number; height: number }> | undefined;

  /** The sheet of the page's own letters, on this device. */
  function lettersOf() {
    const { legend } = login;
    if (!legend?.sheet) return undefined;
    if (sheet?.legend !== legend) {
      sheet?.texture.release();
      sheet = { legend, texture: atOnce(device.texture(legend.sheet)), width: legend.sheet.width, height: legend.sheet.height };
    }
    return sheet;
  }

  /** Writes with the drawn letters, their feet on a level with `foot` and their middle at `x`. */
  function write(draw: Draw, text: string, [x, foot, high]: readonly number[], [loop, core]: readonly [readonly number[], readonly number[]], { stands = 1, within = 9 } = {}) {
    const { letters, long } = setLine(text);
    const stream = Float32Array.from(letters.flatMap(({ capital, at }) => [x + (at - long / 2) * high, foot, high, CAPITALS.indexOf(capital), ...loop, ...core]));
    draw({ pipeline: 'capital', mesh: capitals, stream, numbers: { stands, within }, textures });
  }
  /** Says something in the reader's language, in the middle of a spot: in drawn letters where these can write it, and with the page's own otherwise. */
  function say(draw: Draw, said: Said, [x, y]: readonly [number, number], ink: Ink, { opacity = 1, stands = 1, within = 9 } = {}) {
    if (opacity <= 0 || !login.legend) return;
    const { size, drawn } = SAYS[said];
    const line = login.legend.lines.get(said);
    if (line !== undefined) {
      write(draw, line, [x, y - drawn * stands / 2, drawn], [[...ink, opacity], [...ink, opacity]], { stands, within });
      return;
    }
    const [cell, letters] = [login.legend.cells.get(said), lettersOf()];
    if (!cell || !letters) return;
    const high = size * CELL_HEIGHT;
    draw({
      pipeline: 'legend', mesh: quad, textures: { picture: letters.texture },
      numbers: { area: [x, y, high * cell.width / cell.height, high * stands], cell: [cell.x / letters.width, cell.y / letters.height, cell.width / letters.width, cell.height / letters.height], ink: [...ink, opacity], within },
    });
  }
  const thread = (draw: Draw, y: number, thick: number, { trembles = 0, glow = 0, gap = -1 } = {}) => { draw({ pipeline: 'cord', mesh: quad, numbers: { cord: [y, thick, trembles], glow, gap }, textures }); };

  /** The light washes the map away behind the title. Then the thread is drawn tight, and the silk opens along it. */
  function entrance(draw: Draw, since: number, look: Look, [wide]: readonly number[]) {
    const { width, height } = look;
    const short = Math.min(width, height);
    const [east, north] = look.on(LINK.rift);
    const { pulled, trembles, zoom, open } = pullAt(since);
    draw({
      pipeline: 'bleach', mesh: whole, textures: { ...textures, scene },
      numbers: { source: [(east - width / 2) / short, (north - height / 2) / short], reach: lightAt(since), zoom, open },
    });
    if (pulled === 1) return;
    const high = Math.min(.86, wide * 1.76) / setLine(TITLE).long;
    const stands = 1 - pulled;
    thread(draw, 0, .8 * THREAD, { trembles });
    write(draw, TITLE, [0, THICK * high * (.3 + stands), high * (1.16 - .16 * stands)], [[...INK, 1], [...CINNABAR, 1]], { stands });
    // What stands below the thread goes up into it.
    say(draw, 'motto', [0, -.054 * stands], INK, { stands });
  }

  /** Between floor and roof of the warp, until the reader has come to the cloth. */
  function dive(draw: Draw, since: number, away: number) {
    const { gone, pace, day, left } = flightAt(since);
    const plain = took > KEEPS_UP;
    draw({ pipeline: 'warp', mesh: whole, numbers: { gone, away, day, pace, fine: Number(!plain) }, textures });
    return () => {
      thread(draw, 0, threadAt(since));
      draw({ pipeline: 'sash', mesh: silk[Number(plain)], numbers: { gone, away, day, left, since }, textures });
    };
  }

  /** Ring after ring of the roundel, tied on the thread round the word for each sense. */
  function roundel(draw: Draw, since: number) {
    const spoken = spokenAt(since);
    thread(draw, 0, THREAD, { gap: ROOM * roomAt(since) });
    if (spoken) say(draw, SENSES[spoken.sense].id, [0, 0], PALE, { opacity: spoken.shown });
  }

  /** The pass between the two halves of the thread, with a knot left of every ring. */
  function pass(draw: Draw, since: number, { high, trembles, glow }: ReturnType<typeof hemAt>) {
    const within = high - .012;
    say(draw, 'bound', [0, .158], FAINT, { within });
    say(draw, 'destination', [-.012, .042], INK, { within });
    // The knots go down with the hem, and nothing is written behind them.
    say(draw, 'tongue', [-.088, -.1], FAINT, { within: high - .08 });
    say(draw, 'language', [.072, -.1], INK, { within: high - .08 });
    const struck = sealAt(since);
    if (struck > 0) draw({ pipeline: 'seal', mesh: quad, numbers: { seal: [.372, -.012, .05 * (1 + .9 * (1 - struck) ** 2), smooth(struck * 1.6)] }, textures });
    thread(draw, high, THREAD, { trembles: -trembles, glow });
    thread(draw, -high, THREAD, { trembles, glow });
  }

  /** What is tied just now: the rings of the roundel, and the knots on the lower hem. */
  function tie(draw: Draw, since: number, hem: number) {
    const settles = settlesAt(since);
    const rings = ringsAt(since).flatMap(({ tied, loosed, lit }, sense) => {
      const { radius, thick, strands, lobes, swing, dye } = SENSES[sense];
      return tied > 0 && loosed < 1 ? [0, 0, radius * settles, thick, strands, lobes, swing, Math.PI * (sense % 2), dye, 0, 0, lit, tied, loosed, 0, 0] : [];
    });
    const left = knotsAt(since).flatMap(({ at, tied, radius, lit }, seat) => {
      const { sense, strands, lobes, swing } = KNOTS[seat];
      return tied > 0 && radius > .002 ? [at, -hem, radius, radius * .15, strands, lobes, swing, Math.PI / 2, SENSES[sense].dye, 0, 0, lit, tied, 0, 0, 0] : [];
    });
    const stream = Float32Array.from([...rings, ...left]);
    if (stream.length) draw({ pipeline: 'knot', mesh: knots, stream, numbers: {}, textures });
  }

  /** The world is woven from the white horizon outwards. */
  function arrival(draw: Draw, since: number, rest: number, now: number) {
    const { weft, ink, lit, glow } = weavingAt(since);
    if (weft < 1) draw({ pipeline: 'cloth', mesh: whole, numbers: { away: rest, rest, hem: 0, weft: Math.max(weft, 1e-4) }, textures });
    draw({ pipeline: 'woven', mesh: whole, textures: { ...textures, scene, sea: show(SEA_PICTURE, now)?.texture ?? blank }, numbers: { weft, ink, lit } });
    if (glow > 0) thread(draw, 0, .7 * THREAD * glow, { glow });
  }

  /** A spark sets out from the seal towards the rift, wherever that is from here. It tells the direction, and burns out before it is there. */
  function beckon(draw: Draw, look: Look, tall: number, now: number) {
    if (!login.beckoning) return;
    const { from: [x, y], since } = login.beckoning;
    const run = (now - since) / 1000 / BECKONS;
    if (run <= 0 || run >= 1) return;
    const [west, south] = [x * look.ratio, (tall - y) * look.ratio];
    const [east, north] = look.on(LINK.rift);
    const [dx, dy] = [east - west, north - south];
    const away = Math.max(1, Math.hypot(dx, dy));
    const flown = Math.min(away * .7, Math.min(look.width, look.height) * 1.05) / away;
    const [ox, oy] = [dx * flown, dy * flown];
    draw({
      pipeline: 'guide', mesh: strand, textures: {},
      numbers: { from_: [west, south], over_: [west + ox * .5, south + oy * .5 + Math.min(Math.abs(ox) * .14, 74 * look.ratio)], to_: [west + ox, south + oy], run: 1 - (1 - run) ** 2.4 },
    });
  }

  /** How far the rift has opened for the pointer, and whether it holds the reader. Both come and go within a moment. */
  let [gaze, held] = [0, 0];
  /** Pipelines the driver has made while the rift was near, one after the other, so that the title is there with the first frame. */
  let made = 0;
  /** How far the login had come in the last frame. */
  let played = 0;

  return {
    get draws() { return played < READY_BY ? TITLED : PIPELINES; },
    needs({ look, awake: { link: since } }) {
      played = since ?? 0;
      if (made === PIPELINES.length) return undefined;
      if (since !== undefined) made = device.ready(...PIPELINES) ? PIPELINES.length : made;
      else if (isNear(look)) {
        if (device.ready(PIPELINES[made])) made += 1;
        else return { pictures: [], prepare: PIPELINES[made] };
      }
      return undefined;
    },
    paint(draw, { look, seconds, pointer, awake: { link: since } }) {
      took += (seconds - took) * .08;
      if (since !== undefined && since > bare && since < weaves) return;
      const nearest = pointer ? Math.hypot(pointer[0] - LINK.rift[0], pointer[1] - LINK.rift[1]) : Infinity;
      const goes = 1 - Math.exp(-seconds * 5);
      gaze += (smooth(1 - (nearest - 40) / 170) - gaze) * goes;
      held += (Number(login.stay === 'held') - held) * goes;
      if (!overlap(look.ground, LINK.body)) return;
      draw({
        pipeline: 'hairline', mesh: quad, textures: { ...textures, scene },
        numbers: { area: areaOf(look, LINK.body), origin: look.on(LINK.rift), gaze: gaze < .002 ? 0 : gaze, held: held < .002 ? 0 : held },
      });
    },
    over(draw, { look, now, stage, signage, awake: { link: since } }) {
      if (since === undefined) {
        beckon(draw, look, stage.height, now);
        return;
      }
      // On a minimap it waits until the page has given it the screen.
      if (signage.mini) return;
      const halves = halvesOf(look);
      // The cloth hangs so close that it fills the picture, however tall that is.
      const rest = .5 / (halves[1] * 1.12);
      if (since >= weaves) {
        arrival(draw, since, rest, now);
        return;
      }
      if (since > dives) {
        const [away, hems] = [clothAway(since, rest), hemAt(since)];
        const flies = since < STOPS ? dive(draw, since, away) : undefined;
        draw({ pipeline: 'cloth', mesh: whole, numbers: { away, rest, hem: hems.high, weft: 0 }, textures });
        if (since < ties) flies?.();
        else if (since < parts) roundel(draw, since);
        else pass(draw, since, hems);
        tie(draw, since, hems.high);
      }
      if (since < LINK_TIME.open) entrance(draw, since, look, halves);
    },
  };
}
