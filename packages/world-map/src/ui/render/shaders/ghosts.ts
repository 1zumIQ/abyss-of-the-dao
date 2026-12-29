import { GHOST_SHEET } from '../../art/ghosts';
import { float, LUMA } from './numbers';
import type { Stages } from './source';
import { COURSE } from './water';

/** The two poses on either side of a step, with room below the hem for a broken reflection. */
const GHOSTS = `
const FOOT = ${float(GHOST_SHEET.foot / GHOST_SHEET.cell)};
const GRID = vec2f(${float(GHOST_SHEET.steps)}, ${float(GHOST_SHEET.rows.length)});
struct Between {
  @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) cells: vec3f,
  @location(2) @interpolate(flat) weights: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) spot: vec4f, @location(2) pose: vec2f) -> Between {
  let at = corner * vec2f(1., 1.46);
  let here = wrapped(floor(pose.y), GRID.x);
  let cells = vec3f(here, wrapped(here + 1., GRID.x), pose.x);
  return Between(clip(spot.xy + (at - vec2f(.5, FOOT)) * vec2f(spot.z, -spot.z)), at, cells, vec2f(fract(pose.y), spot.w * its.opacity));
}`;

const SHROUD = `
${LUMA}
${COURSE}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let depth = in.at.y - FOOT;
  let pixel = pixelOf(in.position);
  let ground = (pixel - frame.pixels * .5) * frame.camera.z + frame.camera.xy;
  let smoke = textureSample(grainMap, tiled, in.at * vec2f(2.2, 1.3) + ground * .026 + vec2f(.04, .18) * frame.time);
  var p = in.at;
  var light = 1.;
  if (depth > 0.) {
    // A walker stepping up against the cliff casts no reflection on the rock.
    let water = course(textureSampleLevel(motion, clamped, pixel / frame.pixels, 0.)).w;
    let n = textureSampleLevel(grainMap, tiled, ground * vec2f(.05, .49) + frame.time * vec2f(.07, -.09), 0.);
    p.y = FOOT - depth * 1.5;
    p.x += (n.r - .5) * .14;
    light = water * (.045 + n.g * .36) * (1. - smoothstep(.22, .54, depth));
  }
  // Sharp at the face, soft and threadbare towards the foot, like the souls in the stream.
  let gauze = smoothstep(.28, FOOT, p.y);
  p += (smoke.rg - .5) * vec2f(.016 + .083 * gauze, .012 + gauze * .032);
  let a = textureSample(picture, clamped, (in.cells.xz + p) / GRID);
  let b = textureSample(picture, clamped, (in.cells.yz + p) / GRID);
  let colour = mix(a, b, smoothstep(.34, .66, in.weights.x));
  let edge = (1. - smoothstep(.4, .5, abs(p.x - .5))) * smoothstep(0., .04, p.y);
  let ink = mix(vec3f(dot(colour.rgb, LUMA)) * vec3f(.95, 1.03, .97), colour.rgb, .75);
  let body = vec4f(ink, colour.a * .88) * (.95 + (smoke.b - .5) * (.23 + .72 * gauze));
  return body * (light * edge * in.weights.y);
}`;

export const STAGES = {
  ghosts: [GHOSTS, SHROUD],
} satisfies Stages;
