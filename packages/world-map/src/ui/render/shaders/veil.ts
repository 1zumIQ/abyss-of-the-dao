/**
 * The clouds before the map part when it opens: from the middle outwards, in soft banks that drift aside as they thin out, and with a
 * breath of light along the rim where the world begins to show.
 */
export const VEIL = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let aspect = frame.pixels / max(frame.pixels.x, frame.pixels.y); let spot = (in.at - .5) * aspect;
  let out = length(spot * vec2f(1., 1.35)); let away = spot / max(out, .001);
  // Two layers of cloud, the nearer of which is carried off faster.
  let far = textureSampleLevel(grainMap, tiled, spot * .62 - away * its.opened * .05 + .31, 1.);
  let near = textureSampleLevel(grainMap, tiled, spot * 1.35 - away * its.opened * .13 + far.rg * .11, 0.);
  let bank = far.b * .62 + near.g * .38;
  let front = its.opened * 1.14 - .24;
  let left = smoothstep(-.02, .32, out + (bank - .5) * .44 - front);
  let rim = left * (1. - left) * 4.;
  let mist = mix(vec3f(.027, .047, .078), vec3f(.20, .235, .27), rim * (.25 + .75 * near.r)) + vec3f(.10, .075, .03) * rim * rim * far.g;
  return vec4f(mist, 1.) * left;
}
`;
