/** The wind that leaves and cloth share. */
export const WIND = `
/** Which way the wind blows over a spot: 1 east, over the northern snow -1 west, and less where the two meet. */
float windOver(vec2 ground) { return clamp((abs(ground.y - 3050.) - 1350.) / 70., -1., 1.); }
/**
 * How hard the wind blows over a spot of the ground, from 0 to 1. Soft fronts travel over the land and
 * leave calm behind them: to the east, and over the northern snow to the west.
 */
float gust(vec2 ground) {
  float way = windOver(ground) < 0. ? -1. : 1.;
  vec2 q = vec2(ground.x - way * 24. * time, ground.y + 5. * time);
  float front = textureLod(grainMap, q / vec2(640., 1300.), 3.).r;
  float flurry = textureLod(grainMap, vec2(q.x - way * 11. * time, q.y) / vec2(210., 340.) + .37, 2.).g;
  return smoothstep(.40, .74, front * .68 + flurry * .32);
}
`;

/** What gives way to the wind bends with it. */
export const MOVEMENT = `
${WIND}
/** How far leaves and soft things give way here, from 0 at the root to 1 at the freest end, and how hard the wind blows. */
float soft, blow;

/** How far the wind has bent the paint at a pixel. */
vec2 bent() {
  soft = texture(things, at).r * alive;
  if (soft <= .01) return vec2(0.);
  blow = gust(ground);
  // Every part has a moment of its own; within a plant the motion runs from the root to the free ends.
  float own = grain(ground, 210., vec2(0.)).b * 9., time_ = time * 1.9 + own - soft * 4.;
  float swing = .62 * blow + .38 * (sin(time_) * .6 + sin(time_ * 1.63 + own) * .4) * (.25 + blow);
  vec2 shift = vec2(swing, -.22 * swing * swing) * soft * .34 / camera.z;
  // Beyond the frame nothing is painted, so at its edge the paint stays where it is.
  vec2 edge = min(px, pixels - px);
  return shift * smoothstep(0., 1., min(edge.x, edge.y) / (2. * abs(shift.x) + 1.));
}
/** A gust turns the leaves, and their pale undersides catch the light. A smooth meadow has none to turn: only what is painted leaf by leaf shows it. */
vec3 rustle(vec3 c) {
  if (soft <= .01) return c;
  float fine = 1. + log2(ratio), broad = dot(textureLod(scene, here, fine + 2.5).rgb, LUMA);
  float drawn = smoothstep(.04, .20, abs(dot(textureLod(scene, here, fine).rgb, LUMA) - broad) / (broad + .08)) * smoothstep(.03, .3, soft);
  float leaf = grain(ground, 58., vec2(.05, .01) * time).r - .42, light = dot(c, LUMA);
  return c * (1. + drawn * (.16 * (blow - .3) + .9 * leaf * blow * (1. - light)));
}
`;
