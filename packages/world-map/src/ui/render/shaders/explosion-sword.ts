import { EDGES } from './numbers';
import { AIRED, SCRIPT } from './explosion-spell';

/** The sword of 苏灿灿 along the way it points. Its middle is where she holds it. Seen at a slant it is shorter, and turned about itself narrower. */
export const BLADES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = vec2f(mix(-.62, 2.95, corner.x), (corner.y * 2. - 1.) * .72); let across = normalize(vec2f(-its.way.y, its.way.x));
  return Between(clip(its.origin + (its.way * p.x + across * p.y) * its.size), p);
}`;

/**
 * A blade of dark red crystal with a ridge along its middle, so that one half of it always has the light and the other the shade; barbs over the guard, a fuller with script in it, a guard like two horns, a grip that is wound with cord. In
 * the ground it is hidden as far as it is `sunk`.
 */
export const BLADE = `
${EDGES}
${AIRED}
${SCRIPT}
/** Half the width of the blade so far from the guard, the barbs at its foot and all. */
fn edgeAt(b: f32, side: f32) -> f32 {
  let body = mix(.150, .215, smoothstep(.15, 1.75, b)) * (1. - pow(clamp((b - 1.62) / .86, 0., 1.), 1.9 + .5 * side));
  let barb = .155 * pow(max(1. - abs(b - .34 - .05 * side) / .16, 0.), .8) * step(b, .39 + .05 * side) + .045 * pow(max(1. - abs(b - .66) / .07, 0.), 1.2) * step(.66, b + .02);
  return body + barb;
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let s = in.at.x; let w = in.at.y / max(abs(its.turn), .16); let side = sign(w); let d = abs(w); let pixel = 1.2 / its.size;
  let grain = textureSampleLevel(grainMap, tiled, vec2f(s * .31, w * .9) + .3, 0.); let fine = textureSampleLevel(grainMap, tiled, vec2f(s * .9, w * 3.1), 0.);
  let b = s - .36; var c = vec3f(0.); var cover = 0.; var glow = vec3f(0.);
  // The way of the light across the blade, from the upper left, and from the fire on the right.
  let across = normalize(vec2f(-its.way.y, its.way.x)) * sign(its.turn); let sky = dot(across * side, normalize(vec2f(-.6, .8))); let warm = max(dot(across * side, normalize(vec2f(.85, .5))), 0.);
  let end = 2.48 - its.sunk;
  if (b > -.02 && b < 2.48) {
    let edge = edgeAt(b, side) + (fine.r - .5) * .008; let inside = edge - d;
    let whole = smoothstep(-pixel, pixel, inside) * smoothstep(end + .02, end - .02, b + (grain.g - .5) * .10 * step(.01, its.sunk)); cover = whole;
    let tone = .42 + .34 * sky + (grain.r - .5) * .28;
    c = mix(vec3f(.155, .045, .085), vec3f(.345, .075, .115), smoothstep(.27, .31, tone)); c = mix(c, vec3f(.560, .150, .185), smoothstep(.51, .55, tone)); c = mix(c, vec3f(.760, .380, .390), smoothstep(.74, .78, tone));
    // A ground edge, bright on the side of the light.
    let ground_ = smoothstep(.034 + pixel, .034 - pixel, inside); c = mix(c, mix(vec3f(.470, .230, .270), vec3f(.965, .860, .840), smoothstep(-.35, .55, sky + .4 * (fine.g - .5))), ground_ * .92);
    c = aired(c, .25 + warm * (.6 + 1.2 * ground_));
    // The fuller and what is written in it.
    let fuller = smoothstep(.052 + pixel, .052 - pixel, d) * smoothstep(.10, .14, b) * smoothstep(1.98, 1.90, b); c = mix(c, vec3f(.090, .030, .060), fuller * .9);
    let cell = (b - .16) / .148; let number = floor(cell); let p = vec2f(w / .050, (fract(cell) - .5) * 2.35); let on = smoothstep(0., .8, its.lit * 12.6 - number) * step(0., cell) * step(number, 11.);
    let rune_ = rune(vec2f(p.x, p.y), number + 211.); let written = smoothstep(.20 + pixel * 20., .20 - pixel * 20., rune_) * step(max(abs(p.x), abs(p.y)), 1.15);
    let fresh = exp(-1.1 * max(its.lit * 12.6 - number - .8, 0.)) * on;
    c = mix(c, mix(vec3f(.300, .075, .080), mix(vec3f(1., .22, .10), vec3f(1., .86, .62), clamp(fresh + .4 * its.burn, 0., 1.)), on), written * step(0., cell) * step(number, 11.));
    glow += vec3f(1., .16, .07) * exp(-max(d - .02, 0.) / .050) * smoothstep(.05, .2, b) * smoothstep(2.1, 1.9, b) * smoothstep(0., 1., its.lit * 12.6 - cell) * .32 * whole;
  }
  // The guard: two horns that bend towards the tip, and a boss.
  let horn = vec2f(b + .035 - 1.05 * d * d, 0.); let thick = .060 * (1. - smoothstep(.06, .44, d) * .82); let guard = min(thick - abs(horn.x), .425 - d); let boss = .085 - length(vec2f(b + .02, w));
  let metal = max(guard, boss); let shows = smoothstep(-pixel, pixel, metal) * step(b, end);
  let shine = .40 + .30 * sky + .30 * smoothstep(-.02, .03, horn.x) + (fine.r - .5) * .25; var bronze = mix(vec3f(.110, .085, .090), vec3f(.270, .205, .175), smoothstep(.36, .40, shine)); bronze = mix(bronze, vec3f(.620, .500, .370), smoothstep(.66, .70, shine));
  bronze = mix(bronze, mix(vec3f(.50, .05, .06), vec3f(1., .45, .22), its.lit), smoothstep(.040 + pixel, .040 - pixel, length(vec2f(b + .02, w)))); c = mix(c, aired(bronze, .3 + .8 * warm), shows); cover = max(cover, shows);
  // The grip, wound with cord, and a ring at its end.
  if (b < 0.) {
    let grip = min(.044 - d, min(b + .74, -.02 - b)); let on = smoothstep(-pixel, pixel, grip); let wound = fract((s * 7.5 + w * 3.4)); let cord = mix(vec3f(.165, .055, .070), vec3f(.480, .120, .115), smoothstep(.30, .42, wound) * smoothstep(.95, .82, wound) * (.7 + .4 * sky));
    c = mix(c, aired(cord, .3 + .6 * warm), on * (1. - shows)); cover = max(cover, on);
    let ring = .018 - abs(length(vec2f(b + .80, w)) - .058); let around = smoothstep(-pixel, pixel, ring); c = mix(c, aired(vec3f(.420, .335, .270) * (.8 + .5 * sky), .3 + .6 * warm), around); cover = max(cover, around);
  }
  // What burns at its tip: a small flame, drawn in three tones.
  let t = frame.time; let q = vec2f((b - 2.40) / .30, w / .13); let wave = (textureSampleLevel(grainMap, tiled, vec2f(b * 1.3 - t * 1.7, w * 1.6 + .2), 0.).r - .5) * .7;
  let flame = 1. - length(vec2f(q.x * select(1., .42, q.x > 0.), q.y * (1. + .5 * max(q.x, 0.)) + wave * max(q.x + .3, 0.)));
  let burns = its.burn * smoothstep(0., .1, its.lit - .9);
  let hot = smoothstep(-.02, .06, flame - (1. - burns) * 1.2);
  if (hot > 0. && burns > 0.) {
    let tone = flame - (1. - burns) * 1.2; let fire = mix(mix(vec3f(.92, .15, .07), vec3f(1., .50, .20), smoothstep(.24, .30, tone)), vec3f(1., .93, .78), smoothstep(.52, .58, tone));
    c = mix(c, fire, hot * .94); cover = max(cover, hot * .94);
  }
  let lit = vec4f(c, 1.) * cover + vec4f(glow, 0.);
  return lit * its.amount * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.);
}`;
