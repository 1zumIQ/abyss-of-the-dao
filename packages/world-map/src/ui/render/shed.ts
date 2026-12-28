import type { Point } from '@daoyuan/world-map/atlas';
import { overlap } from '../art/ground';
import { SHED_PICTURES } from '../art/pictures';
import { bank, BANK_SCALE, pool, SHED } from '../art/shed';
import type { Piece } from '../life/movement';
import { afloat, castAt, grassAt, scrapAt, snakeAt, springAt, type Snake } from '../life/shed';
import { mix, smooth } from '../math';
import { fitted } from './contents';
import type { Mesh, Texture } from './device';
import { createEased, EASE } from './eased';
import type { Drawing } from './encounter';
import { areaOf, latest, type Look } from './look';
import { gridOf } from './meshes';
import type { Palette } from './painter';
import { paintOpacity } from './pictures';
import { lengthOf } from './pipelines';

const { action, bank: stillLife } = SHED_PICTURES;
const CLOSE = { pictures: [action, stillLife], waits: true } as const;
const { bank: grass, action: snake, bounds, meantFrom, lip, hinge, paving } = SHED;
const stride = lengthOf('fold');
type Cell = Piece['sheet'];
type Section = Readonly<{ x: number; y: number; u: number; v: number; height: number; opacity: number }>;

/** Each pair of sections carries a narrow strip of the drawing, subdivided across its width at the tight turns. */
function strip(look: Look, spot: typeof bank, sheet: typeof grass | typeof snake, [x, y, w, h]: Cell, steps: number,
  point: (s: number, i: number) => Section) {
  const rows = new Float32Array(steps * stride);
  let a = point(0, 0);
  let start = [...look.on(spot(a.x, a.y)), ...look.on(spot(a.u, a.v))];
  for (let i = 1; i <= steps; i++) {
    const b = point(i / steps, i);
    const end = [...look.on(spot(b.x, b.y)), ...look.on(spot(b.u, b.v))];
    const left = (x + w * (i - 1) / steps) / sheet.width;
    const right = (x + w * i / steps) / sheet.width;
    rows.set([...start, ...end, left, y / sheet.height, right, (y + h) / sheet.height, a.height, a.opacity, b.height, b.opacity], (i - 1) * stride);
    a = b;
    start = end;
  }
  return rows;
}

function seam(look: Look, sheet: typeof grass | typeof snake, cell: Cell, steps: number, at: (s: number) => Omit<Section, 'u' | 'v'> & { width: number }) {
  const knots = Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
  return strip(look, bank, sheet, cell, steps, (_, i) => {
    const { x, y, width, height, opacity } = knots[i];
    const before = knots[Math.max(0, i - 1)];
    const after = knots[Math.min(steps, i + 1)];
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const half = width * .5 / Math.max(.01, Math.hypot(dx, dy));
    return { x: x + dy * half, y: y - dx * half, u: x - dy * half, v: y + dx * half, height, opacity };
  });
}

const emerging = (x: number) => smooth((x - 365) / 44);

/** Withdrawing follows the crack in the rock. The jaws turn about the hinge, the lip and the pinched skin travel together. */
function visitor(look: Look, pose: Snake, since: number) {
  const { x, y, lift, pitch, tongue, gape } = pose;
  const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
  const size = .36;
  const turn = (u: number, v: number): Point => [
    x + size * (cos * (u - lip[0]) - sin * (v - lip[1])), y + size * (sin * (u - lip[0]) + cos * (v - lip[1])),
  ];
  const face = (cell: Cell, joint = 0) => strip(look, bank, snake, cell, 10, (s) => {
    const u = cell[2] * s - hinge[0];
    const edge = (v: number) => turn(hinge[0] + u * Math.cos(joint) - v * Math.sin(joint), hinge[1] + u * Math.sin(joint) + v * Math.cos(joint));
    const [a, b] = edge(-hinge[1]);
    const [c, d] = edge(cell[3] - hinge[1]);
    return { x: a, y: b, u: c, v: d, height: lift / BANK_SCALE, opacity: emerging((a + c) / 2) * smooth((s - .08) / .24) };
  });
  const [to, top] = turn(124, 86);
  const neck = seam(look, snake, snake.neck, 34, (s) => {
    const u = to - 266 * (1 - s);
    const up = smooth((u - 375) / Math.max(56, to - 407));
    const bend = Math.sin((u - 393) * .034 + since * 1.85) * 22 * smooth((to - u - 31) / 65) * smooth((u - 387) / 57);
    const v = mix(470, top + (u - to) * sin, up) + bend;
    return { x: u, y: v, width: 47 - 3 * up, height: up * lift / BANK_SCALE, opacity: emerging(u) * smooth((1 - s) / .067) };
  });
  const tip = tongue ? strip(look, bank, snake, snake.tongue, 8, (s) => {
    const flick = s * s * 18 * Math.sin(since * 44);
    const [x, y] = turn(257 + s * 195 * tongue, 74 + flick);
    const [u, v] = turn(257 + s * 195 * tongue, 140 + flick);
    return { x, y, u, v, height: 0, opacity: tongue };
  }) : undefined;
  return { neck, head: face(snake.head), jaw: face(snake.jaw, gape), tip };
}

function scrapIn(look: Look, since: number) {
  const pose = snakeAt(since);
  if (!pose) return undefined;
  const wisp = seam(look, grass, grass.wisp, 52, (s) => {
    const { x, y, width, height } = scrapAt(s, pose);
    return { x, y, width, height: height / BANK_SCALE, opacity: emerging(x) };
  });
  return { pose, wisp };
}

export function createShed({ mesh, quad, show, surroundings }: Palette, still: boolean): Drawing {
  let silk: Mesh | undefined;
  const attention = createEased();
  const resting = latest((look: Look) => scrapIn(look, -1));
  const onShore = latest((look: Look) => {
    const size = look.view.scale * (bounds[2] - bounds[0]);
    const near = smooth((size - meantFrom * .52) / (meantFrom * .48));
    return near && overlap(look.ground, SHED.shore) ? { picture: fitted(stillLife, look.scale, 2), near } : undefined;
  });
  return {
    draws: ['shed', 'spring'],
    asleep(look) {
      const shore = onShore(look);
      return shore ? [shore.picture] : [];
    },
    needs({ look, awake: { shed: since } }, stays) {
      if ((since === undefined && !stays) || !overlap(look.ground, SHED.water)) return undefined;
      return CLOSE;
    },
    paint(draw, { look, now, pointed, awake: { shed: since = -1 } }) {
      const shore = onShore(look);
      if (!shore && (since < 0 || !overlap(look.ground, SHED.water))) return;
      const folds = silk ??= mesh({ row: 'corner', data: gridOf(1, 5) }, { row: 'fold' });
      const cloth = (picture: Texture, stream: Float32Array, opacity: number, shadow = 0, glint = 0, water = 0) => {
        draw({ pipeline: 'shed', mesh: folds, stream, numbers: { water, shadow, glint, opacity }, textures: { ...surroundings, picture } });
      };
      const near = smooth((look.view.scale - .9) / 1.35);
      const wave = springAt(since);
      if (wave && near) {
        const { bounds, age, calm } = wave;
        draw({ pipeline: 'spring', mesh: quad, textures: surroundings, numbers: { area: areaOf(look, bounds), age, calm, amount: near } });
      }
      const live = since >= 0 ? show(action, now)?.texture : undefined;
      if (live && near && afloat(since)) {
        const empty = strip(look, pool, snake, snake.cast, 142, (s) => {
          const { x, y, u, v, high } = castAt(s, since);
          return { x, y, u, v, height: high, opacity: 1 };
        });
        cloth(live, empty, near, 1, 0, 1);
        cloth(live, empty, near, 0, 0, 1);
      }
      if (!shore) return;
      const base = show(stillLife, now);
      if (!base) return;
      const visible = shore.near * paintOpacity(now - base.since);
      const gaze = still ? 0 : attention(Number(pointed === 'shed'), now, [380, EASE.soft]);
      const stir = grassAt(since);
      const leaves = (cell: Cell, bend: number) => strip(look, bank, grass, cell, 1, (s) => ({
        x: 244 + s * 247 + bend * stir, y: 367, u: 244 + s * 247, v: 521, height: 0, opacity: 1,
      }));
      const close = smooth((look.scale - 10) / 13);
      if (close) {
        const stone = strip(look, bank, grass, grass.stone, 1, (s) => ({
          x: paving[0] + s * grass.stone[2], y: paving[1], u: paving[0] + s * grass.stone[2], v: paving[1] + grass.stone[3], height: 0, opacity: 1,
        }));
        cloth(base.texture, stone, visible * close);
      }
      cloth(base.texture, leaves(grass.behind, -14), visible);
      const scrap = since < 0 ? resting(look) : scrapIn(look, since);
      if (scrap) {
        const { pose, wisp } = scrap;
        const skin = visible * pose.light;
        cloth(base.texture, wisp, skin, 1);
        const animal = live && pose.x > 350 ? visitor(look, pose, since) : undefined;
        if (animal && live) {
          cloth(live, animal.neck, visible, 1);
          cloth(live, animal.head, visible, 1);
          cloth(live, animal.neck, visible);
          cloth(live, animal.jaw, visible);
          if (animal.tip) cloth(live, animal.tip, visible);
        }
        cloth(base.texture, wisp, skin, 0, gaze);
        if (animal && live) cloth(live, animal.head, visible);
      }
      cloth(base.texture, leaves(grass.before, 24), visible);
    },
  };
}
