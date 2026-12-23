/** A rectangle of the screen, for a tile, the wanderer or the finished scene. */
export const RECTANGLE = `#version 300 es
in vec2 corner;
uniform vec4 area;
out vec2 at;
void main() {
  at = corner;
  gl_Position = vec4(area.xy + corner * area.zw, 0., 1.);
}`;

export const TILE = `#version 300 es
precision mediump float;
uniform sampler2D picture;
uniform float opacity;
in vec2 at;
out vec4 color;
void main() { color = texture(picture, at) * opacity; }`;

/**
 * Brings the painted scene to life. Each effect finds its pixels in two steps: the
 * `where` map says which ground it belongs to, and the paint's own colour says which
 * pixels there are water, fire or mist, so nothing needs a mask at every zoom.
 */
export const SCENE = `#version 300 es
precision highp float;
uniform sampler2D scene, where, grainMap;
uniform vec2 pixels;
uniform vec3 camera;          // east, north, 亿里 per pixel
uniform float level, time, ratio, rush;
uniform vec4 place[8];        // x, y, radius in pixels, effect
uniform vec4 tint[8];         // colour, strength
in vec2 at;
out vec4 color;

const vec4 SCROLL = vec4(-5660., -6522., 7140., 12678.);
const vec3 LUMA = vec3(.299, .587, .114);

vec3 paint(vec2 offset) { return texture(scene, at + offset / pixels).rgb; }
/** 0 where a displaced sample would leave the frame, beyond which nothing is painted. */
float within(vec2 offset) {
  vec2 q = at + offset / pixels, edge = min(q, 1. - q);
  return smoothstep(0., .03, min(edge.x, edge.y));
}

/** Noise fixed to the ground whose grain stays the same size on screen at every zoom. */
vec4 grain(vec2 ground, float size, vec2 drift) {
  float k = .08 * exp2(floor(level)) / (size * ratio);
  return mix(texture(grainMap, ground * k + drift), texture(grainMap, ground * k * 2. + drift), fract(level));
}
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
  float light = dot(c, LUMA), around = dot(textureLod(scene, at + offset / pixels, 3.).rgb, LUMA);
  return paleness(c) * (1. - smoothstep(.025, .09, abs(light - around))) * (1. - smoothstep(.012, .04, fwidth(light)));
}
/** Cloud over a point of the ground, seen in a layer the camera passes at \`height\` 亿里 per pixel. */
float cover(vec2 ground, float height, float seed, out float body) {
  float near = 1. - height * ratio / 2. / camera.z;
  vec2 q = camera.xy + (ground - camera.xy) * max(near, .02) + seed * 3100.;
  vec2 bend = texture(grainMap, q / 6100. + vec2(time * .0011, seed)).rg - .5;
  float n = texture(grainMap, q / 5200. + bend * .22 + vec2(time * .0019, 0.)).r * .58
    + texture(grainMap, q / 1700. + bend * .4 + vec2(time * .0028, .3)).g * .29 + texture(grainMap, q / 620. - vec2(time * .003, 0.)).b * .13;
  body = n;
  return smoothstep(.10, .45, near) * (1. - smoothstep(.93, 1., near) * .25);
}

void main() {
  vec2 px = at * pixels;
  vec2 ground = camera.xy + (px - .5 * pixels) * camera.z;
  vec3 there = texture(where, vec2((ground.x - SCROLL.x) / (SCROLL.z - SCROLL.x), (SCROLL.w - ground.y) / (SCROLL.w - SCROLL.y))).rgb;
  float heaven = smoothstep(6350., 7050., ground.y);
  vec3 c = paint(vec2(0.));
  float wet = there.r * wetness(c), pale = there.b * mistiness(c, vec2(0.));

  // Mist drifts with the wind; the wall of heaven flows around the world.
  vec2 out_ = ground - vec2(740., -122.);
  float wall = smoothstep(5150., 5500., length(out_)) * (1. - smoothstep(6250., 6650., length(out_))) * (1. - heaven);
  vec2 flow = mix(vec2(34., 5.) * ratio, normalize(vec2(-out_.y, out_.x)) * 150. / camera.z, wall);
  float moving = max(pale * .85, wall);
  float a = fract(time * .05), share = abs(1. - 2. * a);
  vec2 back = -flow * (a - .5), on = -flow * (fract(a + .5) - .5);
  vec3 first = paint(back), second = paint(on);
  // Each sample counts only as far as it is mist itself.
  vec2 part = vec2((1. - share) * max(wall, mistiness(first, back)), share * max(wall, mistiness(second, on)));
  c = mix(c, (first * part.x + second * part.y) / max(part.x + part.y, .001), moving * (part.x + part.y) * within(back) * within(on));

  // Water bends what it shows and catches the light.
  if (wet > .01) {
    vec2 wave = grain(ground, 620., vec2(.010, .006) * time).rg + grain(ground * 1.3, 460., vec2(-.008, .011) * time).ba - 1.;
    vec3 bent = paint(wave * vec2(9., 6.) * ratio);
    c = mix(c, bent, wet * wetness(bent));
    float swell = grain(ground * vec2(1., 2.2), 240., vec2(.012, .005) * time).b - .5;
    float glint = grain(ground * vec2(1., 1.9), 74., vec2(.05, .012) * time).r * grain(ground * vec2(1., 1.7), 58., vec2(-.043, .02) * time).g;
    c += wet * (c * swell * .5 + vec3(.60, .78, .92) * smoothstep(.52, .74, glint) * smoothstep(-.1, .25, swell) * .34 * smoothstep(4.2, 5.6, level));
  }

  // Coals, lamps and lava breathe.
  float hot = there.g * smoothstep(.20, .52, c.r - c.b) * smoothstep(.40, .82, c.r);
  float breath = (grain(ground, 300., vec2(.02, -.045) * time).r * 1.25 - .4) * hot * (1. - smoothstep(.72, .92, dot(c, LUMA)) * .8);
  c = 1. - (1. - c) * (1. - c * max(breath, 0.) * .8);
  c *= 1. + min(breath, 0.) * .55;

  for (int i = 0; i < 8; i++) {
    vec4 p = place[i];
    if (p.z <= 0.) break;
    vec2 d = px - p.xy;
    float r = length(d * vec2(1., 1.25)) / p.z;
    if (r >= 1.) continue;
    vec3 hue = tint[i].rgb;
    float strength = tint[i].a * smoothstep(1., .55, r), light = dot(c, LUMA);
    if (p.w < 1.5) {                      // a maelstrom turns
      float a = fract(time * .06), b = fract(a + .5), pull = (1. - r) * (1. - r) * 1.5;
      vec2 turn = vec2((a - .5) * pull, (b - .5) * pull);
      vec2 back = mat2(cos(turn.x), -sin(turn.x), sin(turn.x), cos(turn.x)) * d - d;
      vec2 on = mat2(cos(turn.y), -sin(turn.y), sin(turn.y), cos(turn.y)) * d - d;
      vec3 turned = mix(paint(back), paint(on), abs(1. - 2. * a));
      c = mix(c, turned, tint[i].a * wetness(c) * wetness(turned) * within(back) * within(on));
    } else if (p.w < 2.5) {               // light of one hue pulses outward from the middle
      float same = smoothstep(.86, .985, dot(normalize(c + .001), normalize(hue)));
      c = 1. - (1. - c) * (1. - clamp(hue * same * light * (1. - light * .75) * strength * (.5 + .5 * sin(time * 1.5 - r * 7.)), 0., 1.));
    } else if (p.w < 3.5) {               // lightning
      float beat = texture(grainMap, vec2(time * .061 + p.w, .37)).r, spark = texture(grainMap, vec2(time * 1.9, .71)).g;
      c += hue * strength * smoothstep(.60, .70, beat) * smoothstep(.45, .7, spark) * (.10 + light);
    } else if (p.w < 4.5) {               // blood boils
      float red = smoothstep(.10, .26, c.r - c.b);
      vec2 heave = grain(ground, 260., vec2(.012, .019) * time).rg - .5;
      vec3 bent = paint(heave * 16. * ratio);
      c = mix(c, bent, red * strength * smoothstep(.08, .2, bent.r - bent.b));
      c += hue * red * strength * smoothstep(.55, .75, grain(ground, 210., vec2(-.015, .022) * time).b) * .35;
    } else {                              // rays stand over a holy place, from no single point
      float turn = atan(d.y, d.x) / 6.2832;
      float ray = texture(grainMap, vec2(turn * 2., time * .005)).r * .62 + texture(grainMap, vec2(turn * 5., .4 - time * .008)).g * .38;
      float shaft = smoothstep(.40, .82, ray) * smoothstep(.05, .38, r) * smoothstep(-.25, .6, d.y / (length(d) + 1.));
      c = 1. - (1. - c) * (1. - hue * shaft * strength * .5 * (1. - light * .5));
    }
  }

  // Coloured light spreads into the air around it.
  vec3 near = textureLod(scene, at, 3.3).rgb * .45 + textureLod(scene, at, 4.6).rgb * .35 + textureLod(scene, at, 6.).rgb * .2;
  float high = max(near.r, max(near.g, near.b)), low = min(near.r, min(near.g, near.b));
  float glow = smoothstep(.22, .55, high - low) * smoothstep(.40, .85, high) * (near.b > near.r ? .30 : mix(.05, .38, there.g));
  c = 1. - (1. - c) * (1. - near * glow);

  // Veils of mist in the air of the place.
  vec3 air = mix(textureLod(scene, at, 7.).rgb, mix(vec3(.80, .86, .91), vec3(.50, .41, .40), there.g * (1. - heaven)), .5);
  vec2 bend = grain(ground, 1500., vec2(.0036, .0014) * time).rg - .5;
  float veil = grain(ground + bend * 420. * ratio * camera.z, 1250., vec2(-.0058, .0012) * time).b;
  c = mix(c, air, smoothstep(.55, .92, veil) * there.b * mix(.20, .13, smoothstep(3.5, 6.5, level)));

  // The primordial lights over the northern snow.
  float north = smoothstep(1500., 2300., ground.y) * (1. - smoothstep(4400., 5300., ground.y)) * (1. - smoothstep(1500., 2500., abs(ground.x)));
  if (north > 0.) {
    vec3 lights = vec3(0.);
    for (int i = 0; i < 3; i++) {
      float n = float(i), x = ground.x / 2600.;
      float foot = 2150. + n * 640. + 900. * (texture(grainMap, vec2(x * .31 + time * (.0021 + n * .0007), .17 + n * .31)).r - .5);
      float up = ground.y - foot, ray = texture(grainMap, vec2(x * 2.3 - time * .006 * (n + 1.), .43 + n * .21)).g;
      lights += smoothstep(0., 90., up) * exp(-max(up, 0.) / (240. + 620. * ray)) * smoothstep(.25, .75, ray) * mix(vec3(.10, .92, .66), vec3(.52, .30, .98), clamp(up / 640., 0., 1.));
    }
    // Snow is bright already, so the lights tint it before they shine.
    lights *= north * mix(.52, .10, smoothstep(2.6, 5.6, level));
    float power = min(1., dot(lights, vec3(.8)));
    c = mix(c, c * mix(vec3(.62), lights / max(.001, max(lights.r, max(lights.g, lights.b))), .55) + lights * .34, power * .8);
  }

  // Clouds: a low layer the camera dives through, its shadow on the land, and thin high ones near the coasts.
  float body, bodyLit, shade;
  float over = cover(ground, 1.25, .13, body);
  cover(ground + vec2(-260., 320.), 1.25, .13, bodyLit);
  cover(ground + vec2(420., -520.), .0001, .13, shade);
  c *= 1. - .20 * smoothstep(.52, .80, shade) * (1. - heaven) * (1. - smoothstep(3., 5., level)) * (1. - there.r * .8);
  float thick = smoothstep(.50 - rush * .10, .92 - rush * .12, body + there.r * .02 - (1. - there.r) * .05) * over * (1. - heaven) * (1. - wall);
  vec3 cloud = mix(vec3(.16, .22, .34), vec3(.66, .72, .82), clamp(.40 + (body - bodyLit) * 2.6, 0., 1.));
  c = mix(c, cloud, thick * mix(.42, .60, there.r));

  // The scroll fades into the dark at its edges.
  float rim = min(min(ground.x - SCROLL.x, SCROLL.z - ground.x), min(ground.y - SCROLL.y, (SCROLL.w - ground.y) * 9.));
  c = mix(vec3(.026, .045, .078), c, smoothstep(0., 620., rim));
  vec2 v = at - .5;
  c *= 1. - .34 * dot(v, v);
  c += (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  color = vec4(c, 1.);
}`;

/**
 * Motes in the air. A mote's whole flight follows from its seed and the time, so
 * nothing is stored between frames. Weather fills the screen; a place's own motes
 * stay around it.
 */
export const MOTES = `#version 300 es
precision highp float;
in vec4 seed;
uniform vec2 pixels, pan;
uniform float time, ratio, size, sway, amount, spin;
uniform vec2 speed;
uniform vec3 around;          // x, y, radius in pixels; a radius of 0 is the whole screen
out float shine;
out float turn;
void main() {
  float depth = .35 + .65 * seed.z, life = fract(seed.w + time * (.05 + .06 * seed.z));
  vec2 p;
  if (around.z > 0.) {
    p = (seed.xy * 2. - 1.) * vec2(.95, .72) + speed * (life - .5) * depth;
    float a = spin * time * depth;
    p = mat2(cos(a), -sin(a) * .7, sin(a) * 1.4, cos(a)) * p;
    p += sway * vec2(sin(6.283 * (life * 1.4 + seed.x)), cos(6.283 * (life + seed.y))) * .10;
    shine = sin(3.1416 * life) * smoothstep(1.15, .5, length(p));
    p = around.xy + p * around.z;
  } else {
    p = seed.xy * pixels + (speed * ratio * time + pan) * depth + sway * ratio * vec2(sin(time * (.4 + seed.w) + seed.x * 40.), 0.);
    p = mod(p, pixels + 60.) - 30.;
    shine = depth * (.55 + .45 * sin(time * (.6 + seed.y * 1.8) + seed.w * 40.));
  }
  shine *= amount;
  turn = time * (seed.x - .5) * 3. + seed.y * 6.283;
  gl_Position = vec4(p / pixels * 2. - 1., 0., 1.);
  gl_PointSize = max(1.5, size * ratio * depth * (around.z > 0. ? clamp(around.z / (260. * ratio), .55, 1.5) : 1.));
}`;

/** The light of a place seen from afar, before its painting is large enough to speak for itself. */
export const BEACON = `#version 300 es
uniform vec2 pixels, spot;
uniform float size, amount;
out float shine;
out float turn;
void main() {
  shine = amount;
  turn = 0.;
  gl_Position = vec4(spot / pixels * 2. - 1., 0., 1.);
  gl_PointSize = size;
}`;

export const MOTE = `#version 300 es
precision mediump float;
uniform vec3 hue;
uniform float solid, slender;
in float shine;
in float turn;
out vec4 color;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * q;
  float r = length(q * vec2(1., 1. + slender * (1.4 + sin(turn * 2.))));
  float a = mix(pow(max(0., 1. - r), 2.2) + .6 * smoothstep(.35, .0, r), smoothstep(1., .72, r), solid) * shine;
  color = vec4(hue * a, a * solid);
}`;
