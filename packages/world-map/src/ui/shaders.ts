/** A rectangle of the screen, for a tile, the wanderer or the finished scene. */
export const RECTANGLE = `#version 300 es
in vec2 corner;
uniform vec4 area;
out vec2 at;
void main() {
  at = corner;
  gl_Position = vec4(area.xy + corner * area.zw, 0., 1.);
}`;

export const PICTURE = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
out vec4 color;
void main() { color = texture(picture, at) * opacity; }`;

/**
 * A tile of the painting. Every tile is compressed on its own, so two of them never meet quite evenly:
 * where they overlap one hands over to the other, and towards ground that was not painted this closely
 * the tile fades into the coarser one below. No edge of a tile shows.
 */
export const TILE = `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float opacity;
uniform float overlap;        // on each side, as a share of the tile's own square
uniform int bare;             // a bit for each of the nine squares around it that has no paint of this level
in vec2 at;
out vec4 color;
void main() {
  vec2 spot = at * (1. + 2. * overlap) - overlap;
  float gap = 1.;
  for (int i = 0; i < 9; i++) {
    if ((bare >> i & 1) == 0) continue;
    vec2 square = vec2(i % 3, i / 3) - 1.;
    gap = min(gap, length(max(max(square - spot, spot - square - 1.), 0.)));
  }
  float shown = opacity * smoothstep(0., .12, gap);
  // The shares of the neighbours. Those to the east and the south are drawn later and cover this one, so it gives way by that much less.
  vec2 before = 1. - smoothstep(-overlap, overlap, spot), after = smoothstep(1. - overlap, 1. + overlap, spot), own = 1. - before - after;
  float later = after.y + own.y * after.x;
  color = texture(picture, at) * shown * own.x * own.y / max(1. - shown * later, .001);
}`;

/** Lays one window of the motion map over the coarser ones under it: how its paint moves, and in alpha how sure that is. */
export const FLOW = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
out vec4 color;
void main() {
  vec2 edge = min(at, 1. - at);
  color = vec4(texture(picture, at).rgb, smoothstep(0., .06, min(edge.x, edge.y)) * opacity);
}`;

/**
 * Brings the painted scene to life without painting over it. The `motion` picture says where the
 * paint flows and where water lies open, spot by spot; from afar, where it is not loaded, the
 * `where` map says which ground may move and the paint's own colour picks the pixels. Painted
 * things that float are moved with the air around them.
 */
export const SCENE = `#version 300 es
precision highp float;
uniform sampler2D scene, where, grainMap, motion;
uniform vec2 pixels;
uniform vec3 camera;          // east, north, 亿里 per pixel
uniform float level, time, ratio, rush;
uniform float alive;          // 0 for a reader who wants nothing to move
uniform vec4 place[8];        // x, y, radius in pixels, effect
uniform vec4 tint[8];         // colour, strength
uniform vec4 flash[4];        // x, y, radius in pixels, brightness
uniform vec3 flashHue[4];
uniform vec4 afloat[16];      // x, y and half the size in pixels of a painted thing that floats
uniform vec4 moved[16];       // how far it is from where it is painted, and the reach of the air above and below that gives way
uniform vec2 leaning[16];     // cosine and sine of its tilt
in vec2 at;
out vec4 color;

const vec4 SCROLL = vec4(-5660., -6522., 7140., 12678.);
const vec3 LUMA = vec3(.299, .587, .114);
/** Seconds a sample travels before another takes its place, and its speed at full pace in CSS pixels a second. */
const float SPAN = 1.7, PACE = 84.;

/** The spot of the painting this pixel shows. */
vec2 here;

vec3 paint(vec2 offset) { return textureLod(scene, here + offset / pixels, 0.).rgb; }
/** 0 where a displaced sample would leave the frame, beyond which nothing is painted. */
float within(vec2 offset) {
  vec2 q = here + offset / pixels, edge = min(q, 1. - q);
  return smoothstep(0., .02, min(edge.x, edge.y));
}

/** Noise fixed to the ground whose grain stays the same size on screen at every zoom. */
vec4 grain(vec2 ground, float size, vec2 drift) {
  float k = .08 * exp2(floor(level)) / (size * ratio);
  return mix(texture(grainMap, ground * k + drift), texture(grainMap, ground * k * 2. + drift), fract(level));
}
/** Way and pace of the paint, how far it moves at all and how much of it is open water. */
vec4 flowing(vec2 offset) {
  vec4 m = texture(motion, here + offset / pixels);
  vec2 v = (m.rg * 255. - 128.) / 127. * alive;
  float runs = m.b * 2. - 1.;
  return vec4(v * smoothstep(.02, .06, length(v)), smoothstep(.12, .85, abs(runs)), smoothstep(.12, .85, -runs));
}
/** How far a sample that has travelled belongs to the same stream. */
float kin(vec2 way, vec4 there) { return there.z * smoothstep(.25, .7, dot(way, there.xy) / max(dot(way, way), dot(there.xy, there.xy))); }
/** Water is bluer than it is green, which tells it from forest and misty hills. */
float wetness(vec3 c) {
  float b = max(c.b, .02);
  return smoothstep(.36, .58, (c.b - c.r) / b) * smoothstep(-.02, .06, (c.b - c.g) / b) * (1. - smoothstep(.42, .66, dot(c, LUMA)));
}
float paleness(vec3 c) {
  float high = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b));
  return smoothstep(.36, .66, dot(c, LUMA)) * (1. - smoothstep(.10, .28, high - low));
}
/** Mist is pale and smooth; pale halls and spires are not smooth, so they and their edges hold still. */
float mistiness(vec3 c, vec2 offset) {
  float light = dot(c, LUMA), around = dot(textureLod(scene, here + offset / pixels, 3.).rgb, LUMA);
  return paleness(c) * (1. - smoothstep(.025, .09, abs(light - around))) * (1. - smoothstep(.012, .04, fwidth(light)));
}
/** The light a moving surface throws back has its own colour, be it a lake, golden sand, the blood sea or the yellow river. */
vec3 gleam(vec3 c) { return mix(c / max(max(c.r, c.g), max(c.b, .05)), vec3(1.), .28); }
/** Cloud over a point of the ground, seen in a layer the camera passes at a height of 亿里 per pixel. */
float cover(vec2 ground, float height, float seed, out float body) {
  float near = 1. - height * ratio / 2. / camera.z;
  vec2 q = camera.xy + (ground - camera.xy) * max(near, .02) + seed * 3100.;
  vec2 bend = texture(grainMap, q / 6100. + vec2(time * .0014, seed)).rg - .5;
  float n = texture(grainMap, q / 5200. + bend * .22 + vec2(time * .0026, 0.)).r * .58
    + texture(grainMap, q / 1700. + bend * .4 + vec2(time * .0040, .3)).g * .29 + texture(grainMap, q / 620. - vec2(time * .0044, 0.)).b * .13;
  body = n;
  return smoothstep(.10, .45, near) * (1. - smoothstep(.93, 1., near) * .25);
}

/** How far the paint at a pixel has been carried by what floats there. */
vec2 carried(vec2 px) {
  vec2 sum = vec2(0.);
  for (int i = 0; i < 16; i++) {
    if (afloat[i].z <= 0.) break;
    vec2 d = px - afloat[i].xy;
    vec2 q = vec2(d.x * leaning[i].x + d.y * leaning[i].y, d.y * leaning[i].x - d.x * leaning[i].y);
    float out_ = length(q), r = length(q / afloat[i].zw);
    // The thing moves as one; beyond its edge the air gives way, farther below it where chains hang.
    float reach = mix(moved[i].z, moved[i].w, smoothstep(0., .7, -d.y / max(length(d), 1.)));
    float share = 1. - smoothstep(0., reach, out_ - out_ / max(r, 1e-3));
    sum += moved[i].xy * share;
  }
  // Beyond the frame nothing is painted, so at its edge the paint stays where it is.
  vec2 edge = min(px, pixels - px);
  return sum * smoothstep(0., 1., min(edge.x, edge.y) / (2. * max(abs(sum.x), abs(sum.y)) + 1.));
}

void main() {
  vec2 px = at * pixels;
  here = at - carried(px) / pixels;
  vec2 ground = camera.xy + (px - .5 * pixels) * camera.z;
  vec3 there = texture(where, vec2((ground.x - SCROLL.x) / (SCROLL.z - SCROLL.x), (SCROLL.w - ground.y) / (SCROLL.w - SCROLL.y))).rgb;
  float heaven = smoothstep(6350., 7050., ground.y);
  vec3 c = paint(vec2(0.));
  vec4 m = flowing(vec2(0.));
  float known = texture(motion, here).a, pace = length(m.xy);
  float pale = there.b * mistiness(c, vec2(0.)) * (1. - known);
  float hot = smoothstep(.20, .52, c.r - c.b) * smoothstep(.40, .82, c.r);

  // Falls fall, rivers and lava run, mist drifts and whirls turn: two samples of the paint travel
  // along the stream and take turns, so it moves for ever and never leaves its place.
  if (pace > .02 && m.z > .01) {
    float reach = PACE * SPAN * ratio * exp2((min(level, 7.) - 6.6) * .6);
    // Places far apart change samples at different moments, so the change never shows as a beat. Close
    // neighbours must agree, or the paint between them would be stretched.
    float turn = time / SPAN + dot(ground, vec2(.0011, .0007));
    float a = fract(turn), b = fract(turn + .5), share = abs(1. - 2. * a);
    vec2 back = -m.xy * reach * (a - .5), on = -m.xy * reach * (b - .5);
    // A sample from outside the stream counts for nothing, so banks and halls are never dragged along.
    float one = (1. - share) * kin(m.xy, flowing(back)) * within(back);
    float two = share * kin(m.xy, flowing(on)) * within(on);
    // Where a stream ends one of them is missing, and the paint that stays takes its turn.
    float rest = .05 + .8 * (1. - one - two);
    vec3 parts = vec3(one, two, rest) / (one + two + rest);
    vec3 moved = paint(back) * parts.x + paint(on) * parts.y + c * parts.z;
    // Laid over each other the samples are flatter than one alone, which would show as breathing.
    vec3 low = textureLod(scene, here, 3.).rgb;
    moved = max(low + (moved - low) * mix(1., 1. / length(parts), .6), 0.);
    c = mix(c, moved, m.z);

    // Threads of light run along with it, so that even smooth paint is seen to flow.
    float stream = max(smoothstep(.34, .5, pace), hot * .7) * (m.z - m.w);
    if (stream > .01) {
      vec2 way = m.xy / pace;
      float threads = 0.;
      for (int i = -2; i <= 2; i++) {
        vec2 along = way * float(i) * 8. * ratio;
        threads += mix(grain(ground + (along + back) * camera.z, 78., vec2(0.)).r, grain(ground + (along + on) * camera.z, 78., vec2(.37)).r, share);
      }
      threads = threads * .2 - .5;
      c *= 1. + threads * stream * mix(.9, 2.1, hot);
      c += gleam(c) * .9 * smoothstep(.06, .24, threads) * stream * (1. - hot) * mix(.10, .30, smoothstep(.6, 1., pace)) * smoothstep(3.4, 5.2, level);
    }
  }

  // Seen from afar, mist drifts with the wind; the wall of heaven flows around the world.
  vec2 out_ = ground - vec2(740., -122.);
  float wall = smoothstep(5150., 5500., length(out_)) * (1. - smoothstep(6250., 6650., length(out_))) * (1. - heaven);
  float moving = max(pale * .9, wall);
  if (moving > .01) {
    vec2 flow = mix(vec2(40., 6.) * ratio, normalize(vec2(-out_.y, out_.x)) * 190. / camera.z, wall);
    float a = fract(time * .06), share = abs(1. - 2. * a);
    vec2 back = -flow * (a - .5), on = -flow * (fract(a + .5) - .5);
    vec3 first = paint(back), second = paint(on);
    // Each sample counts only as far as it is mist itself.
    vec2 part = vec2((1. - share) * max(wall, mistiness(first, back)), share * max(wall, mistiness(second, on)));
    c = mix(c, (first * part.x + second * part.y) / max(part.x + part.y, .001), moving * (part.x + part.y) * within(back) * within(on));
  }

  // Open water rolls, bends what it shows and carries a net of light.
  float wet = mix(there.r * wetness(c), m.w, known) * alive;
  if (wet > .01) {
    vec2 surface = ground * vec2(1., 1.8);
    vec2 wave = grain(surface, 560., vec2(.016, .009) * time).rg + grain(surface * 1.31, 420., vec2(-.013, .017) * time).ba - 1.;
    vec2 shift = wave * vec2(13., 6.) * ratio;
    vec3 bent = paint(shift);
    c = mix(c, bent, wet * mix(wetness(bent), flowing(shift).w, known));
    float light = dot(c, LUMA);
    float swell = grain(surface, 300., vec2(.020, .008) * time).b - .5;
    float n1 = grain(surface, 330., vec2(.024, .013) * time).r, n2 = grain(surface * 1.19, 330., vec2(-.019, .016) * time).g;
    // Two crossing swells gather the light where they meet; where both are flat there is nothing to gather.
    float net = pow(1. - smoothstep(0., .24, abs(n1 - n2)), 1.5) * smoothstep(.12, .40, n1) * (1. - smoothstep(.56, .84, n1));
    // Sparks of light, small and lying flat. The two fields are turned against each other, so their repeats never line up.
    vec2 low_ = ground * vec2(1., 2.8);
    float glint = max(0., grain(mat2(.80, .60, -.60, .80) * low_, 52., vec2(.07, .02) * time).r * grain(mat2(.28, .96, -.96, .28) * low_, 43., vec2(-.06, .03) * time).g - .40) / .60;
    c += wet * (c * swell * .5 + gleam(c) * (net * (.02 + light * .13) + glint * glint * smoothstep(-.12, .22, swell) * .55 * smoothstep(1.2, 4.6, level)));
  }

  // Coals, lamps and lava breathe.
  float ember = there.g * hot;
  float breath = (grain(ground, 300., vec2(.02, -.045) * time).r * 1.25 - .4) * ember * (1. - smoothstep(.72, .92, dot(c, LUMA)) * .8);
  c = 1. - (1. - c) * (1. - c * max(breath, 0.) * .8);
  c *= 1. + min(breath, 0.) * .5;

  for (int i = 0; i < 8; i++) {
    vec4 p = place[i];
    if (p.z <= 0.) break;
    vec2 d = px - p.xy;
    float r = length(d * vec2(1., 1.25)) / p.z;
    if (r >= 1.) continue;
    vec3 hue = tint[i].rgb;
    float strength = tint[i].a * smoothstep(1., .55, r), light = dot(c, LUMA);
    if (p.w < 1.5) {                      // light of one hue pulses outward from the middle
      float same = smoothstep(.86, .985, dot(normalize(c + .001), normalize(hue)));
      c = 1. - (1. - c) * (1. - clamp(hue * same * light * (1. - light * .75) * strength * (.5 + .5 * sin(time * 1.5 - r * 7.)), 0., 1.));
    } else {                              // rays stand over a holy place, from no single point
      float turn = atan(d.y, d.x) / 6.2832;
      float ray = texture(grainMap, vec2(turn * 2., time * .005)).r * .62 + texture(grainMap, vec2(turn * 5., .4 - time * .008)).g * .38;
      float shaft = smoothstep(.40, .82, ray) * smoothstep(.05, .38, r) * smoothstep(-.25, .6, d.y / (length(d) + 1.));
      c = 1. - (1. - c) * (1. - hue * shaft * strength * .5 * (1. - light * .5));
    }
  }

  // A strike lights the clouds and the ground around it.
  for (int i = 0; i < 4; i++) {
    if (flash[i].w <= 0.) break;
    float d = distance(px, flash[i].xy) / flash[i].z;
    c += flashHue[i] * flash[i].w * exp(-d * d * 2.4) * (.05 + dot(c, LUMA) * .95);
  }

  // Coloured light spreads into the air around it.
  vec3 near = textureLod(scene, at, 3.3).rgb * .45 + textureLod(scene, at, 4.6).rgb * .35 + textureLod(scene, at, 6.).rgb * .2;
  float high = max(near.r, max(near.g, near.b)), low = min(near.r, min(near.g, near.b));
  float glow = smoothstep(.22, .55, high - low) * smoothstep(.40, .85, high) * (near.b > near.r ? .26 : mix(.05, .36, there.g));
  c = 1. - (1. - c) * (1. - near * glow);

  // Veils of mist in the air of the place.
  vec3 air = mix(textureLod(scene, at, 7.).rgb, mix(vec3(.80, .86, .91), vec3(.50, .41, .40), there.g * (1. - heaven)), .5);
  vec2 bend = grain(ground, 1500., vec2(.0048, .0018) * time).rg - .5;
  float veil = grain(ground + bend * 420. * ratio * camera.z, 1250., vec2(-.0082, .0018) * time).b;
  c = mix(c, air, smoothstep(.55, .92, veil) * there.b * mix(.18, .12, smoothstep(3.5, 6.5, level)));

  // The primordial lights over the northern snow.
  float north = smoothstep(1500., 2300., ground.y) * (1. - smoothstep(4400., 5300., ground.y)) * (1. - smoothstep(1500., 2500., abs(ground.x)));
  if (north > 0.) {
    vec3 lights = vec3(0.);
    for (int i = 0; i < 3; i++) {
      float n = float(i), x = ground.x / 2600.;
      float foot = 2150. + n * 640. + 900. * (texture(grainMap, vec2(x * .31 + time * (.0024 + n * .0008), .17 + n * .31)).r - .5);
      float up = ground.y - foot, ray = texture(grainMap, vec2(x * 2.3 - time * .007 * (n + 1.), .43 + n * .21)).g;
      lights += smoothstep(0., 90., up) * exp(-max(up, 0.) / (240. + 620. * ray)) * smoothstep(.25, .75, ray) * mix(vec3(.10, .92, .66), vec3(.52, .30, .98), clamp(up / 640., 0., 1.));
    }
    // Snow is bright already, so the lights tint it before they shine.
    lights *= north * mix(.46, .08, smoothstep(2.6, 5.6, level));
    float power = min(1., dot(lights, vec3(.8)));
    c = mix(c, c * mix(vec3(.62), lights / max(.001, max(lights.r, max(lights.g, lights.b))), .55) + lights * .34, power * .8);
  }

  // Clouds: a low layer the camera dives through, its shadow on the land, and thin high ones near the coasts.
  float body, bodyLit, shade;
  float over = cover(ground, 1.25, .13, body);
  cover(ground + vec2(-260., 320.), 1.25, .13, bodyLit);
  cover(ground + vec2(420., -520.), .0001, .13, shade);
  c *= 1. - .20 * smoothstep(.52, .80, shade) * (1. - heaven) * (1. - smoothstep(3., 5., level)) * (1. - there.r * .8);
  float thick = smoothstep(.50 - rush * .10, .92 - rush * .12, body + there.r * .02 - (1. - there.r) * .06) * over * (1. - heaven) * (1. - wall);
  vec3 cloud = mix(vec3(.16, .22, .34), vec3(.66, .72, .82), clamp(.40 + (body - bodyLit) * 2.6, 0., 1.));
  c = mix(c, cloud, thick * mix(.34, .58, there.r));

  // The scroll fades into the dark at its edges.
  float rim = min(min(ground.x - SCROLL.x, SCROLL.z - ground.x), min(ground.y - SCROLL.y, (SCROLL.w - ground.y) * 9.));
  c = mix(vec3(.026, .045, .078), c, smoothstep(0., 620., rim));
  vec2 v = at - .5;
  c *= 1. - .30 * dot(v, v);
  c += (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  color = vec4(c, 1.);
}`;

/** The light of a place seen from afar, before its painting is large enough to speak for itself. */
export const BEACON = `#version 300 es
uniform vec2 pixels, spot;
uniform float size;
void main() {
  gl_Position = vec4(spot / pixels * 2. - 1., 0., 1.);
  gl_PointSize = size;
}`;

export const GLOW = `#version 300 es
precision mediump float;
uniform vec3 hue;
uniform float amount;
out vec4 color;
void main() {
  float r = length(gl_PointCoord * 2. - 1.);
  color = vec4(hue * amount * (pow(max(0., 1. - r), 2.2) + .6 * smoothstep(.35, .0, r)), 0.);
}`;
