import { AIRED } from './explosion-spell';
import { EDGES } from './numbers';
import type { Stages } from './source';

/** One of the drawings of 苏灿灿, turned about her heels, with some room around it for her shadow. All of it is told in pixels of her sheet, from the middle between her feet to the right and up. */
const FIGURES = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between {
  let p = mix(vec2f(-its.foot.x - 40., its.foot.y - its.box.w - 30.), vec2f(its.box.z - its.foot.x + 40., its.foot.y + 8.), corner); let q = p - vec2f(its.heels, 0.);
  return Between(clip(its.origin + (vec2f(q.x * its.turn.x - q.y * its.turn.y, q.x * its.turn.y + q.y * its.turn.x) + vec2f(its.heels, 0.)) * its.unit), p);
}`;

/**
 * She is lit as the ridge is: softly by the sky, dark in the dusk, and by the fire from over there along every edge that looks that way. With \`only\` 1 nothing but her hands is drawn, over what they hold.
 */
const FIGURE = `
${EDGES}
${AIRED}
fn drawing(p: vec2f, level: f32) -> vec4f {
  let q = vec2f(p.x + its.foot.x, its.foot.y - p.y);
  if (any(q < vec2f(0.)) || any(q > its.box.zw)) { return vec4f(0.); }
  return textureSampleLevel(picture, clamped, (its.box.xy + clamp(q, vec2f(.5), its.box.zw - .5)) / its.sheet, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let p = in.at; let level = clamp(log2(f32(textureDimensions(picture).x) / its.sheet.x * frame.grain.x / its.unit), 0., 3.); var body = drawing(p, level);
  if (its.only > .5) {
    let near = min(distance(p, its.hands.xy), distance(p, its.hands.zw)); body *= smoothstep(19., 15., near);
  }
  let shows = its.only < .5 && its.shade > 0.;
  if (body.a <= .003 && !shows) { discard; }
  if (body.a > .003 && (its.air.a > .001 || dot(its.air.rgb, vec3f(1.)) > .001)) {
    // Where a few pixels towards the light there is nothing of her any more, it falls on an edge.
    let way = its.toward; let edge = body.a * (1. - drawing(p + way * 4.5, level).a); let broad = body.a * (1. - .5 * drawing(p + way * 15., level + 1.).a - .5 * drawing(p + way * 28., level + 1.).a);
    // What shines from the ground under her lights her boots most, and her face hardly at all.
    let low = max(-way.y, 0.) * (1. - smoothstep(0., .80, p.y / its.box.w)) * 1.3;
    body = vec4f(aired(body.rgb / body.a, .22 + low + (1. + low) * (1.0 * broad + 2.4 * edge) / body.a) * body.a, body.a);
  }
  if (shows) {
    // A pool of shade under her boots, and what she keeps off the ground of the light of the sky.
    let pool = smoothstep(1., .15, length((p - vec2f(3., -1.)) / vec2f(66., 11.))); let h = max(-p.y, 0.) / .20; let thrown = drawing(vec2f(p.x - .55 * h, h), max(2.6, level)).a * smoothstep(1., -3., p.y) * max(0., 1. - h / 190.);
    body += vec4f(.040, .070, .080, 1.) * (max(.62 * pool, .34 * thrown) * its.shade) * (1. - body.a);
  }
  return body * vec4f(vec3f(edged(pixelOf(in.position) / frame.pixels)), 1.) * its.amount;
}`;

export const STAGES = {
  figure: [FIGURES, FIGURE],
} satisfies Stages;
