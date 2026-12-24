/** Where mist hangs. */
export const MIST = `
/** What the map says of the mist at a spot, each from 0 to 1: painted cloud, and how much low mist hangs between things that stand in it. */
float cloudy, hazy;
/** How far the maps tell where it hangs. From afar the paint alone does. */
float mapped;
/** How far painted cloud is from anything solid, in 亿里 up to 16. */
float room;
/** How much of what a pixel shows is mist, from 0 to 1; \`step\` is how many pixels of the scene it stands for. */
float misty(float step) {
  // The maps take over slowly as the reader comes closer, so that nobody sees them arrive.
  mapped = known * smoothstep(1.4, 2.8, level);
  float mist = texture(air, here).r / max(known, .02);
  // Between .40 and .66 lies cloud. The value climbs through that range once more where low mist ends at a rock, but far more steeply.
  float gently = 1. - smoothstep(.10, .25, fwidth(mist) / (camera.z * step)), span = clamp((mist - .40) / .26, 0., 1.);
  cloudy = mapped * smoothstep(.30, .40, mist) * (1. - smoothstep(.68, .74, mist)) * gently;
  hazy = mapped * clamp((mist - .76) / .24, 0., 1.);
  room = cloudy * span * span * 16.;
  // From afar no map says where mist hangs, but it has no colour of its own and is paler than what lies around it. Heaven is all pale cloud.
  vec3 around = textureLod(scene, here, 6.).rgb, near = textureLod(scene, here, 2.5).rgb;
  float high = max(near.r, max(near.g, near.b)), low = min(near.r, min(near.g, near.b));
  float pale = max(smoothstep(-.03, .12, dot(near - around, LUMA)), heaven * smoothstep(.36, .60, dot(near, LUMA))) * (1. - smoothstep(.12, .30, high - low));
  return cloudy + hazy + (1. - mapped) * there.b * pale * (1. - there.r);
}
/**
 * Four smooth fields from -1 to 1 that wander along \`way\`, at \`pace\` CSS pixels a second at the closest zoom. Their heaps are \`size\` CSS pixels
 * wide at the closest zoom and smaller from afar, where the painted ones are as well.
 */
vec4 swell(vec2 spot, float size, vec2 way, float pace) {
  float part = fract(level);
  vec4 fields[2];
  for (int i = 0; i < 2; i++) {
    float n = floor(level) + float(i), wide = 4. * size * exp2((n - 7.) * .5) * sqrt(ratio);
    vec2 q = (spot * COARSEST * exp2(n) - way * pace * ratio * exp2((n - 7.) * .5) * time) / wide * 16. + .5, f = fract(q);
    fields[i] = textureLod(grainMap, (floor(q) + f * f * f * (f * (f * 6. - 15.) + 10.) - .5) / 16., 4.) * 2. - 1.;
  }
  return mix(fields[0], fields[1], part) / length(vec2(1. - part, part));
}
/** Which way steam rises at a spot, as the maps tell, or nothing where none does. */
vec2 rises() {
  vec2 up = texture(motion, here).rg * 2. - 1.;
  return up.y > .25 && cloudy > .01 ? normalize(up) : vec2(0.);
}
/** How far mist has rolled at a spot, as a share of 24 CSS pixels at the closest zoom, how much light its slope catches, and which moment of its own it has, all from -1 to 1. */
vec4 heaving() {
  float steams = step(.5, length(rises()));
  vec2 blows = steams > 0. ? vec2(.45, .89) : vec2(wind, .06);
  // The same field a quarter of a wave farther on: together they carry the paint round in circles.
  vec2 ahead = 135. * exp2((level - 7.) * .5) * sqrt(ratio) * camera.z * vec2(blows.x, blows.y * steams);
  float rise = swell(ground, 270., blows, 85.).r, lean = swell(ground + ahead, 270., blows, 85.).r;
  return vec4(-(vec2(lean * wind, rise * 1.15) * 14. + swell(ground, 90., blows, 60.).gb * 3.) / 24., rise * .6 + lean * .4, swell(ground, 560., vec2(0.), 0.).a);
}
`;

/** What hangs in the air: mist, clouds, the wall of heaven and the lights over the northern snow. */
export const AIR = `
/** Noise without the fine grain, and without creases however large it is drawn. */
vec4 calm(vec2 ground, float size, vec2 drift) {
  float k = COARSEST * exp2(floor(level)) / (size * ratio);
  vec4 fields[2];
  for (int i = 0; i < 2; i++) {
    vec2 q = (ground * k * float(i + 1) + drift) * 32. + .5, f = fract(q);
    fields[i] = textureLod(grainMap, (floor(q) + f * f * f * (f * (f * 6. - 15.) + 10.) - .5) / 32., 3.);
  }
  return mix(fields[0], fields[1], fract(level));
}

/** How much mist hangs at a pixel, and how much light its slope catches, from -1 to 1. */
float much, slope;
/** Whether it is steam, which goes a way of its own. */
bool steams;
/** The mist around a spot. Where there is hardly any, the little that was kept of its colour is too coarse to use, and a wider ground answers. */
vec4 nearby(vec2 q) {
  vec4 some = textureLod(haze, q, 3.);
  return some * smoothstep(.03, .25, some.a) + textureLod(haze, q, 6.) * .03;
}
/** The mist alone at a spot, and what hangs around it where something stands or none is. */
vec4 alone(vec2 offset) {
  vec2 q = here + offset / pixels;
  vec4 own = textureLod(haze, q, 0.), mist = own * smoothstep(.05, .30, own.a) + nearby(q) * .05;
  // Of a mere trace no colour can be told.
  return vec4(mist.rgb / max(mist.a, 1e-9), smoothstep(.0002, .002, mist.a));
}
/**
 * The mist as it was a way upwind. The way grows only slowly from the edge of the mist inwards, so nothing tears there.
 * In open cloud the paint itself comes along; where something stands in the mist or before it, that stays as it was painted and only the mist goes on.
 */
vec3 upwind(vec2 way, float most, float open) {
  way *= min(1., most / max(length(way), .01));
  float goes = open * (1. - stands(way));
  vec3 c = paint(way * goes);
  if (goes > .99) return c;
  vec4 from = alone(way), own = alone(way * goes);
  return c + (from.rgb - own.rgb) * much * min(from.a, own.a);
}
/** Seconds in which a heap of the painted cloud crosses its place before another has risen there. */
const float CROSSING = 5.;
/**
 * The painted mist itself moves. Its heaps rise, lean over with the wind and sink again, their edges curl, and all of it
 * drifts. For that two samples of the paint take turns; they are never laid over each other, so nothing blurs: where a heap
 * rises, the bright crowns of the one that comes appear first, and where it sinks, its hollows. So the cloud as a whole never flares.
 */
vec3 rolling() {
  misty(1.);
  much = textureLod(haze, here, 0.).a * (1. - stands(vec2(0.))) * alive * calmed;
  slope = 0.;
  steams = false;
  if (max(much, cloudy) * alive * calmed <= .01) return paint(vec2(0.));
  // From afar it moves a little farther than its size asks for, or a sea of cloud would seem to stand. There the paint comes along where nothing but cloud lies around.
  float near = exp2((level - 7.) * .5), size = mix(max(near, .4), near, mapped) * sqrt(ratio), open = max(cloudy, (1. - mapped) * smoothstep(.80, .97, textureLod(haze, here, 3.).a));
  vec4 heave = texture(heaves, here);
  vec2 up = rises();
  steams = up != vec2(0.);
  slope = heave.b * 2. - 1.;
  vec2 rolled = (heave.rg * 2. - 1.) * 24. * size, drift = (steams ? up * 90. : vec2(wind, .05) * 56.) * size;
  // Every spot has a moment of its own, or the sea would pulse.
  float turn = time / CROSSING * (steams ? 1.6 : 1.) + heave.a * 1.8 - .9, a = fract(turn) * 2. - 1., b = fract(turn + .5) * 2. - 1.;
  float most = (cloudy * .5 * room / camera.z + (hazy + much * (1. - mapped)) * 34. * size) * calmed;
  vec3 old = upwind(rolled - drift * a, most, open), new = upwind(rolled - drift * b, most, open);
  float brighter = dot(new - old, LUMA);
  return mix(old, new, smoothstep(-.15, .15, abs(a) - .5 + .34 * clamp(slope * 4., -1., 1.) * brighter / (abs(brighter) + .05)));
}
/** Noise drawn out along the wind and streaming with it: \`size\` CSS pixels to a repeat, \`way\` repeats a second in the view of a whole place, faster close up and slower from afar. */
vec4 stream(vec2 spot, float size, vec2 way) {
  // The finer octave keeps nearly the pace of the coarser one, so that together they are seen to go one way.
  float n = floor(level), k = COARSEST * exp2(n) / (size * ratio);
  vec2 run = vec2(way.x * wind, way.y) * time * exp2((n - 5.) * .5) / sqrt(ratio);
  float fine = log2(256. / (size * ratio)) + fract(level);
  return mix(textureLod(grainMap, spot * k - run, fine), textureLod(grainMap, spot * k * 2. - run * 1.4142, fine), fract(level));
}
/** Where the five colours of 五色谷 rise and which way each drifts: 五行灵气升腾交织成笼罩整片山谷的浩瀚五色灵瘴. */
const vec4 SPRINGS[5] = vec4[](vec4(2665., -640., .97, -.24), vec4(2790., -612., -.94, -.34), vec4(2815., -690., -.99, -.12), vec4(2630., -728., 1., .06), vec4(2850., -740., -.98, .18));
/** Each as bright as white, so that a colour is light in the mist and never a stain on it. */
const vec3 HUES[5] = vec3[](vec3(1.16, 1.00, .58), vec3(.70, 1.13, .94), vec3(.72, .98, 1.72), vec3(1.42, .78, .98), vec3(1.02, 1., 1.03));
/** Each colour drifts from the tree it rises from. Where two meet they are white again. */
vec3 miasma(vec3 c) {
  vec2 out_ = ground - vec2(2735., -690.);
  if (dot(out_, out_) > 40000.) return c;
  vec3 dye = vec3(0.);
  float laden = 0.;
  for (int i = 0; i < 5; i++) {
    vec2 way = SPRINGS[i].zw, d = ground - SPRINGS[i].xy - way * 40.;
    float reach = exp(-dot(d, d) / 3600.) * smoothstep(.25, .80, calm(ground * vec2(.8, 1.2) + float(i) * vec2(37., 91.), 1100., -way * .022 * time).g);
    dye += (HUES[i] - 1.) * reach;
    laden += reach;
  }
  // Only pale mist takes a colour, the more the farther it is from the edge, and grows paler with it. What is dark shows through as it was painted.
  // Both are told softly, or the colour would end in a contour.
  float light = dot(c, LUMA), deep = smoothstep(.15, .85, textureLod(haze, here, 3.5).a), share = min(laden * 1.4, 1.) * smoothstep(.26, .74, dot(textureLod(scene, here, 4.).rgb, LUMA)) * deep * (1. - stands(vec2(0.)));
  return mix(c, mix(c, vec3(light), .55) * (1. + .7 * dye / max(laden, .45)) + .10 * (1. - light), share * .75);
}
/** Light on what rises, soft shade on what sinks. */
vec3 lit(vec3 c, vec3 tone, float relief) {
  if (relief > 0.) return 1. - (1. - c) * (1. - c * relief * .45);
  // The shade is the painter's own soft shadow: a fifth darker than the cloud as a whole, in heaven a tenth, blue-grey where that is cool, pearl to lilac where it is warm, and with little of the sun's gold.
  // What is as dark already, or shows through where the cloud is thin, stays as it was painted.
  float light = dot(c, LUMA), soft = mix(.8, .9, heaven) * max(dot(tone, LUMA), dot(textureLod(scene, at, 7.).rgb, LUMA)), room = clamp((light - soft) / (.2 * light + .001), 0., 1.);
  vec3 shade = vec3(c.rg, mix(c.b, max(c.b, min(c.r, c.g)), .65)) * mix(vec3(.81, .785, .83), vec3(.77, .813, .85), smoothstep(-.02, .07, tone.b - tone.r));
  return mix(c, shade, min(-relief * 1.3, 1.) * room);
}
/** How far a bank may rise at a spot, as the maps tell. On its way from one range to another their value passes through a third for a pixel or two, so it is asked a little to all sides. */
float mayRise() {
  float sum = 0.;
  for (int i = 0; i < 4; i++) {
    float mist = texture(air, here + (vec2(i & 1, i >> 1) * 6. - 3.) * ratio / pixels).r / max(known, .02);
    sum += smoothstep(0., .22, mist) * (1. - smoothstep(.24, .30, mist)) + smoothstep(.36, .42, mist) * (1. - smoothstep(.64, .70, mist)) + smoothstep(0., .35, (mist - .76) / .24);
  }
  return sum * .25;
}
/** What the mist does beside drifting: its heaps catch the light, and banks rise in it. */
vec3 veils(vec3 c) {
  float near = texture(air, here).r;
  if (max(much, near) <= .01) return c;
  // The colour of the mist as a whole, taken a little lower down, where it lies before the foot of a rock.
  vec4 wide = nearby(here - vec2(0., 26.) * ratio / pixels);
  vec3 tone = wide.rgb / max(wide.a, 1e-9);
  c = lit(c, tone, slope * .2 * much);
  // Now and then a bank rises, swallows the foot of what stands in it and lets it go again. It is densest there and thins out into the open cloud.
  float bank = steams ? 0. : (1. - smoothstep(0., 4., room)) * smoothstep(.0005, .004, wide.a) * known * calmed;
  if (bank > .01) bank *= mayRise() * smoothstep(.50, .74, calm(ground * vec2(1., 1.6), 1300., vec2(-.034 * wind, 0.) * time).b);
  if (bank > .01) {
    // What differs from it and has mist all around stands before it, a chain or a blade say, and stays clear.
    float before = smoothstep(.10, .28, distance(c, tone)) * mix(.35, 1., smoothstep(.15, .50, textureLod(haze, here, 3.5).a));
    c = mix(c, tone, bank * (1. - stands(vec2(0.))) * (1. - before) * .8 * smoothstep(.02, .15, dot(tone - c, LUMA)));
  }
  return miasma(c);
}

/** The wall of heaven flows around the world and light runs along in it. At its void the currents of chaos whirl and pour over the edge. */
vec3 wallOfHeaven(vec3 c) {
  if (wall <= .01 || alive <= 0.) return c;
  vec2 out_ = ground - MIDDLE, eye = (ground - vec2(700., 5960.)) / vec2(430., 185.);
  float far = length(out_), rim = length(eye), pit = 1. - smoothstep(1.3, 2.6, rim), pours = smoothstep(5800., 5740., ground.y) * (1. - smoothstep(380., 700., abs(ground.x - 720.)));
  vec2 along = vec2(-out_.y, out_.x) / far, whirl = normalize(vec2(-eye.y * 430., eye.x * 185.) + .001);
  vec2 way = mix(mix(along, whirl * smoothstep(.45, .9, rim), pit), vec2(0., -1.), pours);
  // Two samples of the paint take turns, so it runs for ever and never leaves its place.
  vec2 flow = way * min(mix(150., 95., pit) / camera.z, 90. * ratio);
  float turn = time * .085 + dot(ground, vec2(.0004, .0003)), a = fract(turn), share = abs(1. - 2. * a);
  vec2 back = -flow * (a - .5), on = -flow * (fract(a + .5) - .5);
  c = mix(c, mix(paint(back), paint(on), share), wall * within(back) * within(on));
  float light = grain(vec2(atan(out_.y, out_.x) * far * .42, far), 420., vec2(-.045, .003) * time).r - .5;
  // Only the painted currents carry it. The night between them stays clear.
  return c * (1. + light * wall * (1. - pit) * 1.1 * smoothstep(.08, .34, dot(c, LUMA)));
}

/** The primordial lights over the northern snow: curtains that hang in slow folds, brightest at their hem, with rays that wander along them. */
vec3 aurora(vec3 c) {
  float north = smoothstep(1500., 2300., ground.y) * (1. - smoothstep(4400., 5300., ground.y)) * (1. - smoothstep(1500., 2500., abs(ground.x)));
  if (north <= 0.) return c;
  vec3 lights = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float n = float(i), x = ground.x / 2600.;
    float fold = textureLod(grainMap, vec2(x * .34 + time * (.0024 + n * .0008), .17 + n * .31), 2.).r - .5, up = ground.y - 2150. - n * 640. - 900. * fold;
    vec2 ray = vec2(texture(grainMap, vec2(x * 2.3 + fold - time * .007 * (n + 1.), .43 + n * .21)).g, texture(grainMap, vec2(x * 8.5 + fold * 3. - time * .013, .11 + n * .37)).b);
    float wave = .62 + .38 * sin(x * 8. + n * 2.4 - time * .23 * (1. + n * .3)), high = max(up, 0.);
    float light = smoothstep(-30., 60., up) * (exp(-high / (230. + 640. * ray.x)) + .8 * exp(-high / 75.)) * smoothstep(.24, .78, ray.x * .72 + ray.y * .28) * wave;
    lights += light * mix(vec3(.10, .95, .66), vec3(.50, .32, 1.), clamp(up / 620., 0., 1.));
  }
  // Snow is bright already, so the lights tint it before they shine.
  lights *= north * mix(.52, .08, smoothstep(2.6, 5.6, level));
  float power = min(1., dot(lights, vec3(.8)));
  return mix(c, c * mix(vec3(.78), lights / max(.001, max(lights.r, max(lights.g, lights.b))), .52) + lights * .36, power * .85);
}

/** How dense the clouds are over a spot of the ground: heaps with puffs on them, torn at their edges. */
float cloud(vec2 spot) {
  vec2 bend = textureLod(grainMap, spot / 7400. - vec2(time * .0009, .4), 3.).rg - .5;
  vec2 q = spot * vec2(1., 1.45) + bend * 700.;
  vec3 puffs = 1. - abs(vec3(texture(grainMap, q / 3100. - vec2(time * .0029, .3)).g, texture(grainMap, q / 1300. - vec2(time * .0046, .6)).b, texture(grainMap, q / 560. - vec2(time * .0080, .1)).a) * 2. - 1.);
  return texture(grainMap, q / 6400. - vec2(time * .0018, 0.)).r * .56 + dot(puffs, vec3(.24, .14, .06 * smoothstep(.5, 2.2, level)));
}
/** Clouds over sea and coasts: a layer the camera dives through, lit from the north-west, and its shadow on the land. */
vec3 clouds(vec3 c) {
  if (level > 5.) return c;
  // They thin out over the land, long before and after the coast itself.
  float sea = textureLod(where, (ground - SCROLL.xw) / (SCROLL.zy - SCROLL.xw), 3.6).r;
  c *= 1. - .22 * smoothstep(.55, .78, cloud(ground + vec2(420., -520.))) * (1. - heaven) * (1. - wall) * (1. - smoothstep(3., 5., level)) * (1. - sea * .8);
  // The nearer the camera comes the faster they part before it.
  float near = 1. - 1.25 * ratio / 2. / camera.z, over = smoothstep(.10, .45, near) * (1. - heaven) * (1. - wall);
  if (over <= .01) return c;
  vec2 spot = camera.xy + (ground - camera.xy) * near;
  float dense = cloud(spot), thick = smoothstep(.58, .86, dense + rush * .10 - (1. - sea) * .09);
  if (thick <= .01) return c;
  // A heap is bright where it falls away towards the light, and its thin edges let light through.
  float lit = clamp(.46 + (dense - cloud(spot + vec2(-150., 210.))) * 1.9 + (1. - thick) * .16, 0., 1.);
  return mix(c, mix(vec3(.24, .30, .46), vec3(.93, .93, .94), lit * lit * (3. - 2. * lit)), thick * over * mix(.24, .72, sea));
}
`;
