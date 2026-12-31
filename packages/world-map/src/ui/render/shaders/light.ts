import { EFFECT, GLINTS, MOST_EFFECTS, MOST_FLASHES } from '../contract';
import { float } from './numbers';

/** Light that breathes, stands over a place, flares with a strike or spreads into the air. */
export const LIGHT = `
/**
 * Lamps and lit windows, each by itself: a flame is never still, a window breathes, and one in twelve sleeps for a while.
 * A lamp that sinks grows warmer, not grey: it keeps two thirds of its light, on snow more of it, and is never darker than what is around it.
 */
fn lamps(c_: vec3f) -> vec3f {
  var c = c_;
  // Let a small lamp flicker more, but ease off as even its neighbours run together.
  let high = frame.level - log2(frame.ratio); let far = smoothstep(6.4, 4.6, high) * smoothstep(1.8, 3.8, high) * (frame.detail / frame.ratio);
  let lamp = min(living.g * frame.alive * (1. + 2.2 * far), 1.);
  if (lamp <= .02) { return c; }
  stir(SUDDENLY);
  // Close neighbours differ; from afar, where lamps run together, whole quarters do.
  let near = min(high, 5.); let k = COARSEST * exp2(floor(near)) / 410.;
  let own = mix(textureSampleLevel(grainMap, tiled, ground * k, 0.), textureSampleLevel(grainMap, tiled, ground * k * 2., 0.), fract(near));
  // Close up one lamp is many pixels, and all of it must burn alike.
  let row = own * 2.3 * mix(1., .2, smoothstep(3.5, 5., near));
  // The grain repeats itself: only a way that crosses it aslant does not soon come round to the same flicker.
  let flame = textureSampleLevel(grainMap, tiled, row.rg + frame.time * vec2f(.29, .18), 0.).r * .45 + textureSampleLevel(grainMap, tiled, row.gr + frame.time * vec2f(-.23, .41), 0.).g * .35 + textureSampleLevel(grainMap, tiled, row.rg + frame.time * vec2f(.61, -.97), 0.).a * .20;
  let window = textureSampleLevel(grainMap, tiled, row.rg + frame.time * vec2f(.071, .044), 0.).b * .6 + textureSampleLevel(grainMap, tiled, row.gr + frame.time * vec2f(-.038, .066), 0.).a * .4;
  let asleep = smoothstep(.90, .94, textureSampleLevel(grainMap, tiled, row.ba * 1.35 + frame.time * vec2f(.011, .0068), 0.).a);
  // The one that sleeps sinks lowest; the others only flicker, and a whole quarter seen from afar no more than breathes.
  let light = (.18 + .82 * mix(smoothstep(.0, .55, window), smoothstep(.28, .72, flame), smoothstep(.36, .52, own.a) * (1. - .8 * far))) * (1. - asleep); let heart = smoothstep(.5, .95, lamp);
  // One lamp has one hue: that of its brightest paint, as far as it outshines its surroundings, be they night or snow.
  let unit = max(-log2(frame.camera.z), 0.);
  var burns = vec4f(0.);
  for (var i = 0; i < 5; i++) {
    let spot = here + (vec2f(vec2(i == 1, i == 2)) - vec2f(vec2(i == 3, i == 4))) * 1.2 / frame.camera.z / frame.pixels;
    burns += vec4f(textureSampleLevel(scene, clamped, spot, unit).rgb, 1.) * pow(textureSampleLevel(things, clamped, spot, 0.).g, 2.);
  }
  let wide = textureSampleLevel(scene, clamped, here, unit + 2.).rgb; var hue = max(burns.rgb / burns.a - wide * .7, vec3f(.02));
  hue = max(hue / max(hue.r, max(hue.g, hue.b)), vec3f(.15));
  let full = dot(c, LUMA); let least = min(full, max(full * mix(.667, .9, smoothstep(.40, .65, dot(wide, LUMA))), dot(wide, LUMA) * 1.04));
  var sunk = c * mix(hue, vec3f(1.), .62);
  sunk = min(sunk * least / max(dot(sunk, LUMA), .01), vec3f(1.));
  c = mix(c, mix(sunk, c * 1.08, light), heart);
  return 1. - (1. - c) * (1. - min(hue * (c * .75 + .06) * lamp * light * (.8 + 1.1 * far), vec3f(1.)));
}
/** Coals, lamps and lava breathe. */
fn embers(c_: vec3f) -> vec3f {
  let ember = there.g * hot;
  if (ember <= 0.) { return lamps(c_); }
  stir(SUDDENLY);
  let breath = (grain(ground, 300., vec2f(.02, -.045) * frame.time).r * 1.25 - .4) * ember * (1. - smoothstep(.72, .92, dot(c_, LUMA)) * .8);
  return lamps((1. - (1. - c_) * (1. - c_ * max(breath, 0.) * .8)) * (1. + min(breath, 0.) * .5));
}

/** The light of each place, as its lore describes it. */
fn placeLights(c_: vec3f) -> vec3f {
  var c = c_;
  for (var i = 0; i < ${MOST_EFFECTS}; i++) {
    let p = its.place[i];
    if (p.z <= 0.) { break; }
    let d = px - p.xy; let round_ = d * vec2f(1., 1.25);
    if (dot(round_, round_) >= p.z * p.z) { continue; }
    let r = length(round_) / p.z;
    stir(SLOWLY);
    let hue = its.tint[i].rgb;
    let strength = its.tint[i].a * smoothstep(1., .55, r); let light = dot(c, LUMA);
    if (p.w == ${float(EFFECT.glow)}) {          // light of one hue wanders over the place, now here and now there
      let same = smoothstep(.86, .985, dot(normalize(c + .001), normalize(hue)));
      if (same <= 0.) { continue; }
      let q = d / p.z * .16 + f32(i) * .37;
      // The level is given, because beside a skipped pixel the driver cannot tell it.
      let coarse = log2(.16 * 256. / p.z);
      let tide = smoothstep(.28, .78, textureSampleLevel(grainMap, tiled, q + vec2f(frame.time * .011, -frame.time * .007), coarse).r * .6 + textureSampleLevel(grainMap, tiled, q * 1.9 - vec2f(frame.time * .013, frame.time * .009), coarse + log2(1.9)).g * .4);
      c = 1. - (1. - c) * (1. - clamp(hue * same * light * (1. - light * .75) * strength * tide, vec3f(0.), vec3f(1.)));
    } else {          // rays stand over a holy place, from no single point
      let rises = smoothstep(.05, .38, r) * smoothstep(-.25, .6, d.y / (length(d) + 1.));
      let turn = atan2(d.y, d.x) / 6.2832;
      let fine = levelOf(grainMap, 2. / (6.2832 * max(length(d), 1.)));
      let ray = textureSampleLevel(grainMap, tiled, vec2f(turn * 2., frame.time * .005), fine).r * .62 + textureSampleLevel(grainMap, tiled, vec2f(turn * 5., .4 - frame.time * .008), fine + log2(2.5)).g * .38;
      let shaft = smoothstep(.40, .82, ray) * rises;
      // On bright cloud a ray shows by its colour, elsewhere by its light.
      c = 1. - (1. - c * mix(vec3f(1.), hue, min(shaft * strength * .42 * light * light, 1.))) * (1. - hue * shaft * strength * .5 * (1. - light * .5));
    }
  }
  return c;
}

/** Now and then a narrow glint runs over blades, gold or ice, here now and there later, brightest where the paint is. */
fn glints(c: vec3f) -> vec3f {
  let edge = living.b * frame.alive;
  if (edge <= .03) { return c; }
  stir(SUDDENLY);
  const SQUARE = ${float(GLINTS.square)}; const BLOCK = ${float(GLINTS.block)}; const REST = ${float(GLINTS.round)};
  let square = floor(ground / SQUARE); let seat = wrapped2(square, vec2f(BLOCK));
  let own = fract(sin(dot(square, vec2f(12.9898, 78.233))) * 43758.5453); let turn = frame.time / REST + fract(${float(GLINTS.stride)} * (seat.x + BLOCK * seat.y) / (BLOCK * BLOCK)); let k = floor(turn); let since = fract(turn) * REST;
  if (since > 1.3) { return c; }
  let luck = fract(sin((own + k * .37) * vec4f(127.1, 311.7, 74.7, 269.5)) * 43758.5453);
  let way = vec2f(cos(luck.x * 6.2832), sin(luck.x * 6.2832)); let p = (fract(ground / SQUARE) - .5) * SQUARE - (luck.yz - .5) * 12.;
  let along = dot(p, way) - mix(-13., 13., since / 1.3); let aside = dot(p, vec2f(-way.y, way.x));
  // A glint narrower than a pixel lights only the fraction it covers.
  const WIDTH = 1.1;
  let thin = max(WIDTH, frame.camera.z);
  var glint = exp(-along * along / (thin * thin)) + .35 * exp(along / 3.) * step(along, 0.);
  glint *= min(1., WIDTH * frame.scale) * exp(-aside * aside / 22.) * smoothstep(0., .3, since) * smoothstep(1.3, .9, since);
  return 1. - (1. - c) * (1. - clamp(gleam(c) * glint * edge * smoothstep(.12, .6, dot(c, LUMA)) * 1.5, vec3f(0.), vec3f(1.)));
}

/** A strike lights the clouds and the ground around it, and every edge that can flash has a light of its own now and then. */
fn flashes(c_: vec3f) -> vec3f {
  var c = c_;
  c = glints(c);
  for (var i = 0; i < ${MOST_FLASHES}; i++) {
    if (its.flash[i].w <= 0.) { break; }
    let d = distance(px, its.flash[i].xy) / its.flash[i].z;
    c += its.flashHue[i].rgb * its.flash[i].w * exp(-d * d * 2.4) * (.05 + dot(c, LUMA) * .95);
  }
  return c;
}

/** Coloured light spreads into the air around it. */
fn spread(c_: vec3f) -> vec3f {
  var c = c_;
  let level = frame.level - frame.patternLevel;
  let near = textureSampleLevel(scene, clamped, at, level + 3.3).rgb * .45 + textureSampleLevel(scene, clamped, at, level + 4.6).rgb * .35 + textureSampleLevel(scene, clamped, at, level + 6.).rgb * .2;
  let high = max(near.r, max(near.g, near.b)); let low = min(near.r, min(near.g, near.b));
  let glow = smoothstep(.22, .55, high - low) * smoothstep(.40, .85, high) * select(mix(.05, .36, there.g), .26, near.b > near.r);
  c = 1. - (1. - c) * (1. - near * glow);
  // Where red is full already, more light would turn fire to lemon: it is golden at most, and only its white heart is brighter.
  return vec3f(c.r, mix(c.g, min(c.g, c.r * mix(.80, 1., smoothstep(.18, .75, c.b))), there.g * smoothstep(.25, .5, c.r - c.b)), c.b);
}`;
