/** Dry sand, and loose snow like it: it pours over an edge and frays into dust, creeps along its ripples and blows over the crests in gusts. */
export const SAND = `
/** Patterns that run for ever lie along one of 32 ways, so a bend in the stream never drags them. */
const float WAYS = 32.;
/** The angle of a way by its number. Due west is reached from both sides, as 16 and as -16, and has to be the same way. */
float angleOf(float way) { return mod(way, WAYS) * 6.2832 / WAYS; }

/** Where a pixel lies along and across a way, in CSS pixels that keep their size from one zoom level to the next. */
vec2 alongAcross(float angle, float zoom) {
  vec2 d = vec2(cos(angle), sin(angle));
  return vec2(dot(ground, d), dot(ground, vec2(-d.y, d.x))) * COARSEST * exp2(floor(level) + zoom) / ratio;
}
/** Noise drawn out along a way and running along it: \`size\` pixels to a repeat across, \`long_\` times as many along. */
float combedAlong(float angle, vec2 size, float speed) {
  float sharp = log2(256. / (size.y * ratio));
  vec2 found;
  for (int i = 0; i < 2; i++) {
    vec2 q = alongAcross(angle, float(i));
    // Leaning the rows against each other hides that the noise repeats.
    found[i] = textureLod(grainMap, vec2((q.x - time * speed) / size.x + q.y * .382 / size.y, q.y / size.y) + angle * vec2(1.7, 2.9), sharp + float(i)).r;
  }
  return mix(found.x, found.y, fract(level));
}
/** The same along any way, about 0. It lies in the nearest of 32 ways, so a bend never drags it. */
float combed(vec2 way, vec2 size, float speed) {
  float turn = atan(way.y, way.x) * WAYS / 6.2832, low = floor(turn), next = smoothstep(.25, .75, turn - low), found = -.5;
  if (next < 1.) found += (1. - next) * combedAlong(angleOf(low), size, speed);
  if (next > 0.) found += next * combedAlong(angleOf(low + 1.), size, speed);
  return found;
}
/** Single grains that fall in rows, each row at its own speed. \`often\` is the share of places that hold one. */
float grains(vec2 way, vec2 size, float speed, float often) {
  float angle = angleOf(floor(atan(way.y, way.x) * WAYS / 6.2832 + .5));
  vec2 found;
  for (int i = 0; i < 2; i++) {
    vec2 q = alongAcross(angle, float(i)) / size;
    float row = floor(q.y);
    vec4 own = fract(sin(row * vec4(12.9898, 78.233, 37.719, 93.989) + angle * 7.) * 43758.5453);
    q.x += own.x * 31. - time * speed / size.x * (.75 + .5 * own.y);
    vec2 one = fract(sin(vec2(dot(vec2(floor(q.x), row), vec2(127.1, 311.7)), dot(vec2(floor(q.x), row), vec2(269.5, 183.3)))) * 43758.5453);
    vec2 d = vec2(fract(q.x) - .5, (fract(q.y) - .5 - (own.z - .5) * .5) * 2.4);
    found[i] = step(1. - often, one.x) * smoothstep(1., 0., abs(d.y)) * smoothstep(-.5, .38, d.x) * smoothstep(.5, .38, d.x) * (.4 + .6 * one.y);
  }
  return mix(found.x, found.y, fract(level));
}

/** Sand that falls: threads and single grains, uneven swells that travel down with them, and dust where they end. */
vec3 falling(vec3 c, vec2 way, float pace) {
  float gold = smoothstep(.03, .20, c.r - c.b), quick = smoothstep(.45, .75, pace);
  vec2 slow = vec2(0.), fast = vec2(0.);
  // At the lip it still bends too sharply for long threads.
  if (quick < 1.) slow = vec2(combed(way, vec2(230., 24.), 110.) * .5, grains(way, vec2(17., 3.), 120., .15));
  if (quick > 0.) fast = vec2(combed(way, vec2(420., 24.), 300.), grains(way, vec2(34., 3.), 320., .13));
  vec2 run = mix(slow, fast, quick);
  float swell = smoothstep(.25, .75, grain(ground * vec2(1.6, .5), 300., vec2(.004, .24) * time).b) - .5;
  // Where the stream thins, the dark behind it shows.
  vec3 behind = textureLod(scene, at, 6.).rgb;
  float before = gold * smoothstep(.04, .30, dot(c - behind, LUMA));
  c = mix(c, behind + (c - behind) * (.8 + .6 * swell), before) * (1. + gold * run.x * .8);
  // Around it and past its end hangs dust: it sinks slowly, curls and goes dark. The void is blue, so the least gold above a spot tells.
  vec2 stray = (calm(ground, 340., vec2(.022, .060) * time).rg - .5) * 64.;
  vec3 over = textureLod(scene, here + (stray + vec2(0., 30.)) * ratio / pixels, 4.2).rgb, higher = textureLod(scene, here + (stray * 1.6 + vec2(0., 88.)) * ratio / pixels, 5.).rgb;
  float laden = smoothstep(-.02, .13, over.r - over.b), trace = smoothstep(-.09, .06, higher.r - higher.b);
  vec4 puffs = grain((ground + stray * ratio * camera.z) * vec2(1.25, .8), 190., vec2(-.016, .17) * time);
  float dust = max(laden * .8, trace * .75) * (1. - gold) * smoothstep(.36, .82, puffs.g * .6 + puffs.b * .4) * smoothstep(.45, .75, pace);
  c = 1. - (1. - c) * (1. - vec3(1., .74, .42) * dust * .47);
  return c + gleam(over) * run.y * max(gold, laden * .45) * (.40 + .3 * swell);
}

/** Sand or snow on the ground: grains creep along its ripples, fastest at a lip, and in gusts with calm between them a low veil of it streams over the crests and trails off the ridges. */
vec3 blown(vec3 c, vec2 way, float much, float pace) {
  // A front runs over the land every ten seconds or so.
  float gust = smoothstep(.49, .67, stream(ground * vec2(1., 1.5), 2300., vec2(.078, .008)).r) * calmed, lip = smoothstep(.18, .32, pace);
  // Where there is most of it, it is in the air already, unless it is about to fall.
  if (known > .01) c *= 1. + known * combed(way, vec2(300., 26.), 46.) * mix(min(much, 1. - much) * (.14 + .40 * gust), .55 * much, lip);
  // Between two gusts the ground lies clear and a little deeper.
  c *= 1. - .09 * min(much * 3., 1.) * (1. - gust);
  float smoke = gust * smoothstep(.04, .60, much) * (1. - lip);
  if (smoke <= .01) return c;
  vec3 around = textureLod(scene, at, 5.).rgb;
  // From afar all of it goes with the wind, and one noise is enough.
  float torn = known < .99 ? smoothstep(.30, .80, grain(ground * vec2(.23, 1.), 130., vec2(-.37 * wind, 0.) * time).g) : 0.;
  if (known > .01) torn = mix(torn, smoothstep(-.20, .30, combed(way, vec2(560., 130.), 210.)) * (1. + .9 * combed(way, vec2(260., 34.), 290.)), known);
  return mix(c, 1. - (1. - around) * (1. - around * .9), smoke * (.07 + .58 * torn));
}

/** Sand of the western desert and snow of the north where no map knows them, told by their colour. */
float loose() {
  bool desert = ground.x < -1330. && abs(ground.y) < 1850.;
  if (!desert && (wind > 0. || abs(ground.x) > 1750.)) return 0.;
  vec3 near = textureLod(scene, here, 2.5).rgb;
  float dye = near.r - near.b, light = dot(near, LUMA);
  float dry = desert ? smoothstep(.08, .20, dye) * (1. - smoothstep(.54, .66, dye / max(near.r, .01))) * smoothstep(.30, .52, light) : smoothstep(.50, .74, light);
  return .38 * dry * smoothstep(.4, 2., level);
}
/** The maps say how much of it lies at a spot, and where it does, in place of a stream, which way it runs: half as long at rest as at full pace. They take over slowly as the reader comes closer. */
vec3 drySand(vec3 c) {
  float sure = known * smoothstep(1.4, 2.8, level), much = mix(sure < .99 ? loose() : 0., texture(air, here).b, sure) * alive;
  if (much <= .01) return c;
  vec2 way = mix(vec2(70. * wind, 0.), texture(motion, here).rg * 255. - 128., sure);
  float pace = length(way) / 63.5 - 1., falls = smoothstep(.35, .8, -way.y / max(length(way), 1.)) * smoothstep(.2, .34, pace);
  if (falls < .99) c = mix(blown(c, way, much, pace), c, falls);
  if (falls > .01) c = mix(c, falling(c, way, pace), much * falls);
  return c;
}
`;
