import { HUNDRED as tower } from '../../art/hundred';
import { HUNDRED_TIME } from '../../life/hundred';
import { BELL, constants, float } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** A little night in the snow. Coordinates in the study run down to the tip of the old needle. */
const HUNDRED = `
${constants(HUNDRED_TIME)}
${BELL}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.since;
  let pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  let ground = textureSampleLevel(scene, clamped, pixel / frame.pixels, 0.).rgb;
  let grain = textureSample(grainMap, tiled, p * vec2f(.028, .086) - vec2f(.013, .004) * t).rgb - .5;
  let cold = smoothstep(.08, 1.95, t) * (1. - smoothstep(EAVES, END - .1, t));
  let bank = vec2f(p.x, p.y - 7. - .19 * p.x);
  let radius = length(bank / vec2f(34., 24.));
  let dusk = cold * (1. - smoothstep(.07, 1., radius + grain.x * .13));
  // The silver pin and the upper storeys are in front of the blue wash.
  let needle = (1. - smoothstep(1.7, 5.6, abs(p.x))) * (1. - smoothstep(-.2, .6, p.y));
  let white = smoothstep(.54, .84, ground.r);
  let shade = .72 * dusk * (1. - needle * white);
  let veil = vec3f(.031, .075, .228) + vec3f(.07, .15, .29) * (white + grain.g * .29);
  var sky = vec4f(veil, 1.) * shade;
  // The star river follows the snow on the ridge. Only the light above the local blue comes through.
  let field = vec2f(.5, .5) + (p - vec2f(-1.7, 7.75)) / vec2f(48., -24.);
  let far = length(2. * field - 1.);
  if (far < .97) {
    let at = vec2f(field.x, .8 + .2 * field.y);
    let stars = textureSample(picture, clamped, at).r;
    let light = stars * (.36 + .34 * grain.r) * smoothstep(.5, 2.6, t) * (1. - .64 * smoothstep(OUT, EAVES, t));
    sky += vec4f(light * vec3f(.67, .81, 1.), 0.) * dusk * (1. - smoothstep(.32, .96, far));
  }
  let pulse = bell((p.y + 13. - t * 17.) / 2.1) * bell(p.x / 1.65) * smoothstep(0., .3, t);
  sky += vec4f(vec3f(.31, .48, .79) * pulse * needle * (.2 + white), 0.);

  let q = vec2f(.5, 1.) + p * vec2f(1., -1.) * ${float(tower.scale / tower.side)};
  // Leave open sky even under the lowest pendant. Neither the wash of silver nor the lamp fills this gap.
  if (q.y < .025 || q.y > .932 || q.x < .015 || q.x > .985) { return sky * its.opacity; }
  let level = clamp(log2(f32(textureDimensions(picture).x) * frame.grain.x * ${float(tower.scale / tower.side)} / frame.scale), 0., 3.);
  let uv = q * vec2f(1., .4);
  let ink = textureSampleLevel(picture, clamped, uv, level);
  let map = uv + vec2f(0., .4);
  let guide = textureSampleLevel(picture, clamped, map, level).rgb;
  let paper = q * ${float(tower.side)};
  let dry = textureSampleLevel(grainMap, tiled, paper * vec2f(.013, .025), 0.).rgb - .5;

  // The dark reflection grows upwards first. Then a point of white runs along each stroke.
  let shadow = smoothstep(.48, .96, t - (1. - q.y) * 2.64 + grain.g * .26);
  let silver = max(0., guide.g - .023);
  let arrival = textureSampleLevel(picture, clamped, map, 3.25).r;
  let age = t - CROWN * mix(arrival, guide.r, smoothstep(.48, .91, silver)) + dry.g * .09;
  let wet = smoothstep(-.09, .14, age);
  let bloom = bell((age - .09) / .34);
  // The coloured wash follows the pen more slowly than its narrow white lead.
  let spread = textureSampleLevel(picture, clamped, map, 4.65).r;
  let dyed = t - mix(5.02 - 4.15 * q.y, spread * CROWN, .7) + .28 * dry.b;
  let built = max(smoothstep(-.02, .82, dyed), wet * silver);
  let edge = abs(paper.x - 161.);
  let wing = smoothstep(26., 78., edge) * (1. - smoothstep(9., 24., abs(paper.y - 149. + max(0., edge - 111.) * .57)));
  let scatter = mix(OUT + .12 + (1. - q.y) * .79, EAVES - .28 + .0057 * edge + .22 * step(161., paper.x), wing);
  let loose = smoothstep(-.21, .42, t - scatter + .38 * dry.r + .22 * grain.b);
  let trace = silver * (.76 * bloom + .06 * wet + .61 * bell((t - scatter) / .35));
  let glimmer = vec3f(.56, .78, 1.) * trace;
  let wall = mix(vec3f(.023, .056, .175) * ink.a, ink.rgb * (.97 + .09 * dry.b), built);
  // The roof tiles disappear before the two silver threads that swept out to the eaves.
  let thread = wing * smoothstep(OUT, EAVES, t) * (1. - silver);
  let cover = max(.68 * shadow, .93 * built) * (1. - .86 * thread);
  var room = vec4f(wall, ink.a) * cover;
  let soft = textureSampleLevel(picture, clamped, uv, 4.35).a;
  let halo = soft * smoothstep(.39, .08, abs(q.y - .5)) * smoothstep(.5, .35, abs(q.x - .5));
  room += vec4f(glimmer * (.35 + ink.a) + vec3f(.09, .14, .27) * halo * built * (1. - ink.a), 0.);

  // A single warm lamp shines through the left arch, and onto the inside of the balustrade.
  let wick = paper - vec2f(123., 194.);
  let flicker = .93 + .045 * sin(t * 8.6) + .028 * sin(t * 17.2) - .32 * bell((t - OUT + .47) / .1);
  let light = smoothstep(CROWN, LIT, t) * flicker * (1. - smoothstep(OUT - .22, OUT, t));
  let lamp = smoothstep(.025, .77, guide.b);
  let amber = mix(vec3f(.95, .49, .20), vec3f(1., .93, .68), smoothstep(.66, .98, guide.b));
  let warm = vec3f(1., .55, .19) * (.36 * bell(length(wick) / 48.) + .17 * guide.b);
  room = vec4f(mix(room.rgb, amber * ink.a, lamp * light) + light * warm, room.a);
  room *= 1. - loose;
  return (room + sky * (1. - room.a)) * its.opacity;
}`;

export const STAGES = {
  hundred: [RECTANGLE, HUNDRED],
} satisfies Stages;
