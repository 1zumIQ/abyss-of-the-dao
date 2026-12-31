import { EMBERS_SHEET, FIRE_LIGHT, FIRE_REACH, FIRES, sheetOf, type Flipbook } from '../../art/dragon';
import { COOLS, DIES, WAKING } from '../../life/dragon';
import { constants, float } from './numbers';
import type { Stages } from './source';
import { RECTANGLE } from './tiles';

/** The colour of a fire. Little of its light is dark crimson, more of it vermilion and amber, and only where much of it lies one over the other it is pale gold, never lemon. */
const HUES = `
fn fiery(light: f32, heat: f32) -> vec3f { return 1. - exp(-pow(light, 1.45) * 2.1 * mix(vec3f(1., .075, .014), vec3f(1., .55, .165), clamp((heat - .10) / .55, 0., 1.))); }
/** Fire over paint, of which it swallows more of the blue than of the red. */
fn before(paint: vec3f, light: f32, heat: f32) -> vec4f {
  let cover = clamp(light * .5, 0., 1.); let fire = fiery(light, heat); let kept = paint * (1. - cover * vec3f(.42, .80, .92));
  return vec4f(kept + fire * (1. - kept) - paint * (1. - cover * .92), cover * .92);
}`;

/** Frames a second in which a fire catches, and in which it burns. So large a fire burns slowly. */
const [CATCHES_AT, BURNS_AT] = [25, 15];
/** Plays a fire that was worked out beforehand, as `tooling/dragon/flames.py` lays it on its sheet. Between two frames, what burns is drawn along from the one and back from the other. */
const played = (fire: Flipbook) => {
  const { frame: [across, down], flow, columns, catches, round, beyond } = fire;
  const { width, height, frames, most } = sheetOf(fire);
  return `
${constants({ columns, catches, round, most, top: frames, beyond: beyond / across, catches_at: CATCHES_AT, burns_at: BURNS_AT })} const SHEET = vec2f(${width}., ${height}.); const FRAME = vec2f(${across}., ${down}.); const FLOW = vec2f(${flow[0]}., ${flow[1]}.);
/** Where the sheet holds a spot of a frame. */
fn held(cell: f32, at: vec2f) -> vec2f { return (vec2f(wrapped(cell, COLUMNS), floor(cell / COLUMNS)) + clamp(at, vec2f(.004), vec2f(.996))) * FRAME / SHEET; }
/** How far what is at a spot of a frame runs until the next one, as a share of the frame. */
fn runs(cell: f32, at: vec2f) -> vec2f {
  let spot = vec2f(wrapped(cell, MOST), floor(cell / MOST)) * FLOW + vec2f(0., TOP) + clamp(at * FLOW, vec2f(.5), FLOW - .5);
  return (textureSampleLevel(picture, clamped, spot / SHEET, 0.).rg - .502) * vec2f(${float(2 * FIRE_REACH)}, -${float(2 * FIRE_REACH)});
}
/** The root of the light is what the sheet holds, so that its dark parts are fine. */
fn lights(c: vec3f) -> vec3f { return vec3f(c.r * c.r * ${float(FIRE_LIGHT)}, c.g, c.b * c.b * ${float(FIRE_LIGHT)}); }
/** What burns at a spot so many seconds after the fire has caught: its light, its heat, and the light of what burns farther back. */
fn burning(at: vec2f, age: f32, first: f32, level: f32) -> vec3f {
  let caught = age - CATCHES / CATCHES_AT; let frames = max(0., CATCHES + caught * select(CATCHES_AT, BURNS_AT, caught > 0.)); let whole = floor(frames); let part = frames - whole;
  let one = select(whole, CATCHES + wrapped(whole - CATCHES, ROUND), whole >= CATCHES); let two = select(one + 1., CATCHES, one + 1. >= CATCHES + ROUND);
  let a = textureSampleLevel(picture, clamped, held(first + one, at - runs(first + one, at) * part), level).rgb; let b = textureSampleLevel(picture, clamped, held(first + two, at + runs(first + two, at) * (1. - part)), level).rgb;
  return mix(lights(a), lights(b), part);
}
/** The level of the sheet that has as many pixels as a frame shows. */
fn fine(shown: f32) -> f32 { return max(0., log2(f32(textureDimensions(picture).x) / COLUMNS / max(shown, 1.))); }`;
};

/** The light of the fire in its eyes on the bones around them, as it was painted into the map. It creeps out from the depth of the eye, along the cracks, and is as unsteady as fire. */
const LIT = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = frame.time; let away = (in.at - its.eye) * abs(its.area.zw) / frame.scale;
  let grain = textureSample(grainMap, tiled, away * .011 + vec2f(t * .03, -t * .07)); let far = length(away) / 150. + (grain.r - .5) * .30;
  let flickers = .84 + .26 * (textureSample(grainMap, tiled, vec2f(t * .43, .31)).r - .5) + .34 * (grain.g - .5) * smoothstep(.10, .5, far);
  let c = textureSample(picture, clamped, in.at); let glows = smoothstep(0., .30, its.crept * 1.30 - far) * clamp(flickers, 0., 1.) * its.amount;
  // What only begins to glow is crimson, and gold comes last. Bone that is merely lit keeps its own colour.
  let gold = max(glows, smoothstep(.30, .65, c.b / max(c.r, .01)));
  return vec4f(c.rgb * vec3f(1., mix(.32, 1., gold), mix(.10, 1., gold)), c.a) * glows;
}`;

/** The fire in the eyes. The bone before and around it hides what the last cell of its sheet says, and is lit by it. As it dies, only what burns most is left. */
const BLAZE = `
${HUES}
${played(FIRES.eyes)}
fn paint(at: vec2f) -> vec3f { return textureSampleLevel(scene, clamped, at / frame.pixels, 0.).rgb; }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let t = frame.time; let shows = textureSampleLevel(picture, clamped, held(CATCHES + ROUND, in.at), 0.).rg; let level = fine(its.area.z);
  // It never burns twice in quite the same way.
  let sways = textureSampleLevel(grainMap, tiled, vec2f(in.at.x * .23, in.at.y * .31 + t * .11), 2.5).rg - .5; let at = in.at + sways * vec2f(.035, .020) * smoothstep(.95, .35, in.at.y);
  let c = burning(at, its.age, 0., level); let light = c.r * shows.r + c.b * shows.g;
  let left = max(light - (1. - its.burns) * 1.35, 0.) * mix(.55, 1., its.burns);
  let was = paint(pixelOf(in.position)); let wide = burning(in.at, its.age, 0., max(level, 4.6)); let shine = was * vec3f(1., .44, .15) * (wide.r + wide.b) * its.burns * .85;
  let fire = before(was, left, c.g * mix(.62, 1., its.burns));
  return (fire + vec4f(shine * (1. - fire.a), 0.)) * its.amount;
}`;

/** When the fire that runs through a body gets to a spot of it, and when it sinks there. */
const WAVE = `
${constants({ runs_from: WAKING.runs[0], runs_for: WAKING.runs[1] - WAKING.runs[0], sinks_from: WAKING.sinks[0], sinks_for: WAKING.sinks[1] - WAKING.sinks[0], dies: DIES, cools: COOLS })}
fn since(late: f32) -> vec2f { return vec2f(its.since - RUNS_FROM - RUNS_FOR * late, its.since - SINKS_FROM - SINKS_FOR * (1. - late)); }`;

const { light: LIGHT, late: LATE } = EMBERS_SHEET;
/** Embers in the old bones, and threads of fire where bones are gone. They flare up as the fire gets there, breathe, and cool from gold to crimson. The map says how late that is, and how much of the light belongs to what is gone. */
const EMBERS = `
${WAVE}
${constants({ light: LIGHT[1] / (LIGHT[1] + LATE[1]), map: LATE[0] / LIGHT[0] })}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let map = textureSampleLevel(picture, clamped, vec2f(clamp(in.at.x, .004, .996) * MAP, mix(LIGHT, 1., clamp(in.at.y, .01, .99))), 0.);
  let size = abs(its.area.zw) / frame.scale; let t = frame.time; let grain = textureSample(grainMap, tiled, in.at * size * vec2f(.0042, .0058) + vec2f(t * .012, -t * .030)); let slow = textureSample(grainMap, tiled, in.at * size * .0016 + vec2f(-t * .010, t * .017));
  let ages = since(map.r + (grain.b - .5) * .045); if (ages.x <= 0.) { return vec4f(0.); }
  let cooled = clamp(ages.y / COOLS, 0., 1.); let burns = smoothstep(0., .5, ages.x) * (1. - smoothstep(.25, 1., cooled)); let front = exp(-ages.x * 2.1) * smoothstep(0., .12, ages.x);
  // What is gone flashes up as the fire passes, and is hardly more than a memory after that.
  let stays = mix(1., .24 + .76 * exp(-max(ages.x - .5, 0.) * .75), map.g);
  let c = textureSample(picture, clamped, in.at * vec2f(1., LIGHT)).rgb; let heat = (burns * (.84 + .85 * (grain.r - .5) + .50 * (slow.g - .5)) + front * .8) * stays;
  let light = pow(c, vec3f(1., 1. + cooled * .7, 1. + cooled * 1.4)) * max(heat, 0.);
  // Red light alone would turn pale bone pink, so what glows gives back less of the blue and the green.
  let glows = min(light.r * 1.1, .9); let paint = textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, 0.).rgb;
  return vec4f(light + paint * glows * vec3f(1., .42, .12), glows) * its.amount;
}`;

/** Fire along the edges of the bones, which catches where the wave gets to, and sinks before it dies. */
const FLAMES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) late: vec2f, @location(2) @interpolate(flat) wide: f32 }
@vertex fn vertex(@location(0) place: vec4f, @location(1) more: vec3f) -> Between { return Between(clip(its.origin + place.xy * frame.scale), place.zw, more.xy, more.z * frame.scale); }`;
const FLAME = `
${HUES}
${WAVE}
${played(FIRES.bones)}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let ages = since(in.late.x); let burns = smoothstep(0., .1, ages.x) * (1. - smoothstep(0., DIES, ages.y)); if (burns <= 0.) { return vec4f(0.); }
  let up = in.at.y / mix(.6, 1., burns); let c = burning(vec2f(mix(BEYOND, 1. - BEYOND, fract(in.at.x)), 1. - up), ages.x, 0., fine(in.wide)) * step(up, 1.);
  // It has no foot, but grows out of the glow of the bone.
  let left = max(c.r - (1. - burns) * 1.3, 0.) * mix(.5, 1., burns) * smoothstep(0., .7, in.late.y) * smoothstep(.02, .17, up);
  return before(textureSampleLevel(scene, clamped, pixelOf(in.position) / frame.pixels, 0.).rgb, left, c.g * mix(.6, 1., burns)) * its.amount;
}`;

export const STAGES = {
  lit: [RECTANGLE, LIT], blaze: [RECTANGLE, BLAZE], embers: [RECTANGLE, EMBERS], flames: [FLAMES, FLAME],
} satisfies Stages;
