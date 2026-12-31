import { FALLS as STUDY } from '../../art/falls';
import { FINEST_LEVEL, scaleOf } from '../../art/scroll';
import { FALL_TIME } from '../../life/falls';
import { BRUSH } from './brush';
import { BELL, constants, EDGES, float, OVER, vector, WASH } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The cliff is behind the water but the pines along the near bank are in front of it. */
const BANK = `
const UNIT = ${float(scaleOf(FINEST_LEVEL))};
fn bank(pixel: vec2f, down: f32) -> f32 {
  return 1. - smoothstep(146., 182., down) * textureSampleLevel(front, clamped, pixel / frame.pixels, 0.).r;
}`;

const SPINDRIFT = `
${BANK}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let pixel = pixelOf(in.position);
  return pigment(in) * bank(pixel, (its.origin.y - pixel.y) * UNIT / frame.scale);
}`;

/** The sword and both ends of the broken curtain share a single edge, measured down from the glint. */
const FALLS = `
${EDGES}
${BANK}
${constants(FALL_TIME)}
const GLINT = ${vector(...STUDY.gleam)};
const POOL = ${vector(...STUDY.pool)};
const LEDGE = ${float(STUDY.ledge)};
const ROCK = ${vector(...STUDY.rock)};
const ICE = vec3f(.71, .96, 1.);
const SWEEP = 1560.;
${BELL}
fn grain(p: vec2f) -> vec3f { return textureSampleLevel(grainMap, tiled, p, 1.35).rgb - .5; }
${WASH}
${OVER}
fn seam(x: f32) -> f32 { return x * (.0625 + .00023 * x); }

fn light(p: vec2f, t: f32, pixel: f32) -> vec3f {
  if (t > CUT + .61 && t < CLEAR) { return vec3f(0.); }
  let h = p.y + seam(p.x);
  let ago = t - CUT;
  let draw = smoothstep(0., CUT - .12, t) * (1. - smoothstep(CUT, CUT + .3, t));
  let finger = mix(its.gaze, 1., draw);
  let beat = pow(.5 + .5 * sin(2.53 * frame.time), 5.);
  let pulse = .71 + beat * .64 + finger * .52;
  let q = (p - GLINT) / max(1., pixel * frame.ratio * .67);
  let thin = max(.86, pixel * .78);
  let ray = bell(q.y + .053 * q.x) * exp(-abs(q.x) / (9. + 14. * finger));
  let star = exp(-abs(q.x + q.y * .23) * 1.02 - abs(q.y) * .21);
  let eye = ICE * (ray + star * .84 + bell(length(q) * .29)) + vec3f(.09, .25, .34) * bell(length(q) / 10.);
  let quiet = 1. - smoothstep(-.07, .03, ago) + smoothstep(CLEAR, END, t);
  var c = eye * (pulse + draw * bell(ago / .21)) * quiet * (1. - smoothstep(52., 90., abs(p.x - GLINT.x)));
  if (abs(ago) > .61) { return c; }

  // A curved, dry-brushed wake follows the point. Only the leading edge is white.
  let tip = ago * SWEEP;
  let back = tip - p.x;
  let run = smoothstep(-5., 6., back) * (1. - smoothstep(90., 651., back));
  let taper = 1. - smoothstep(135., 266., abs(p.x));
  let w = grain(p * vec2f(.004, .063) + vec2f(-ago * 2., 0.));
  let width = max(thin, (2.2 + w.g) * (1. - clamp(back / 496., 0., .82)));
  let core = bell(h / width) * (1. + w.b * .32);
  let sweep = bell((h - .000082 * back * back) / (1. + width)) * (.28 + w.r * .63);
  let hair = bell((h + .000071 * back * back + 1.) / thin) * (.19 + w.b * .38);
  let shine = bell(h / (6. + 7. * taper));
  let sliver = bell((h - .029 * back - 1.4 * w.g) / 1.6) * bell((back - 93.) / 115.);
  let tail = ICE * (1.12 * core + sweep + hair + .57 * sliver) + vec3f(.11, .28, .39) * shine * (.86 + .67 * w.g);
  let flash = bell(length(p / vec2f(51., 23.))) * bell(ago / .115);
  c += taper * (tail * run + ICE * bell(back / 26.) * bell(h / 4.)) + ICE * flash * .68;
  return c;
}

// Water falling away from the cut draws out into uneven tails, the last of them breaking over the spur.
fn uncover(p: vec2f, t: f32, head: f32, uv: vec2f, pixel: f32) -> vec4f {
  let at = (p - ROCK.xy) / ROCK.zw;
  if (any(at < vec2f(0.)) || any(at > vec2f(1.))) { return vec4f(0.); }
  let ago = t - CUT - p.x / SWEEP;
  let u = clamp(ago / (DRAINED - CUT), 0., 1.28);
  let top = POOL.y * u * (.47 + .53 * u);
  let strands = grain(vec2f(p.x + .09 * p.y, p.y - top) / vec2f(57., 196.));
  let split = smoothstep(0., .42, u);
  let last = top + split * (strands.g * 36. + strands.b * 13.);
  let h = p.y + seam(p.x);
  let bare = smoothstep(-1., 1., h) * smoothstep(-1. - split * 5., 1. + split * 5., last - h);
  let behind = smoothstep(-5., 5., p.y - head + 6. + strands.g * 7.);
  let stone = textureSampleLevel(picture, clamped, at, log2(pixel));
  let wet = .052 * bell((h - last + 15.) / 32.) + .037 * bell((p.y - head) / 29.);
  let wisp = grain((p - POOL - vec2f(28., -8.) * t) / vec2f(179., 89.));
  let cloud = smoothstep(85., 187., p.y) * (1. - smoothstep(196., 212., p.y));
  let rock = vec4f(stone.rgb * edged(uv) + ICE * (wet + (wisp.r + .34) * cloud * .083) * stone.a, stone.a);
  let tail = bell((last - h - 5.) / 21.) * bell((p.x + p.y * .085) / 27.);
  let silk = smoothstep(.06, .46, strands.r + strands.b * .65) * split * tail;
  return over(wash(vec3f(.83, .95, 1.), silk * .81), rock) * bare * behind;
}

// The pressure drives the water out to either side. The two standing waves break back towards the centre.
fn caught(p: vec2f, t: f32, fill: f32, head: f32, fall: f32) -> vec4f {
  let height = 5. + 43. * fill;
  let reach = 23. + 43. * fill;
  let q = vec2f(p.x + .08 * p.y, head - p.y - seam(p.x));
  if (fall >= .52 || abs(q.x) > 96. || q.y < -24. || q.y > 108.) { return vec4f(0.); }
  let side = q.x / reach;
  let r = abs(side);
  let drift = vec2f(abs(q.x) - 74. * t, q.y - 22. * t);
  let crest = grain((drift + vec2f(0., q.x * .33)) / vec2f(103., 84.));
  let curls = grain((drift + crest.rg * 13.) / vec2f(59., 43.) - vec2f(.28, .47) * t);
  let foam = grain((q + 9. * curls.gb) / 29. + vec2f(.59, -.92) * t);
  let spray = crest.g * 9. + curls.g * 6. + foam.g * 3.;
  let spill = smoothstep(.13, 1., r);
  let leak = smoothstep(RELEASE - .61, RELEASE + .12, t);
  let sag = bell((side + .17) / .14) + .7 * bell((side - .61) / .094);
  let up = q.y - fill * (spill * (8. + 37. * fall) + spray * (.24 + .48 * spill)) + 9. * leak * sag;
  let arch = .61 + .27 * bell((r - .64) / .22) + .1 * cos(side * 4. + t * 4.);
  let wave = height * arch + fill * (spray * 1.8 + 7. * crest.b);
  let lip = up - wave;
  let band = smoothstep(-1.2, 1.4, up) * (1. - smoothstep(.75, 1.04, r + curls.b * .097));
  let edge = band * (1. - smoothstep(-3., 4., lip));
  let body = clamp(.46 + .46 * fill + .32 * crest.r, 0., .93);
  let fold = bell((lip + .36 * wave + 6. * curls.g) / (1.8 + fill * 4.));
  let throat = bell((up - 2. - spray * .22) / 1.4);
  let rim = bell((lip + 1.) / 2.4) * (.6 + curls.b);
  let bright = clamp(.36 + .6 * crest.g + .81 * curls.b + .28 * foam.g, 0., 1.);
  let hue = mix(vec3f(.15, .38, .49), vec3f(.57, .76, .86), .61 + crest.r * .42 + .31 * curls.g);
  let line = clamp(.49 * throat + .72 * fold * bright + rim + .16 * bright + .32 * bell(up / 2.), 0., 1.);
  let water = mix(hue, vec3f(.92, .985, 1.), line);
  var c = wash(water, edge * body);

  // The main four strands still enter the roll. The lip catches light in little broken hooks above them.
  let crown = band * bell(lip / (4. + 11. * fill));
  let froth = clamp(.38 + .83 * curls.r + .75 * foam.r + .49 * crest.g, 0., 1.);
  let white = vec3f(.88, .96, 1.);
  c = over(wash(white, crown * (.27 + .73 * froth)), c);
  let turning = bell((up - 4. - 13. * spill * fill - 6. * crest.r) / 2.);
  let skim = (.27 * throat + .58 * turning * bright) * band;
  c = over(wash(white, skim), c);
  return c * smoothstep(CUT, CUT + .14, t) * (1. - smoothstep(.06, .52, fall));
}

// The middle gives first. Behind it the crest tears into long, fast folds and parts at the ledge.
fn rush(p: vec2f, t: f32, fall: f32, head: f32) -> vec4f {
  let depth = head - p.y;
  if (fall <= 0. || depth < -54. || depth > 183. || abs(p.x) > 111.) { return vec4f(0.); }
  let split = smoothstep(LEDGE - 8., LEDGE + 23., p.y);
  let centre = -.1 * min(p.y, LEDGE) - 8. * split;
  let wide = grain(vec2f((p.x - centre) / 103., depth / 278. - .36 * t));
  let folds = grain(vec2f((p.x + p.y * .075) / 52., depth / 212. + .17 * t));
  let froth = grain(vec2f(p.x, depth) / vec2f(35., 47.) + wide.rg * .17);
  let time = smoothstep(0., .38, fall);
  let wing = bell((depth - 18.) / 82.);
  let width = 27. + wing * (28. - 14. * time) + split * 17. + 7. * wide.b;
  let x = (p.x - centre + 6. * wide.g + 2. * folds.r) / width;
  let torn = grain(vec2f(p.x / 44., depth / 132. + t * .3));
  let d = depth - x * x * 30. + (wide.r * 19. + torn.g * 44. + froth.g * 12.) * time;
  let rim = smoothstep(-3., 7., d);
  let side = 1. - smoothstep(.63, 1.16, abs(x) + folds.b * .31);
  let streak = vec2f((x + .022 * folds.r) * 2.93, depth / 223. + .55 * t);
  let hair = grain(streak);
  let strand = smoothstep(-.08, .44, hair.b + folds.g * .34 + .28 * hair.r);
  let churn = smoothstep(-.1, .49, froth.r + .5 * wide.b + .23 * hair.b);
  let white = bell((d - 4.) / 10.) * (.31 + .65 * churn) + bell(d / 3.) * .47;
  let shade = mix(vec3f(.23, .41, .53), vec3f(.58, .76, .85), .52 + wide.r * .67);
  let stream = mix(shade, vec3f(.91, .98, 1.), clamp(white + strand * .8 + .26 * froth.r, 0., 1.));
  let dense = .47 + .38 * folds.g + .46 * strand + .26 * white;
  let pressure = smoothstep(0., .29, fall) * (1. - smoothstep(53., 183., depth));
  let hit = bell((p.y - LEDGE - 14.) / 24.) * time * split;
  let spray = side * bell(d / 12.) * (churn + .45);
  let splash = bell(x / 1.03) * (spray + hit * (churn + .18)) * smoothstep(-14., 6., d);
  return over(wash(vec3f(.85, .94, 1.), min(.9, splash)), wash(stream, rim * side * min(1., dense))) * pressure;
}

// A short bright blow, followed by torn veils moving up and out into the banks of cloud.
fn mist(p: vec2f, age: f32) -> vec4f {
  if (age < 0. || age > 1.85 || p.y > 63. || abs(p.x) > 230.) { return vec4f(0.); }
  let rise = 1. - exp(-age * 2.84);
  let drift = p - vec2f(age * 21., -rise * 78.);
  let wide = grain(drift / vec2f(243., 169.) + vec2f(-.06, .13) * age);
  let churn = grain((drift + 21. * wide.xy) / vec2f(86., 58.) + vec2f(.17, .13) * age);
  let fleck = grain((drift + 8. * churn.rg) * .038 + vec2f(-.22, .31) * age);
  let q = p + (wide.rg * 34. + churn.gb * 17. + fleck.rb * 6.) * rise;
  let arms = vec2f(abs(q.x - age * 12.) - 87. * rise, q.y + rise * 72. + .21 * q.x);
  let crest = bell(length(arms / vec2f(24. + rise * 43., 11. + rise * 41.)));
  let roll = abs(q.x) + .61 * q.y;
  let fan = bell((roll - 26. * rise) / (16. + 25. * rise)) * bell((q.y + 39. * rise) / (12. + rise * 52.));
  let cloud = crest * .89 + fan * .67;
  let blow = bell(length((q + vec2f(0., 14. * rise)) / vec2f(42. + 69. * rise, 11. + 29. * rise)));
  let edge = clamp(.67 + .85 * wide.r + .66 * churn.g + .53 * fleck.g, .04, 1.);
  let burst = smoothstep(0., .09, age) * (1. - smoothstep(.38, 1.76, age)) * (1. - smoothstep(183., 230., abs(p.x)));
  let foam = (1. - smoothstep(.14, .79, age)) * blow;
  let clouded = clamp(cloud * edge * .85 + foam * .71 + .34 * blow * edge, 0., .94);
  let white = clamp(.46 + .39 * churn.r + .34 * wide.g + .36 * foam, 0., 1.);
  let colour = mix(vec3f(.46, .59, .71), vec3f(.94, .98, 1.), white);
  let ring = length(p * vec2f(1., 4.2)) + 8. * churn.g;
  let arc = bell((ring - 141. * rise) * .23) + .51 * bell((ring - 98. * rise) * .36);
  let wave = arc * smoothstep(-7., 3., p.y) * clamp(.56 + 1.2 * fleck.g + .46 * wide.b, 0., 1.);
  return over(wash(vec3f(.93, .99, 1.), wave * .81 * burst), wash(colour, clouded * burst));
}

@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = its.since;
  let pixel = UNIT / frame.scale;
  let at = pixelOf(in.position);
  let p = (at - its.origin) * vec2f(pixel, -pixel);
  let gleam = light(p, t, pixel);
  if (t < CUT - .025 || t >= CLEAR) { return vec4f(gleam, 0.) * its.opacity; }

  let fall = clamp((t - RELEASE) / (IMPACT - RELEASE), 0., 1.46);
  let fill = pow(smoothstep(CUT, RELEASE, t), .72);
  let head = mix(.5 + fill * 6. + 9. * smoothstep(RELEASE - .59, RELEASE + .1, t), POOL.y, fall * fall);
  let bare = uncover(p, t, head, at / frame.pixels, pixel);
  let veil = over(rush(p, t, fall, head), caught(p, t, fill, head, fall));
  let spray = mist(p - POOL, t - IMPACT) + .26 * mist((p - POOL) * 1.58, t - DRAINED + .12);
  let pool = 1. - smoothstep(POOL.y - 9., POOL.y + 6., p.y);
  let water = over(spray, over(veil * pool, bare));
  return (water * bank(at, p.y) + vec4f(gleam, 0.)) * its.opacity;
}`;

export const STAGES = {
  falls: [RECTANGLE, FALLS], spindrift: [BRUSH, SPINDRIFT],
} satisfies Stages;
