import type { Point } from '@daoyuan/world-map/atlas';
import { EXPLOSION } from '../art/explosion';
import { CELS } from '../art/explosion-cels';
import { ACTS, blastAt, EXPLODES as T, HITS } from '../life/explosion';
import { celOf } from '../life/explosion-drawings';
import { CLEFT, GLINT, glintAt, heldAt, heldOn, HEELS, liesIn, scuffsAt, shownAt, swordAt, swordLies, tipOf, waitingAt, windAt } from '../life/explosion-girl';
import { CATCHES, lotusAt, PETAL, specksAt } from '../life/explosion-lotus';
import { circleAt } from '../life/explosion-spell';
import { createStrands, swayed, WORN } from '../life/explosion-strands';
import { clamp, mix, smooth } from '../math';
import type { Device, Texture } from './device';
import type { Look } from './look';
import { gridOf, QUAD, seedsOf } from './meshes';
import type { Palette } from './painter';
import type { Draw } from './recorder';

const { hair, sash, pouches, tassel } = WORN;
/** All that hangs on her, one after the other, and where each kind begins. */
const STRANDS = [...hair, ...sash, ...pouches, ...tassel];
const [SASH, POUCHES, TASSEL] = [hair.length, hair.length + sash.length, hair.length + sash.length + pouches.length];
/** Joints that a strand can have in its shader. */
const JOINTS = 12;
const [BLACK, RED] = [[.085, .080, .105], [.56, .145, .130]];
const LEATHER = [[.54, .36, .21], [.44, .25, .20], [.60, .45, .26]];
/** A lock and an end of the sash: how wide they are at the root, after that, and at their end as a share of it. */
const [LOCK, END, TUFT] = [[.042, .145, .5], [.05, .085, .9], [.03, .05, .7]];
/** The way from her to the fire, and how much of its light still gets there. */
const [east, north] = EXPLOSION.feet;
const TOWARDS: Point = [.83, .56];
const ARRIVES = .30;
/** The light of the burning script and of the circle on whoever stands there, and where that comes from. */
const [GLOW, BELOW]: [readonly number[], Point] = [[.62, .17, .10], [.30, -.95]];
/** Along which line she lies, from her first spot. */
const LYING = [-.40, .02, -2.40, .24];

/** 苏灿灿 on the ridge, her sword, what hangs on her, the stone at her feet and the flower that catches her. All of it is told in 亿里 from where she stands. */
export function createRidge({ mesh, quad, surroundings: { grainMap } }: Palette & Readonly<{ device: Pick<Device, 'mesh'> }>, still: boolean) {
  const petals = mesh({ row: 'corner', data: gridOf(30, 14) }, { row: 'petal' });
  const ribbon = mesh({ row: 'corner', data: gridOf(36, 1) });
  const embers = mesh({ row: 'corner', data: QUAD }, seedsOf(70, 47));
  const strands = createStrands(STRANDS, heldAt, windAt);
  const textures = { grainMap };
  /** Since when a pointer has been on her. */
  let pointed: number | undefined;

  /** What comes and goes around her in the scene, at a moment of it: the circle under her feet, the flower in the two parts between which she lies, and the dust that her sword raises. */
  function around(draw: Draw, look: Look, since: number, air: readonly number[], amount: number) {
    const { scale } = look;
    const at = ([x, y]: Point) => look.on([east + x, north + y]);
    const flower = lotusAt(since);
    const petalsOf = ({ at: foot, petals: rows, grown, squash, bears }: NonNullable<typeof flower>, from: number, to?: number) => {
      const rests = LYING.map((value, index) => value - foot[index % 2]);
      draw({ pipeline: 'lotus', mesh: petals, stream: rows.subarray(from * PETAL, to && to * PETAL), textures, numbers: { origin: at(foot), size: scale * grown, squash, glow: 1, rests, bears, air, amount: clamp(grown * 3) } });
    };
    const heartOf = ({ at: foot, grown, squash, bears, open }: NonNullable<typeof flower>, heart: 0 | 1) => {
      const rests = LYING.map((value, index) => value - foot[index % 2]);
      draw({ pipeline: 'heart', mesh: quad, textures, numbers: { origin: at(foot), size: scale * grown, heart, squash, glow: 1, rests, bears, amount: clamp(open) } });
    };
    return {
      below() {
        const circle = circleAt(since);
        if (circle) draw({ pipeline: 'seal', mesh: quad, textures, numbers: { origin: at([0, 0]), ...circle, half_: 0, tall: .16, ground_: 1 } });
        if (!flower) return;
        heartOf(flower, 0);
        petalsOf(flower, 0, flower.front);
        heartOf(flower, 1);
      },
      before() { if (flower) petalsOf(flower, flower.front); },
      dust() { for (const { at: spot, ...puff } of scuffsAt(since)) draw({ pipeline: 'scuff', mesh: quad, textures, numbers: { origin: at(spot), size: scale, ...puff, air, amount } }); },
    };
  }

  return {
    around,
    /** Where the tip of her sword is on the canvas. */
    tip: (look: Look, since: number): Point => { const [x, y] = tipOf(swordAt(since)); return look.on([east + x, north + y]); },
    /** `sheets` are her drawings, for a quiet map and for the scene, `gaze` how much a pointer on her counts, from 0 to 1. */
    paint(draw: Draw, look: Look, clock: number, since: number | undefined, sheets: Readonly<{ waits: Texture; acts?: Texture }>, gaze: number, amount: number) {
      const { scale } = look;
      const time = since ?? 0;
      const at = ([x, y]: Point) => look.on([east + x, north + y]);
      const { around: [dusk], glare } = blastAt(since);
      const burns = clamp((time - T.lit + .55) / .55) * (1 - smooth((time - T.swings - .2) / .5));
      const air = [...glare.map((part, hue) => part * ARRIVES + GLOW[hue] * burns * dusk), dusk];

      const comes = since === undefined ? undefined : around(draw, look, since, air, amount);
      comes?.below();

      if (gaze <= 0 || since !== undefined || still) pointed = undefined;
      else pointed ??= clock;
      const drawing = still ? waitingAt(.2) : waitingAt(clock, pointed === undefined ? undefined : clock - pointed);
      const shown = since === undefined ? { drawing, x: 0, y: 0, turn: 0, down: false } : shownAt(since);
      const cel = celOf(shown.drawing);
      const picture = cel.quiet ? sheets.waits : sheets.acts;
      const sword = swordAt(time);
      const toward = TOWARDS.map((part, axis) => mix(part, BELOW[axis], burns));
      const figure = (only: 0 | 1) => {
        if (!picture) return;
        const [first = [9e3, 9e3], second = first] = cel.hands.map(([x, y]) => [x * CELS.fine, y * CELS.fine]);
        draw({
          pipeline: 'figure', mesh: quad, textures: { picture },
          numbers: {
            origin: at([shown.x, shown.y]), unit: scale / CELS.fine, sheet: cel.quiet ? CELS.rest : CELS.acts, box: cel.box, foot: cel.foot, heels: HEELS * CELS.fine, turn: [Math.cos(shown.turn), Math.sin(shown.turn)],
            hands: [...first, ...second], only, shade: shown.down ? 0 : clamp(1 - Math.abs(shown.turn) * 1.6) * clamp(1 - shown.y * 6), air, amount,
            // Turned about her heels, she has the light from another side.
            toward: [toward[0] * Math.cos(shown.turn) + toward[1] * Math.sin(shown.turn), toward[1] * Math.cos(shown.turn) - toward[0] * Math.sin(shown.turn)],
          },
        });
      };

      // While nobody has touched her only a breeze moves what hangs on her, and that goes over into the rest.
      const breeze = still ? 0 : since === undefined ? 1 : 1 - smooth(since / .45) + smooth((since - T.sleeps + 1) / .9);
      const hanging = strands.at(time).map((joints, index) => {
        const moved = breeze > 0 ? swayed(joints, clock, index, STRANDS[index].light, breeze) : joints;
        // It is held where that is in the drawing that one sees just now, and hangs from there. What has fallen behind catches up along its way.
        const { at: [x, y] } = heldOn(index, shown, cel, sword);
        const [u, v] = joints;
        const last = joints.length / 2 - 1;
        return moved.map((value, number) => value + (number % 2 ? y - v : x - u) * (since === undefined ? 1 : 1 - Math.floor(number / 2) / last));
      });
      const blows = clamp(-windAt(time)[0] / 22, .12);
      const strand = (index: number, wide: readonly number[], hue: readonly number[], cloth: number, folds = 0) => {
        const joints = new Float32Array(JOINTS * 2);
        joints.set(hanging[index]);
        draw({ pipeline: 'strand', mesh: ribbon, textures, numbers: { origin: at([0, 0]), size: scale, count: hanging[index].length / 2, joints, wide, hue, cloth, folds, luck: index * .137, blows, air, amount } });
      };
      const armed = () => {
        // Under a pointer the first runes wake, and nothing else moves.
        const lit = Math.max(.24 * gaze, clamp((time - T.lit + .55) / .55) * (1 - smooth((time - ACTS.salutes) / 2)));
        strand(TASSEL, TUFT, RED, 1);
        draw({
          pipeline: 'blade', mesh: quad, textures,
          numbers: { origin: at(sword.grip), way: [Math.cos(sword.turn), Math.sin(sword.turn)], size: scale, turn: 1, lit, burn: clamp((time - T.lit) / .1) * clamp((T.swings + .5 - time) / .3) * (1 - smooth(sword.sunk / .3)), sunk: sword.sunk, air, amount },
        });
      };

      const cleft = (near: 0 | 1) => { draw({ pipeline: 'cleft', mesh: quad, textures, numbers: { origin: at(CLEFT), size: scale, near, air, amount } }); };
      cleft(0);
      if (sword.behind) armed();
      // From when she has fallen into the flower until she stands, the ends of her sash hang over the petals before her. So long they are loose and run out thin, and as long as she lies there her hair gathers to a tip.
      const laps = time > CATCHES + .28 && time < ACTS.rises + 1.3;
      const loose = smooth((time - CATCHES) / .2) * (1 - smooth((time - ACTS.rises - 1.3) / .7));
      const lying = liesIn(shown, cel);
      for (let lock = SASH - 1; lock >= 0; lock--) strand(lock, [LOCK[0], LOCK[1] - .02 * lock, mix(LOCK[2], .12, lying)], BLACK, 0);
      const sashes = () => { for (let end = POUCHES - 1; end >= SASH; end--) strand(end, [END[0], END[1], mix(END[2], .16, loose)], RED, 1, .85 * loose); };
      figure(0);
      if (!laps) sashes();
      for (const [index, hue] of LEATHER.entries()) {
        const [x, y, u, v] = hanging[POUCHES + index].subarray(2);
        draw({ pipeline: 'pouch', mesh: quad, textures, numbers: { origin: at([u, v]), down: [u - x, v - y], size: scale * (.105 - .008 * index), luck: .2 + .31 * index, hue, shines: index === 1 ? .5 : 0, air, amount } });
      }
      // The sword lies on the petals before her, but as long as it stands or she holds it, it is under her fingers.
      const lies = swordLies(time);
      if (!sword.behind && !lies) armed();
      cleft(1);
      if (cel.hands.length > 0 && !lies) figure(1);
      comes?.before();
      if (laps) sashes();
      if (lies) armed();
      comes?.dust();
      const specks = specksAt(time);
      if (specks) draw({ pipeline: 'ember', mesh: embers, textures: {}, numbers: { origin: at(specks.at), age: specks.age, until: specks.until, lives: specks.lives, spread: [specks.wide, .30], lift: .95, falls: .22, wind: [-.30, .06], size: .021, cool: 1, amount } });
      // What the wave has brought along drifts by, long after that.
      const brought = time - HITS + .2;
      if (brought > 0 && brought < 11) draw({ pipeline: 'ember', mesh: embers, textures: {}, numbers: { origin: at([4.5, 2.6]), age: brought, until: 6.5, lives: 4.2, spread: [6.5, .2], lift: .5, falls: .20, wind: [-2.4, .1], size: .034, cool: 0, amount } });
      const { wide, shine } = still ? { wide: .6, shine: .5 } : glintAt(clock, since, gaze);
      draw({ pipeline: 'glint', mesh: quad, textures: {}, numbers: { origin: at(GLINT), size: scale, wide, shine, amount } });
    },
  };
}
