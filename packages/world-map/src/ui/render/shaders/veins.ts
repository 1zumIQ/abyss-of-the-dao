import { VEIN_PASSES, VEIN_WALLS } from '../../art/veins';
import { VEIN_TIME } from '../../life/veins';
import { constants, float, LUMA } from './numbers';

/** Beneath 神都洛阳. The strokes stay with the rock. Only their light runs, in the order painted into blue. */
export const VEINS = `
${constants(VEIN_TIME)}
const WALLS = ${float(VEIN_WALLS)};
${LUMA}
fn bell(x: f32) -> f32 { return exp(-x * x); }

// One cropped pass, with the light tapering to either side of its crest.
fn glimmer(p: vec2f, along: f32) -> f32 {
  let size = select(vec3f(34., 111., 2.7), vec3f(31., 106., 2.8), its.row > 0.);
  let mask = 1. - smoothstep(size.x, size.y, length(p * vec2f(1., size.z)));
  let hint = .17 * sin(3.14159 * its.hint) * bell((along - .53 - .37 * its.hint) / .054);
  let run = wrapped(frame.time * .23 - along, 1.);
  let trace = .18 + .48 * bell((run - .48) / .061);
  return mix(hint, trace, its.gaze) * mask * (1. - smoothstep(.76, .88, along));
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.since;
  let uv = pixelOf(in.position) / frame.pixels;
  let rows = select(1., ${float(VEIN_PASSES.length)}, t < 0.);
  let fine = log2(f32(textureDimensions(picture).y) * frame.grain.y / (-its.area.w * rows));
  let map = apart(picture, vec2f(in.at.x, (in.at.y + its.row) / rows), fine);
  let gold = max(vec2f(0.), map.rg - .014);
  let size = abs(its.area.zw) / frame.scale;
  let along = map.b;
  var shine = 0.;
  if (t < 0.) {
    shine = glimmer((in.at - .5) * size, along);
    if (shine <= .001) { return vec4f(0.); }
  }

  let paint = textureSampleLevel(scene, clamped, uv, 0.).rgb;
  let rock = dot(paint, LUMA);
  let ridge = smoothstep(.23, .64, rock);
  let water = 1. - smoothstep(.35, .48, textureSampleLevel(motion, clamped, uv, 0.).b);
  let exposed = (.71 + .38 * ridge) * (1. - .88 * water);
  var stone = vec4f(0.);
  var shade = 0.;
  var light = vec3f(0.);
  if (t >= 0.) {
    // East and down in 亿里 from the foot of the palace stair.
    let p = (in.at - vec2f(.495, .48667)) * size;
    let grain = textureSample(grainMap, tiled, p * .0047);
    let edge = length(2. * (in.at - .5)) + .13 * grain.g;
    let linger = 1. - smoothstep(SINK, CLEAR, t);
    let dusk = smoothstep(0., DARK, t) * linger;
    shade = .34 * dusk * (1. - smoothstep(.56, 1., edge));

    // The current passes under the walls and slows on its last turn into the palace.
    let inside = smoothstep(WALLS, .996, along);
    let reach = mix(RISE, GATES, min(1., along / WALLS)) + inside * (BEAT - GATES);
    let age = t - reach + (grain.r - .5) * .23;
    let sink = smoothstep(0., 1.4, t - SINK - along * (CLEAR - SINK - 1.4));
    let awake = smoothstep(-.36, .37, age) * (1. - sink);
    // The shadow and brow of each dragon are facets of the ridge. Let the light find them in the rock.
    const STONE_SHARE = .5;
    let face = (in.at - .5) / STONE_SHARE + .5;
    let relief = its.arrival * smoothstep(-.67, .28, age) * (1. - sink) * (1. - water);
    if (relief > 0. && all(face > vec2f(0.)) && all(face < vec2f(1.))) {
      let level = log2(f32(textureDimensions(home).y) * frame.grain.y / (-its.area.w * STONE_SHARE));
      stone = textureSampleLevel(home, clamped, face, level) * relief;
    }
    let eddy = textureSample(grainMap, tiled, vec2f(along * 1.46 - t * .25, grain.r * .4 + t * .033));
    let rush = bell((age - .18) / .31) + .76 * bell((age - 1.57) / .34);
    let buried = smoothstep(.883, .932, along) * smoothstep(BEAT, LIT + .36, t);
    shine = awake * (.53 + .47 * eddy.r + .53 * rush) * (1. + .52 * inside) * (1. - buried);

    // The ground draws in once. A broad crest carries the light back over the folds of the land.
    let radius = length(p * vec2f(1., 1.52));
    let pulse = t - BEAT;
    let gather = smoothstep(GATES, BEAT, t) * (1. - smoothstep(0., 1., pulse));
    let beat = bell((pulse - .13) / .28);
    let delay = pulse - (radius + (grain.a - .5) * 32.) / 348.;
    let wave = bell(delay / .163) * smoothstep(0., .18, pulse) * (1. - smoothstep(65., 475., radius));
    shade += .11 * gather * bell(radius / 221.);
    shine *= 1. + .46 * wave;
    light += vec3f(1., .64, .28) * (wave * (.068 + .27 * ridge) + beat * .22 * bell(radius / 109.));
    light += vec3f(1., .8, .44) * (.14 * gather + .24 * beat) * bell(radius / 29.) * (.6 + .4 * ridge);

    // Extinguish the actual windows, from the outer wards to the throne. All come back on the same beat.
    let wards = max(1. - smoothstep(95., 128., radius), bell(p.x / 19.) * bell((p.y + 70.) / 39.));
    if (wards > .001) {
      let lamps = textureSampleLevel(things, clamped, uv, 0.).g;
      let warm = smoothstep(.034, .17, paint.r - paint.b) * smoothstep(.38, .78, paint.r);
      let lit = max(smoothstep(.012, .49, lamps), warm * smoothstep(-86., -21., p.y));
      let order = clamp(.68 - radius / 170. + p.x / 390. + .24 * grain.b, 0., 1.);
      let out = smoothstep(0., .24, t - mix(DUSK, DARK - .24, order));
      let rekindled = smoothstep(LIT, LIT + .17, t);
      let night = wards * out * (1. - rekindled);
      shade += (1. - shade) * night * (.20 + .64 * lit);
      let fires = .82 * (1. - out) * smoothstep(0., DUSK, t) + rekindled * (1. + .86 * bell((t - LIT - .23) / .36));
      let after = linger * wards;
      light += after * (vec3f(1., .59, .17) * fires * (.46 * lit + 1.1 * lamps) + vec3f(.16, .075, .016) * rekindled * (.4 + ridge));
    }
  }
  let ink = gold.r * exposed * shine;
  let glow = gold.g * shine;
  let ore = 1. - exp(-ink * vec3f(1.48, .93, .36) - glow * vec3f(.53, .30, .089));
  light += its.opacity * ore * (1. - .5 * paint);
  let night = vec4f(.018, .046, .085, 1.) * shade;
  return night + stone * (1. - shade) + vec4f(light, 0.);
}`;
