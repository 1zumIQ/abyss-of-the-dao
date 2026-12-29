import { RISE, TILT } from '../../art/kun';
import { WAVE } from '../../life/explosion';
import { RELIEF } from '../explosion-relief';
import { constants } from './numbers';

/**
 * What a blast does to the land: a wave that runs over the ground and bends what one sees through it, plants that bow before that, hot air that quivers, and light that falls on whatever faces it while all else lies in the
 * dusk. `its.blast.w` is 0 while there is none, and then none of this costs more than that one look.
 */
export const RELIEVED = `
${constants({ least: RELIEF.least, low: RELIEF.low, up: RELIEF.up })}
/** How far up the picture a spot is lifted by the height on which it stands, how squarely it faces the blast, from 0 to 1 with level ground in the middle, and how deep it lies in the shadow of a hill for a low light and for a high one, which is never 0 on the ground. */
fn relieved(p: vec2f) -> vec4f {
  let at = vec2f((p.x - ${RELIEF.west.toFixed(1)}) / ${RELIEF.wide.toFixed(1)}, (${RELIEF.north.toFixed(1)} - p.y) / ${RELIEF.high.toFixed(1)});
  if (any(at < vec2f(0.)) || any(at > vec2f(1.))) { return vec4f(0., .5, LEAST, LEAST); }
  let found = textureSampleLevel(relief, clamped, at, 0.); let edge = min(at, 1. - at) * vec2f(1., select(1., .26, at.y < .5)); let known = smoothstep(0., .05, min(edge.x, edge.y));
  return mix(vec4f(0., .5, LEAST, LEAST), vec4f(found.r * ${(RELIEF.highest * RISE).toFixed(3)}, found.gba), known);
}
/** Whether it is ground at all, and nothing that floats over that. */
fn grounded(there: vec4f) -> f32 { return smoothstep(.25 * LEAST, .75 * LEAST, there.z); }`;
/** What the dusk leaves of a colour that is so light. Beyond the darkest of it everything goes \`black\`. */
export const DUSKED = `
fn dusked(c: vec3f, light: f32, dusk: f32, black: f32) -> vec3f { return mix(c, mix(vec3f(light), c, .72) * vec3f(.30, .39, .56) * (1. - .30 * light), dusk) * (1. - .97 * black); }`;
export const BLAST = `
${constants({ lies: TILT, fast: WAVE.fast, slows: WAVE.slows })}
${RELIEVED}
${DUSKED}
/** At which sizes the lie of the land is told, in 亿里, and how much each counts. */
const SIZES = array(1.1, 3.4, 9.); const COUNTS = array(2.6, 3., 2.4);
/** What the relief says of the spot of a pixel. The wind asks before the light does, so it is kept. */
var<private> stands_: vec4f; var<private> asked: bool;
/** One step away from the blast, as it shows on the picture, and how far that is along the ground, in 亿里. What stands high lies nearer to us than it looks. */
fn fromBlast() -> vec3f {
  let d = ground - its.blast.xy;
  if (!asked) { stands_ = relieved(d); asked = true; }
  let far = max(length(vec2f(d.x, (d.y - stands_.x) / LIES)), .001);
  return vec3f(normalize(d + vec2f(.001, 0.)) * mix(1., LIES, abs(normalize(d + vec2f(.001, 0.)).y)), far);
}
/** The front is as thin as a pane of glass and gets a little thicker on its way. Below 0 it has yet to come. */
fn front_(far: f32) -> f32 { return (its.blast.z - far) / (4.5 + .028 * its.blast.z); }
/** How far the blast has moved the paint at a pixel: in the front of its wave, and in the hot air over the fire. */
fn pushed() -> vec2f {
  if (its.blast.w <= 0.) { return vec2f(0.); }
  stir(1u);
  let b = fromBlast(); let x = front_(b.z); var by = vec2f(0.);
  if (its.blast.z < 0.) {
    // Before it goes off the mist of the valley winds itself around it and is drawn in.
    let mist = textureSampleLevel(haze, clamped, at, 2.).a; let much = -its.blast.z * mist * smoothstep(400., 170., b.z) * smoothstep(20., 90., b.z);
    by = (vec2f(-b.y / LIES, b.x * LIES) * 7. - b.xy * 5.) * much;
  }
  // From close by it is a jolt. The air shivers as it goes through, but no roof and no rock may bend.
  let most = 40. / frame.scale;
  if (abs(x) < 3.) { by = b.xy * (min(.9, most) * its.blast.w * 2.33 * x * exp(-x * x)); }
  if (x > 0.) {
    // Mist is light: the wave takes it along for a while.
    let since = pow(its.blast.z / FAST, 1. / SLOWS) - pow(b.z / FAST, 1. / SLOWS); let mist = textureSampleLevel(haze, clamped, at, 1.).a;
    by += b.xy * (min(27., 3. * most) * mist * min(1., 3. * its.blast.w) * smoothstep(0., .42, since) * exp(-.75 * since));
  }
  if (its.around.w > 0.) {
    let q = (ground - its.blast.xy - vec2f(0., .62 * its.around.y)) / vec2f(150., 40. + 1.15 * its.around.y); let hot = its.around.w * smoothstep(1., .35, length(q));
    if (hot > 0.) { by += (grain(ground, 74., vec2f(.02, -.55) * frame.time).rg + grain(ground, 31., vec2f(-.03, -1.1) * frame.time).ba - 1.) * hot * vec2f(1.5, 2.2); }
  }
  // Beyond the frame nothing is painted.
  let edge = min(px, frame.pixels - px);
  return by * frame.scale * smoothstep(0., 24. + 1.5 * length(by) * frame.scale, min(edge.x, edge.y));
}
/** How far the wave has bowed what gives way: down before it, then up again, and once or twice to and fro. */
fn bowed(soft: f32) -> vec2f {
  if (its.blast.w <= 0.) { return vec2f(0.); }
  let b = fromBlast();
  // Drawn towards it at first, and trembling.
  if (its.blast.z < 0.) { return (vec2f(-b.y / LIES, b.x * LIES) * .5 - b.xy) * (min(1.5, 20. / frame.scale) * soft * -its.blast.z * exp(-b.z / 240.) * (.78 + .22 * sin(11. * frame.time - .06 * b.z)) * frame.scale); }
  if (b.z >= its.blast.z) { return vec2f(0.); }
  let since = pow(its.blast.z / FAST, 1. / SLOWS) - pow(b.z / FAST, 1. / SLOWS);
  return (b.xy * vec2f(1., 1.) - vec2f(0., .35)) * (min(1.9, 26. / frame.scale) * soft * min(1., 2.5 * its.blast.w) * exp(-1.45 * since) * cos(6.2 * since) * smoothstep(0., .06, since)) * frame.scale;
}
/**
 * Dusk around it, and its light on the land. How bright paint is stands for how high it lies, for crowns and crests are painted lighter than what lies between them: so a slope is lit that rises
 * away from the light, and one that falls away from it stays dark, at the size of trees as at that of hills.
 */
fn glared(c: vec3f) -> vec3f {
  if (its.blast.w <= 0.) { return c; }
  let b = fromBlast(); let light = dot(c, LUMA);
  let dusk = min(its.around.x, 1.) * smoothstep(1700., 900., b.z);
  let own = dusked(c, light, dusk, max(its.around.x - 1., 0.) * smoothstep(1300., 700., b.z));
  let strong = max(its.glare.r, max(its.glare.g, its.glare.b));
  if (strong <= .001) { return own; }
  let reach = its.around.z; let falls = 1. / pow(1. + b.z * b.z / (reach * reach), 1.35);
  // Towards the light on the picture: it hangs over its spot on the ground.
  let to = its.blast.xy + vec2f(0., .86 * its.around.y) - ground; let way = to / max(length(to), .001);
  var rises = 0.; var fine = 0.;
  for (var i = 0; i < 3; i++) {
    let wide = SIZES[i] * frame.scale; let level = log2(max(wide * .8, 1.)); let step_ = way * wide / frame.pixels;
    rises += (dot(textureSampleLevel(scene, clamped, here + step_, level).rgb, LUMA) - dot(textureSampleLevel(scene, clamped, here - step_, level).rgb, LUMA)) * COUNTS[i];
    if (i == 1) { fine = rises; }
  }
  // The hills as a whole: which side of them faces it, and what lies in their shadow. That gets shorter as the light climbs.
  let shadow = mix(stands_.z, stands_.w, smoothstep(LOW, UP, its.around.y));
  let faces = clamp(.52 - rises, .06, 1.5) * mix(.30, 1.70, stands_.y) * (1. - .86 * shadow);
  // While the land is black, its crests catch a thin edge of the red over there, less the farther away they are. What is broad stays black.
  let edges = max(its.around.x - 1., 0.) * smoothstep(.09, .30, -fine) * smoothstep(.30, .56, stands_.y) * (1. - .8 * shadow) / (1. + pow(b.z / 265., 3.));
  // The light paints the land anew in its own hue, and what is drawn there stays as light and shade. Where there is little of it, it only tints what is pale.
  let hue = its.glare / strong; let x = front_(b.z); let edge = its.blast.w * (exp(-3. * x * x) * .34 + exp(-22. * (x - .25) * (x - .25)) * 1.1);
  let much = 1. - exp(-strong * (2.6 * falls * faces + edge));
  let painted = hue * clamp(.10 + 1.42 * light + .34 * (faces - .52), 0., 1.) + (1. - hue) * smoothstep(.62, 1.05, light + .30 * much) * .55;
  return mix(own, painted, much * smoothstep(-.12, .34, light + .55 * much)) + vec3f(.66, .022, .030) * edges;
}`;
