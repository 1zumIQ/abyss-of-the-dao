import { CELL_HEIGHT, SAYS, type Legend, type Said } from '../art/legend';
import { KNOTS, LINK, SENSES } from '../art/link';
import { overlap } from '../art/ground';
import { SEA_PICTURE } from '../art/index';
import { CAPITALS, setLine, THICK } from '../art/thread-type';
import { BECKONS, clothAway, hemAt, knotsAt, LINK_TIME, paceAt, part, ringsAt, sashes, spokenAt, travelled, type Login } from '../life/link';
import { mix, smooth } from '../math';
import { atOnce, type Texture } from './device';
import type { Encounter, Drawing } from './encounter';
import { areaOf, type Look } from './look';
import { gridOf, QUAD, WHOLE } from './meshes';
import type { Draw } from './recorder';

const { bare, dives, ties, parts, seals, folds, weaves, inks, end } = LINK_TIME;
const TITLE = 'THREAD IN';
type Ink = readonly [red: number, green: number, blue: number];
const [INK, CINNABAR, PALE, FAINT]: readonly Ink[] = [[.078, .137, .247], [.78, .235, .165], [.90, .945, .975], [.36, .43, .54]];
/** Pieces across a sash and along it, fine enough for it to turn over without a kink in its stripes. */
const [ACROSS, ALONG] = [7, 150];
/** What the login takes until the title is gone, and what all of it does. */
const PIPELINES = ['bleach', 'capital', 'cord', 'warp', 'sash', 'cloth', 'knot', 'legend', 'seal', 'woven'] as const;

/** Whether the rift is in sight and near enough to be told from the wall. */
const isNear = (look: Look) => LINK.reach * 2 * look.view.scale > LINK.meantFrom * .7 && overlap(look.ground, LINK.body);

/** Half of what shows of the picture, in shares of its shorter side. */
const halvesOf = ({ width, height }: Look) => { const short = Math.min(width, height); return [width / short / 2, height / short / 2] as const; };

export function createLink({ mesh, quad, surroundings, show, blank, device }: Parameters<Encounter['mount']>[0], login: Pick<Login, 'legend' | 'stay' | 'beckoning'>): Drawing {
  const whole = mesh({ row: 'corner', data: WHOLE });
  const silk = mesh({ row: 'corner', data: gridOf(ACROSS, ALONG) }, { row: 'sash', data: sashes() });
  const knots = mesh({ row: 'corner', data: QUAD }, { row: 'knot' });
  const capitals = mesh({ row: 'corner', data: QUAD }, { row: 'capital' });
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
  function write(draw: Draw, text: string, [x, foot, high]: readonly number[], [loop, core]: readonly [readonly number[], readonly number[]], stands = 1) {
    const { letters, long } = setLine(text);
    const stream = Float32Array.from(letters.flatMap(({ capital, at }) => [x + (at - long / 2) * high, foot, high, CAPITALS.indexOf(capital), ...loop, ...core]));
    draw({ pipeline: 'capital', mesh: capitals, stream, numbers: { stands }, textures });
  }
  /** Says something in the reader's language, in the middle of a spot: in drawn letters where these can write it, and with the page's own otherwise. */
  function say(draw: Draw, said: Said, [x, y]: readonly [number, number], ink: Ink, { opacity = 1, stands = 1, within = 9 } = {}) {
    if (opacity <= 0 || !login.legend) return;
    const { size, drawn } = SAYS[said];
    const line = login.legend.lines.get(said);
    if (line !== undefined) {
      write(draw, line, [x, y - drawn * stands / 2, drawn], [[...ink, opacity], [...ink, opacity * .55]], stands);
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
    const reach = smooth(since / bare);
    const opens = Math.max(0, since - .8);
    draw({
      pipeline: 'bleach', mesh: whole, textures: { ...textures, scene },
      numbers: {
        source: [(east - width / 2) / short, (north - height / 2) / short], reach: [2.6 * reach, .3 + 1.5 * reach, .95 + 3 * reach],
        zoom: Math.exp(7.6 * Math.max(0, since - .62) ** 1.15), open: opens * opens * 15,
      },
    });
    const pulled = smooth(part(since, .64, dives + .1));
    const { long } = setLine(TITLE);
    const high = Math.min(.86, wide * 1.76) / long;
    if (since < dives + .2) thread(draw, 0, .0036, { trembles: since > dives ? .012 * Math.sin((since - dives) * 60) * Math.exp((dives - since) * 14) : 0 });
    if (pulled < 1) write(draw, TITLE, [0, THICK * high * (1.3 - pulled), high * (1 + .16 * pulled)], [[...INK, 1], [...CINNABAR, 1]], 1 - pulled);
    // What stands below the thread goes up into it.
    if (pulled < 1) say(draw, 'motto', [0, -.054 * (1 - pulled)], INK, { stands: 1 - pulled });
  }

  /** Between floor and roof of the warp, until the cloth fills the picture. */
  function dive(draw: Draw, since: number, away: number, rest: number) {
    const day = 1 - smooth(part(since, .95, 1.75));
    const gone = travelled(since);
    draw({ pipeline: 'warp', mesh: whole, numbers: { gone, away, day, pace: paceAt(since) }, textures });
    draw({ pipeline: 'cloth', mesh: whole, numbers: { away, rest, hem: 0, weft: 0 }, textures });
    thread(draw, 0, mix(.0017, .0045, smooth(part(since, 2.2, ties))));
    if (since < ties + .14) draw({ pipeline: 'sash', mesh: silk, numbers: { gone, away, day, left: part(since, 2.38, ties + .12), since }, textures });
  }

  /** Ring after ring of the roundel on the thread, and then the pass between its two halves. */
  function pass(draw: Draw, since: number, rest: number) {
    const { high, trembles } = hemAt(since);
    const glow = smooth(part(since, folds + .06, weaves));
    draw({ pipeline: 'cloth', mesh: whole, numbers: { away: rest, rest, hem: high, weft: 0 }, textures });
    if (since < parts) {
      const spoken = spokenAt(since);
      thread(draw, 0, .0045, { gap: .092 * smooth(part(since, ties, ties + .1)) * (1 - smooth(part(since, parts - .1, parts))) });
      if (spoken) say(draw, SENSES[spoken.sense].id, [0, 0], PALE, { opacity: spoken.shown });
    } else {
      const within = high - .012;
      say(draw, 'bound', [0, .158], FAINT, { within });
      say(draw, 'destination', [-.012, .042], INK, { within });
      say(draw, 'tongue', [-.088, -.1], FAINT, { within });
      say(draw, 'language', [.072, -.1], INK, { within });
      const struck = part(since, seals - .1, seals);
      if (struck > 0 && since < folds) draw({ pipeline: 'seal', mesh: quad, numbers: { seal: [.372, -.012, .05 * (1 + .9 * (1 - struck) ** 2), smooth(struck * 1.6)] }, textures });
      thread(draw, high, .0045, { trembles: -trembles, glow });
      thread(draw, -high, .0045, { trembles, glow });
    }
    const draws = 1 + .05 * (1 - smooth(part(since, ties, parts)));
    const rings = ringsAt(since).flatMap(({ tied, loosed, lit }, sense) => {
      const { radius, thick, strands, lobes, swing, dye } = SENSES[sense];
      return tied > 0 && loosed < 1 ? [0, 0, radius * draws, thick, strands, lobes, swing, Math.PI * (sense % 2), dye, 0, 0, lit, tied, loosed, 0, 0] : [];
    });
    const small = since > parts ? knotsAt(since).flatMap(({ at, tied, radius }, seat) => {
      const { sense, strands, lobes, swing } = KNOTS[seat];
      return tied > 0 && radius > .002 ? [at, -high, radius, radius * .15, strands, lobes, swing, Math.PI / 2, SENSES[sense].dye, 0, 0, 0, tied, 0, 0, 0] : [];
    }) : [];
    const stream = Float32Array.from([...rings, ...small]);
    if (stream.length) draw({ pipeline: 'knot', mesh: knots, stream, numbers: {}, textures });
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

  /** The world is woven from the white horizon outwards. */
  function arrival(draw: Draw, since: number, rest: number, now: number) {
    const gone = part(since, weaves, 6.62);
    const weft = smooth(gone) * .4 + gone * .6;
    if (weft < 1) draw({ pipeline: 'cloth', mesh: whole, numbers: { away: rest, rest, hem: 0, weft: Math.max(weft, 1e-4) }, textures });
    draw({
      pipeline: 'woven', mesh: whole, textures: { ...textures, scene, sea: show(SEA_PICTURE, now)?.texture ?? blank },
      numbers: { weft, ink: part(since, inks, end), lit: 1 - smooth(part(since, 6.5, 6.86)) },
    });
    const fades = 1 - smooth(part(since, weaves, weaves + .3));
    if (fades > 0) thread(draw, 0, .003 * fades, { glow: fades });
  }

  /** How far the rift has opened for the pointer, and whether it holds the reader. Both come and go within a moment. */
  let [gaze, held] = [0, 0];
  /** Pipelines the driver makes while the rift is near, one after the other, so that the title is there with the first frame. */
  let made = 0;
  const strand = mesh({ row: 'corner', data: gridOf(1, 40) });

  return {
    draws: PIPELINES,
    needs: ({ look }) => {
      if (made === PIPELINES.length || !isNear(look)) return undefined;
      if (device.ready(PIPELINES[made])) made += 1;
      return made < PIPELINES.length ? { pictures: [], prepare: PIPELINES[made] } : undefined;
    },
    paint(draw, { look, seconds, pointer, awake: { link: since } }) {
      if (since !== undefined && since > bare && since < weaves) return;
      const nearest = pointer ? Math.hypot(pointer[0] - LINK.rift[0], pointer[1] - LINK.rift[1]) : Infinity;
      const goes = 1 - Math.exp(-seconds * 5);
      gaze += (smooth(1 - (nearest - 40) / 170) - gaze) * goes;
      held += (Number(login.stay === 'held') - held) * goes;
      if (!overlap(look.ground, LINK.body)) return;
      draw({
        pipeline: 'hairline', mesh: quad, textures: { ...textures, scene },
        numbers: { area: areaOf(look, LINK.body), origin: look.on(LINK.rift), amount: 1, gaze: gaze < .002 ? 0 : gaze, held: held < .002 ? 0 : held },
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
      const rest = .5 / (halves[1] * 1.12);
      const away = clothAway(since, rest);
      if (since > dives && since < ties + .16) dive(draw, since, away, rest);
      if (since < dives + .5) entrance(draw, since, look, halves);
      else if (since >= weaves) arrival(draw, since, rest, now);
      else if (since >= ties) pass(draw, since, rest);
    },
  };
}
