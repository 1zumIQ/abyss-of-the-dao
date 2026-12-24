/**
 * Glints take turns: the ground is cut into squares, blocks of so many squares a side, and in every round each square of a
 * block has a glint of its own time, so that two of them never come up close together. A stride without a common divisor
 * with the number of squares sends them to and fro over the block.
 */
export const GLINTS = { square: 30, block: 4, stride: 7, round: 17 };

/** Light that breathes, stands over a place, flares with a strike or spreads into the air. */
export const LIGHT = `
uniform vec4 place[16];       // x, y, radius in pixels, effect
uniform vec4 tint[16];        // colour, strength
uniform vec4 flash[4];        // x, y, radius in pixels, brightness
uniform vec3 flashHue[4];

/**
 * Lamps and lit windows, each by itself: a flame is never still, a window breathes, and one in twelve sleeps for a while.
 * A lamp that sinks grows warmer, not grey: it keeps two thirds of its light, on snow more of it, and is never darker than what is around it.
 */
vec3 lamps(vec3 c) {
  // From the view of a whole place a lamp is a point or two, so there it swings farther to be felt at all.
  float high = level - log2(ratio), far = smoothstep(6.4, 4.6, high) * smoothstep(1.8, 3.8, high), lamp = min(texture(things, here).g * alive * (1. + 2.2 * far), 1.);
  if (lamp <= .02) return c;
  // Close neighbours differ; from afar, where lamps run together, whole quarters do.
  float near = min(high, 5.), k = .08 * exp2(floor(near)) / 410.;
  vec4 own = mix(textureLod(grainMap, ground * k, 0.), textureLod(grainMap, ground * k * 2., 0.), fract(near));
  // Close up one lamp is many pixels, and all of it must burn alike.
  vec4 row = own * 2.3 * mix(1., .2, smoothstep(3.5, 5., near));
  // The grain repeats itself: only a way that crosses it aslant does not soon come round to the same flicker.
  float flame = textureLod(grainMap, row.rg + time * vec2(.29, .18), 0.).r * .45 + textureLod(grainMap, row.gr + time * vec2(-.23, .41), 0.).g * .35 + textureLod(grainMap, row.rg + time * vec2(.61, -.97), 0.).a * .20;
  float window = textureLod(grainMap, row.rg + time * vec2(.071, .044), 0.).b * .6 + textureLod(grainMap, row.gr + time * vec2(-.038, .066), 0.).a * .4;
  float asleep = smoothstep(.90, .94, textureLod(grainMap, row.ba * 1.35 + time * vec2(.011, .0068), 0.).a);
  // The one that sleeps sinks lowest; the others only flicker, and a whole quarter seen from afar no more than breathes.
  float light = (.18 + .82 * mix(smoothstep(.0, .55, window), smoothstep(.28, .72, flame), smoothstep(.36, .52, own.a) * (1. - .8 * far))) * (1. - asleep), heart = smoothstep(.5, .95, lamp);
  // One lamp has one hue: that of its brightest paint, as far as it outshines its surroundings, be they night or snow.
  float unit = max(-log2(camera.z), 0.);
  vec4 self = vec4(0.);
  for (int i = 0; i < 5; i++) {
    vec2 spot = here + vec2(ivec2(i == 1, i == 2) - ivec2(i == 3, i == 4)) * 1.2 / camera.z / pixels;
    self += vec4(textureLod(scene, spot, unit).rgb, 1.) * pow(texture(things, spot).g, 2.);
  }
  vec3 wide = textureLod(scene, here, unit + 2.).rgb, hue = max(self.rgb / self.a - wide * .7, .02);
  hue = max(hue / max(hue.r, max(hue.g, hue.b)), .15);
  float full = dot(c, LUMA), least = min(full, max(full * mix(.667, .9, smoothstep(.40, .65, dot(wide, LUMA))), dot(wide, LUMA) * 1.04));
  vec3 sunk = c * mix(hue, vec3(1.), .62);
  sunk = min(sunk * least / max(dot(sunk, LUMA), .01), 1.);
  c = mix(c, mix(sunk, c * 1.08, light), heart);
  return 1. - (1. - c) * (1. - min(hue * (c * .75 + .06) * lamp * light * (.8 + 1.1 * far), 1.));
}
/** Coals, lamps and lava breathe. */
vec3 embers(vec3 c) {
  float ember = there.g * hot;
  float breath = (grain(ground, 300., vec2(.02, -.045) * time).r * 1.25 - .4) * ember * (1. - smoothstep(.72, .92, dot(c, LUMA)) * .8);
  c = 1. - (1. - c) * (1. - c * max(breath, 0.) * .8);
  return lamps(c * (1. + min(breath, 0.) * .5));
}

/** The light of each place, as its lore describes it. */
vec3 placeLights(vec3 c) {
  for (int i = 0; i < 16; i++) {
    vec4 p = place[i];
    if (p.z <= 0.) break;
    vec2 d = px - p.xy;
    float r = length(d * vec2(1., 1.25)) / p.z;
    if (r >= 1.) continue;
    vec3 hue = tint[i].rgb;
    float strength = tint[i].a * smoothstep(1., .55, r), light = dot(c, LUMA);
    if (p.w < 1.5) {                      // light of one hue wanders over the place, now here and now there
      float same = smoothstep(.86, .985, dot(normalize(c + .001), normalize(hue)));
      vec2 q = d / p.z * .16 + float(i) * .37;
      float tide = smoothstep(.28, .78, texture(grainMap, q + vec2(time * .011, -time * .007)).r * .6 + texture(grainMap, q * 1.9 - vec2(time * .013, time * .009)).g * .4);
      c = 1. - (1. - c) * (1. - clamp(hue * same * light * (1. - light * .75) * strength * tide, 0., 1.));
    } else {                              // rays stand over a holy place, from no single point
      float turn = atan(d.y, d.x) / 6.2832;
      float ray = texture(grainMap, vec2(turn * 2., time * .005)).r * .62 + texture(grainMap, vec2(turn * 5., .4 - time * .008)).g * .38;
      float shaft = smoothstep(.40, .82, ray) * smoothstep(.05, .38, r) * smoothstep(-.25, .6, d.y / (length(d) + 1.));
      // On bright cloud a ray shows by its colour, elsewhere by its light.
      c = 1. - (1. - c * mix(vec3(1.), hue, min(shaft * strength * .42 * light * light, 1.))) * (1. - hue * shaft * strength * .5 * (1. - light * .5));
    }
  }
  return c;
}

/** Now and then a narrow glint runs over blades, gold or ice, here now and there later, brightest where the paint is. */
vec3 glints(vec3 c) {
  float edge = texture(things, here).b * alive;
  if (edge <= .03) return c;
  const float SQUARE = ${GLINTS.square.toFixed(1)}, BLOCK = ${GLINTS.block.toFixed(1)}, REST = ${GLINTS.round.toFixed(1)};
  vec2 square = floor(ground / SQUARE), seat = mod(square, BLOCK);
  float own = fract(sin(dot(square, vec2(12.9898, 78.233))) * 43758.5453), turn = time / REST + fract(${GLINTS.stride.toFixed(1)} * (seat.x + BLOCK * seat.y) / (BLOCK * BLOCK)), k = floor(turn), since = fract(turn) * REST;
  if (since > 1.3) return c;
  vec4 luck = fract(sin((own + k * .37) * vec4(127.1, 311.7, 74.7, 269.5)) * 43758.5453);
  vec2 way = vec2(cos(luck.x * 6.2832), sin(luck.x * 6.2832)), p = (fract(ground / SQUARE) - .5) * SQUARE - (luck.yz - .5) * 12.;
  float along = dot(p, way) - mix(-13., 13., since / 1.3), aside = dot(p, vec2(-way.y, way.x)), thin = max(1.1, 1.6 * ratio * camera.z);
  float glint = exp(-along * along / (thin * thin)) + .35 * exp(along / 3.) * step(along, 0.);
  glint *= exp(-aside * aside / 22.) * smoothstep(0., .3, since) * smoothstep(1.3, .9, since);
  return 1. - (1. - c) * (1. - clamp(gleam(c) * glint * edge * smoothstep(.12, .6, dot(c, LUMA)) * 1.5, 0., 1.));
}

/** A strike lights the clouds and the ground around it, and every edge that can flash has a light of its own now and then. */
vec3 flashes(vec3 c) {
  c = glints(c);
  for (int i = 0; i < 4; i++) {
    if (flash[i].w <= 0.) break;
    float d = distance(px, flash[i].xy) / flash[i].z;
    c += flashHue[i] * flash[i].w * exp(-d * d * 2.4) * (.05 + dot(c, LUMA) * .95);
  }
  return c;
}

/** Coloured light spreads into the air around it. */
vec3 spread(vec3 c) {
  vec3 near = textureLod(scene, at, 3.3).rgb * .45 + textureLod(scene, at, 4.6).rgb * .35 + textureLod(scene, at, 6.).rgb * .2;
  float high = max(near.r, max(near.g, near.b)), low = min(near.r, min(near.g, near.b));
  float glow = smoothstep(.22, .55, high - low) * smoothstep(.40, .85, high) * (near.b > near.r ? .26 : mix(.05, .36, there.g));
  c = 1. - (1. - c) * (1. - near * glow);
  // Where red is full already, more light would turn fire to lemon: it is golden at most, and only its white heart is brighter.
  return vec3(c.r, mix(c.g, min(c.g, c.r * mix(.80, 1., smoothstep(.18, .75, c.b))), there.g * smoothstep(.25, .5, c.r - c.b)), c.b);
}
`;
