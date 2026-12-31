import { LUMA } from './numbers';

/**
 * Light that falls through the clouds on what the reader points at. It lifts whatever moves there by its own colour, and what is
 * bright already the least. It has no edge: it thins out into the ground around, where the clouds let through now more and now less.
 */
export const SPOTLIGHT = `
${LUMA}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let cloud = textureSampleLevel(grainMap, tiled, in.at * .7 + vec2f(.012, .005) * frame.time, 0.).r + .5;
  // It opens from the mark, and draws back to it.
  let come = smoothstep(0., 1., its.come * 1.8 - distance(in.at, its.mark) * 1.6);
  let light = smoothstep(0., 1., textureSampleLevel(picture, clamped, in.at, 0.).r * cloud) * come;
  // The colour around a pixel, so that nothing painted shows through what moves over it, and what stands out bright from it.
  let spot = pixelOf(in.position) / frame.pixels; let finest = log2(frame.detail);
  let paint = textureSampleLevel(scene, clamped, spot, finest + 3.).rgb;
  let bright = max(dot(paint, LUMA), dot(textureSampleLevel(scene, clamped, spot, finest + .8).rgb, LUMA));
  let hue = paint / max(max(paint.r, paint.g), max(paint.b, .05));
  return vec4f(light * .7 * (1. - min(1.12 * bright, 1.)) * vec3f(1.08, 1., .86) * (.55 + .6 * hue), 0.);
}
`;
