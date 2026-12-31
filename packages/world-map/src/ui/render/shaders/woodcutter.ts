import { BRUSH } from './brush';
import type { Stages } from './source';

/** Traced from the ford: the blade across the heap, the lip of the ravine and the swords on the near bank. */
const WOODCUTTER = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  let x = p.x;
  let y = p.y;
  var cover = its.amount;
  if (its.behind > .5 && x < 0.) {
    if (x < -23.) {
      cover *= smoothstep(-.09, .09, y - 33.9 + .78 * (x + 27.));
    }
    let lip = 20.52 + .318 * x;
    cover *= smoothstep(-.1, .08, y - lip);
    // The leaning stump at the rim.
    let stump = abs(x + 12.3 - .23 * (y - 16.6));
    cover *= max(smoothstep(.31, .49, stump), smoothstep(23.1, 23.39, y));
  }
  if (y < 12.) {
    let stone = length((p - vec2f(-7.12, -.82)) * vec2f(.82, 1.));
    let blade = abs(x + 17.44 - .057 * (y - 1.));
    let hilt = abs(y - 4.54 + .23 * (x + 17.26));
    let iron = min(blade - select(.16, .28, y < 4.7), max(hilt - .1, blade - 1.01));
    cover *= smoothstep(.76, .93, stone) * max(smoothstep(-.035, .094, iron), smoothstep(7.18, 7.43, y));
    let broken = abs(x + 21.95 - .063 * (y - 3.));
    cover *= max(smoothstep(.13, .25, broken), smoothstep(9., 9.25, y));
  }
  // On the last bend he passes the nicked sword, then threads his way behind the much larger pair.
  if (x < -29.) {
    let nick = abs(x + 31.03 - .08 * (7. - y));
    cover *= max(smoothstep(.13, .26, nick), smoothstep(8.77, 9.26, y));
    let steel = abs(x + 34.91 + .19 * (y - 12.));
    cover *= max(smoothstep(.76, .98, steel), smoothstep(11.94, 11.36, y));
    let barrier = -37.04 - .29 * (y - 12.) - 1.54 * smoothstep(12., 10., y);
    cover *= smoothstep(barrier - .13, barrier + .12, x);
  }
  // Leave broken edges on the bark and cloth, in the coordinates of each stroke.
  let fibre = textureSampleLevel(grainMap, tiled, in.along.xy / frame.scale * vec2f(.76, 1.83) + in.colour.gb, 0.).rgb - .5;
  var mark = in;
  let long = smoothstep(.75, 2., in.along.z / frame.scale);
  mark.along.y += fibre.r * mix(.101, .029, long) * frame.scale;
  mark.along *= 1.28;
  mark.sizes = vec4f(in.sizes.xyz * 1.28, in.sizes.w);
  let ink = pigment(mark);
  let mist = smoothstep(12., 31., x);
  let shade = smoothstep(18., 38., -x) * smoothstep(18., 10., y);
  let haze = textureSampleLevel(scene, clamped, pixel / frame.pixels, 4.).rgb;
  let paint = ink.rgb * (1. + fibre.g * .27 + fibre.b * .1);
  let cool = mix(paint, vec3f(.24, .29, .34) * ink.a, shade * .45);
  let colour = mix(cool, haze * ink.a, .116 + .6 * mist + .2 * shade);
  return vec4f(colour, ink.a) * cover;
}`;

export const STAGES = {
  woodcutter: [BRUSH, WOODCUTTER],
} satisfies Stages;
