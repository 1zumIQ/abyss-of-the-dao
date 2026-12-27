import { OPEN } from './living';

/** One pressure stroke between the two ends, bowed across its chord. Even a hair keeps a pixel of room on either side. */
export const BRUSH = `
struct Between {
  @builtin(position) position: vec4f,
  @location(0) along: vec3f,
  @location(1) sizes: vec4f,
  @location(2) colour: vec4f,
  @location(3) sun: vec2f,
}
@vertex fn vertex(@location(0) corner: vec2f, @location(1) ends: vec4f, @location(2) brush: vec4f, @location(3) colour: vec4f) -> Between {
  let chord = (ends.zw - ends.xy) * frame.scale;
  let span = max(length(chord), .001);
  let way = select(vec2f(1., 0.), chord / span, span > .001);
  let sizes = vec4f(brush.xyz * frame.scale, brush.w);
  let margin = max(sizes.x, sizes.y) + 2.;
  let q = vec2f(mix(-margin, span + margin, corner.x), (2. * corner.y - 1.) * (margin + abs(sizes.z)));
  let across = vec2f(-way.y, way.x);
  let p = its.origin + ends.xy * frame.scale + way * q.x + across * q.y;
  let sun = vec2f(-.8, .6);
  return Between(clip(p), vec3f(q, span), sizes, colour, vec2f(dot(sun, way), dot(sun, across)));
}`;

export const INK = `
var<private> pixel: vec2f;
${OPEN}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  pixel = pixelOf(in.position);
  let p = (pixel - its.origin) / frame.scale;
  let t = clamp(in.along.x / in.along.z, 0., 1.);
  let off = in.along.xy - vec2f(t * in.along.z, 4. * in.sizes.z * t * (1. - t));
  let radius = mix(in.sizes.x, in.sizes.y, t);
  let wet = in.sizes.w;
  let grain = textureSampleLevel(grainMap, tiled, in.along.xy / frame.scale * vec2f(.016, .06), 0.).rg - .5;
  let d = length(off * vec2f(mix(1.5, 1., wet), 1.));
  let edge = max(1., .12 * frame.scale);
  let dry = smoothstep(radius + edge, radius - edge, d + grain.x * .65) * min(radius * 2. / edge, 1.);
  let wash = smoothstep(radius + .5, 0., d - grain.x * radius * .37) * (.96 + grain.y * .55);
  var cover = mix(dry, wash, wet);
  // The head goes through the bank before the boots. Break its edge with the light in the painted mist.
  if (p.y < -3.) {
    let cloud = textureSampleLevel(scene, clamped, pixel / frame.pixels, 2.).g;
    let bank = textureSampleLevel(grainMap, tiled, p * .055, 0.).b;
    cover *= smoothstep(-9., -4., p.y - 7. * (cloud - .68) + (bank - .5) * 2.2);
  }
  if (its.far > .4) { cover *= open(1. - its.far); }
  // The upper left edge of a fold catches the same warm light as the eaves. Its far side turns into blue shadow.
  let side = dot(off, in.sun) / max(radius, 1.);
  let edgeLight = smoothstep(.25, .92, side) * .22;
  let cloth = mix(in.colour.rgb * (.91 + .21 * clamp(side, -1., 1.) + grain.y * .22), vec3f(1., .92, .71), edgeLight);
  let tone = mix(cloth, in.colour.rgb, wet);
  return vec4f(tone, 1.) * (cover * in.colour.a * its.amount * (1. - .4 * its.far));
}`;
