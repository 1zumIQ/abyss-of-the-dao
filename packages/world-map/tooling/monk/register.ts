/** Compare a new painting of the gate with the guide. Each region gives an independent estimate of the
 * centre and size to use on the map. A stair that agrees with the trunks need not agree with the kerbs. */
import path from 'node:path';
import { WONDERS } from '@daoyuan/world-map/ui/tooling';
import sharp from 'sharp';

const folder = path.resolve(import.meta.dirname, '../originals/monk');
const grey = (file: string) => sharp(file).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
const guide = await grey(path.join(folder, 'before/gate.webp'));
const painting = await grey(process.argv[2] ?? path.join(folder, 'gate.webp'));
const { width, height } = guide.info;
const [west, south, east, north] = WONDERS.monk.gate;
const across = (east - west) / width, down = (north - south) / height;

function compare(name: string, left: number, top: number, right: number, bottom: number) {
  // Limit the weight of new details like the joints of the paving. The registration follows the larger shapes.
  function error([sx, sy, dx, dy]: number[]) {
    let squares = 0;
    for (let y = top; y < bottom; y += 4) {
      const row = Math.round(sy * y + dy) * painting.info.width;
      for (let x = left; x < right; x += 4) {
        const delta = painting.data[row + Math.round(sx * x + dx)] - guide.data[width * y + x];
        squares += Math.min(delta * delta, 2500);
      }
    }
    return Math.sqrt(squares * 16 / ((right - left) * (bottom - top)));
  }
  let best = [painting.info.width / width, painting.info.height / height, 0, 0];
  let score = error(best);
  for (const step of [4, 2, 1, .5, .25]) {
    for (let pass = 0; pass < 3; pass++) for (const axis of [2, 3, 0, 1]) {
      const stride = step / ([width, height][axis] ?? 1);
      for (const sign of [1, -1]) for (let n = 0; n < 8; n++) {
        const candidate = best.slice();
        candidate[axis] += stride * sign;
        const value = error(candidate);
        if (value < score) {
          best = candidate;
          score = value;
        } else break;
      }
    }
  }
  const [sx, sy, dx, dy] = best;
  const e = west + (painting.info.width / 2 - dx) * across / sx;
  const n = north - (painting.info.height / 2 - dy) * down / sy;
  const w = painting.info.width * across / sx, h = painting.info.height * down / sy;
  const pair = (a: number, b: number) => [a.toFixed(2), b.toFixed(2)].join(', ');
  console.log(`${name}  centre (${pair(e, n)})  size (${pair(w, h)})  error ${score.toFixed(2)}`);
}

compare('Whole view', 30, 25, 1330, 870);
compare('Centre', 200, 70, 1170, 735);
compare('Kerbs', 90, 350, 1250, 620);
compare('Stair', 195, 80, 602, 380);
compare('Trees', 505, 68, 1280, 413);
