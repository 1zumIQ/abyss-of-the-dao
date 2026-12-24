/** A leaning rectangle of the screen around the middle of a layer. */
export const PANEL = `#version 300 es
layout(location = 0) in vec2 corner;
uniform vec2 pixels;
uniform vec4 area;            // middle, half width and half height in pixels
uniform vec2 lean;            // cosine and sine of its tilt
out vec2 at;                  // -1 to 1 across it
void main() {
  at = corner * 2. - 1.;
  vec2 d = at * area.zw;
  gl_Position = vec4((area.xy + mat2(lean, -lean.y, lean.x) * d) / pixels * 2. - 1., 0., 1.);
}`;

const HEAD = `#version 300 es
precision highp float;
uniform sampler2D grain, painting;
uniform vec2 pixels;          // the size of the frame
uniform float time, amount, strength, seed, ratio;
uniform vec3 hue, second;
out vec4 color;
const float TAU = 6.2831853;
const vec3 LUMA = vec3(.299, .587, .114);
/** Light over what lies behind it. It takes the place of what it outshines, so it never burns out to white. */
vec4 shine(vec3 light) {
  vec3 c = 1. - exp(-light);
  return vec4(c, max(c.r, max(c.g, c.b)));
}
/** The painting so many pixels from this one, with all that moves where it is now, and more blurred the higher the level. */
vec3 paint(vec2 offset, float level) { return textureLod(painting, (gl_FragCoord.xy + offset) / pixels, level).rgb; }
/** How much paint is of the layer's own colour, so that only what is painted in it comes to life. */
float own(vec3 c) { return smoothstep(.86, .975, dot(normalize(c + .01), normalize(hue + .01))); }
/** How vivid a colour is, from grey to pure. */
float vivid(vec3 c) { float high = max(c.r, max(c.g, c.b)); return (high - min(c.r, min(c.g, c.b))) / max(high, .02); }
/**
 * Lets a share of each colour through and lays light over it, on the scene as it stands. That has laid light and mist over
 * the paint already and may have moved it, so nothing more is taken from it.
 */
vec4 relit(vec3 was, vec3 share, vec3 light) {
  float white = min(light.r, min(light.g, light.b)), kept = min(share.r, min(share.g, share.b));
  // About as bright as the light in the air has made it by now. The fuller a colour is already, the less it can gain.
  vec3 there = 1. - (1. - was) * (1. - was * .2);
  return vec4(white + (light - white) * (1. - there) + there * (share - kept) * (1. - white), 1. - kept * (1. - white));
}
/** Turns the paint that was there into another: what a colour gains is laid on as light, and only what it loses is taken away. */
vec4 instead(vec3 was, vec3 now) { return relit(was, min((now + .05) / (was + .05), 1.), clamp((now - was) / (1.02 - was), 0., 1.)); }
/** Light added to paint, which never burns out to white. */
vec3 lit(vec3 c, vec3 light) { return 1. - (1. - c) * exp(-light); }
`;

const panel = (look: string) => `${HEAD}
uniform vec4 area;
in vec2 at;
${look}
void main() { color = look() * amount; }`;

/** What flies knows from the maps where the air is open, so that whatever stands there hides it. */
export const OPEN = `
uniform sampler2D air;        // how much mist hangs over a spot: none where something stands, or where that is not known yet
uniform sampler2D front;      // what stands before the mist, to the pixel
/** How much shows of something that flies over this pixel: all of it in front (1), and only what hangs in open air behind (0). */
float open(float near) {
  vec2 spot = gl_FragCoord.xy / pixels;
  return max(smoothstep(.10, .40, texture(air, spot).r) * (1. - texture(front, spot).r), smoothstep(.40, .60, near));
}
`;

/** Line art: widths and distances are in pixels, so a line stays crisp at every size. */
const LINES = `
float chance(float a, float b) { return fract(sin(dot(vec2(a, b) + seed, vec2(127.1, 311.7))) * 43758.5453); }
/** Light of a line \`width\` pixels wide at \`d\` pixels from it: a crisp core in a thin glow. */
float stroke(float d, float width) {
  float w = max(width, .9);
  return (smoothstep(w * .5 + .7, w * .5 - .5, d) + .22 * exp(-d * d / (w * w * 9.)) + .10 * exp(-d / (w * 6.))) * min(1., width / .9);
}
`;

/** How far a plume starts from the middle of its panel, as a share of half its width, which leaves room for it to lean with the wind. */
export const PLUME_FOOT = 0.34;

/** How many of its own lengths something that flies draws out behind it. */
export const STREAK = 5;

/** How far to either side a jet lights the air, in halves of its width. */
export const JET_SPREAD = 7;

export const PATCHES = {
  /** One small living flame, or a ghost's: thin tongues of light that split and tear off, clear between them, around a small bright heart. */
  flame: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed + seed * 7.;
  vec4 n = texture(grain, vec2(at.x * .30 + seed, h * .30 - t * .30)), m = texture(grain, vec2(at.x * .85 - seed, h * .62 - t * .62));
  float x = at.x * .5 + (texture(grain, vec2(seed, h * .13 - t * .17)).r - .5) * 1.1 * h * h + (m.r - .5) * .16 * h;
  float broad = .24 * pow(max(sin(3.14159 * pow(clamp(h, 0., 1.), .58)), 0.), .8) * (.55 + .9 * n.b), side = abs(x) / max(broad, .001);
  float veil = smoothstep(1.05, .25, side) * smoothstep(0., .07, h) * smoothstep(1., .45, h + (n.g - .5) * .7);
  // Light runs up in folds, brightest where one is seen from its edge.
  float fold = 1. - abs(m.g * 2. - 1.), tongue = veil * (.14 + 1.1 * fold * fold * fold + .5 * smoothstep(.45, .95, side) * veil);
  vec2 q = vec2(x * 7., (h - .17) * 5.5), away = vec2(at.x, (h - .28) * 1.7);
  float core = exp(-dot(q, q)) * (.7 + .6 * m.b), flicker = .75 + .5 * texture(grain, vec2(t * .19, seed)).a;
  float halo = exp(-dot(away, away) * 4.5) * smoothstep(1., .4, length(at)) * .20;
  return shine((hue * (tongue * 1.5 + core * .5 + halo) + second * (core * 1.5 + tongue * fold * .4)) * strength * flicker * smoothstep(0., .16, h));
}`),
  /** Steam or smoke: thin sheets of it that rise, fold over each other, lean with the wind and thin out. */
  plume: panel(`
uniform float speed;
/** A sheet seen from its edge is bright, from its face it hardly shows. */
float fold(float n) { float edge = 1. - abs(n * 2. - 1.); return edge * edge; }
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed, tall = area.w / area.z;
  float middle = -${PLUME_FOOT} + .84 * pow(h, 1.35) + (sin(h * 3.1 - t * .23 + seed * 5.) * .07 + sin(h * 7.3 - t * .41) * .03) * h;
  float broad = .06 + .46 * pow(h, .85), x = (at.x - middle) / broad;
  // Height is read in widths of the plume, so its billows grow as it spreads and never stretch.
  vec2 q = vec2(x, tall * 3.4 * log(1. + 6.5 * h) - t);
  q += (textureLod(grain, q * .040 + vec2(seed, t * .006), 3.).rg - .5) * vec2(3., 2.4);
  float broadly = textureLod(grain, q * vec2(.085, .050) + seed, 2.).b;
  float sheets = fold(textureLod(grain, q * vec2(.120, .042) + vec2(.3, seed), 2.).r) * .62 + fold(textureLod(grain, q * vec2(.270, .100) + vec2(seed, .7 - t * .004), 2.).g) * .38;
  float body = exp(-x * x * 1.7) * smoothstep(.18, .72, broadly + .22 - h * .30), thick = body * (.22 + .95 * sheets);
  return vec4(mix(second, hue, clamp(.35 + sheets * 1.1 - x * .15, 0., 1.)), 1.) * clamp(thick, 0., 1.) * smoothstep(0., .07, h) * smoothstep(1., .35, h) * strength;
}`),
  /** A tall column of killing aura, dark smoke with veins of its own light. */
  column: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed;
  float middle = (sin(h * 4. - t * .5 + seed) * .06 + sin(h * 9. - t * .83) * .025) * h;
  float torn = (texture(grain, vec2(at.x * .3 + seed, h * .42 - t * .24)).b - .5) * .55 * (.3 + h);
  float broad = .30 + .34 * exp(-h * 9.) + .30 * h * h, u = clamp((at.x - middle) / broad + torn, -1., 1.);
  // Read round a cylinder, so the streaks wind about it and slip behind its edge.
  float turn = asin(u) / 3.14159;
  vec4 n = texture(grain, vec2(turn * .8 + h * .22 - t * .05, h * .17 - t * .19 + seed)), m = texture(grain, vec2(turn * 1.9 + h * .4 - t * .10, h * .21 - t * .33 - seed));
  float body = (1. - u * u) * smoothstep(1., .2, h + (n.b - .5) * .6) * smoothstep(0., .04, h) * smoothstep(1., .75, h);
  float cover = smoothstep(.26, .70, n.r * .6 + m.g * .4) * smoothstep(0., .95, body) * .75 * min(strength, 1.);
  vec4 light = shine(hue * (pow(1. - abs(m.r * 2. - 1.), 6.) * (.3 + n.g) * 1.5 + .10 + exp(-h * 13.) * .8) * body * strength);
  return light + vec4(second, 1.) * cover * (1. - light.a);
}`),
  /** Rings that spread over water, in groups, as the strokes of a bell send them out. */
  ripples: panel(`
uniform float speed;
vec4 look() {
  float r = length(at), t = time * speed, turn = atan(at.y, at.x);
  vec2 o = at / max(r, .001);
  float across = area.z / length(vec2(o.x, o.y * area.z / area.w)), w = clamp(area.z * .0022, .9, 3.2 * ratio);
  // The water carries them unevenly, and only here and there does a crest catch the light.
  vec4 water = texture(grain, at * vec2(.9, .55) + vec2(t * .011, -t * .008) + seed), small = texture(grain, at * vec2(3.4, 2.1) + vec2(-t * .023, t * .017));
  float s = r * 13. - t * 1.2 + r * (.24 * sin(turn * 3. + t * .3 + r * 9.) + .15 * sin(turn * 7. - t * .43 - r * 14.)) + (water.r - .5) * 1.1 * smoothstep(.05, .5, r) + (small.b - .5) * .20, ring = floor(s);
  float group = .5 + .5 * sin(ring * .9 + 2.6 * sin(ring * .23 + seed)), broken = smoothstep(.40, .78, texture(grain, at * vec2(1.7, .95) + vec2(t * .02, -t * .013) + vec2(seed, ring * .37)).g * .7 + small.r * .3);
  float fade = pow(max(1. - r, 0.), 1.2) * smoothstep(.02, .10, r) * smoothstep(.15, .8, group), d = (fract(s) - .5) / 13. * across;
  vec4 light = shine(hue * (smoothstep(w + .7, w * .2, abs(d)) * broken + (.10 + .16 * broken) * exp(-d * d / (w * w * 14.))) * fade * 1.7 * strength * (.8 + .4 * o.y));
  // Each crest throws a soft shadow into the trough behind it.
  float shade = exp(-(d + w * 3.6) * (d + w * 3.6) / (w * w * 10.)) * .42 * fade * min(strength, 1.);
  return light + vec4(second, 1.) * shade * (1. - light.a);
}`),
  /** Paint of one colour that breathes in its own light, unevenly and never as a whole. */
  glow: panel(`
uniform float speed;
vec4 look() {
  vec3 was = paint(vec2(0.), 0.);
  float t = time * speed, whole = texture(grain, vec2(t * .021, seed * .37)).r, spot = texture(grain, at * .22 + vec2(seed, -t * .024)).g;
  float breath = smoothstep(.15, .85, whole) * .65 + smoothstep(.25, .8, spot) * .55, r = length(at);
  // Mist may be of its tone, but never as vivid.
  float pure = vivid(hue), shine = own(was) * smoothstep(pure * .6, pure * .9, vivid(was)) * smoothstep(.12, .6, dot(was, LUMA)) * smoothstep(1., .35, r) * breath * strength, high = max(was.r, max(was.g, was.b));
  // It brightens only as far as its strongest colour allows, so fire never turns to lemon.
  return instead(was, was * min(1. + shine * .8, max(1., .97 / max(high, .01))) + hue * shine * .10 * (1. - high));
}`),
  /** A painted sun, as wide as five eighths of its patch. Its paint never moves: light runs out from the heart along its net, the cells between glow up and cool down, and long rays play in the air around it. */
  sun: panel(`
uniform float speed;
vec4 look() {
  float r = length(at) * 1.6, turn = atan(at.y, at.x) / TAU, t = time * speed + seed * 7.3, inside = smoothstep(.96, .84, r) * smoothstep(.22, .46, r);
  vec3 was = paint(vec2(0.), 0.);
  // A line of the net is brighter than what lies around it, a cell is not.
  vec3 soft = paint(vec2(0.), log2(max(area.z * .05, 1.)));
  float net = smoothstep(.0, .18, dot(was - soft, LUMA));
  float run = textureLod(grain, vec2(turn * 3., r * .42 - t * .075), 2.).g, cell = textureLod(grain, at * .55 + t * vec2(.008, -.005), 3.).r * .55 + textureLod(grain, at * 1.4 - t * vec2(.006, .009), 2.).b * .45;
  vec3 cooled = mix(vec3(1.), vec3(1., .74, .38), smoothstep(.68, .32, cell) * smoothstep(.85, .45, soft.b) * (1. - net)), golden = mix(vec3(1.), vec3(1., .90, .60), net * smoothstep(.72, .42, run));
  vec3 now = lit(was * mix(vec3(1.), cooled * golden, inside), vec3(1., .86, .52) * net * smoothstep(.52, .82, run) * inside);
  float ray = textureLod(grain, vec2(turn * 3., .4 - t * .012 + r * .05), 0.).r;
  now = lit(now, hue * own(was) * smoothstep(.35, .85, ray) * smoothstep(1.02, 1.12, r) * smoothstep(1.6, 1.05, r) * strength);
  return instead(was, now) * step(r, 1.6);
}`),
  /** Painted fire that licks. The heat draws its paint up and aside, more the higher it stands, and nothing but fire moves. */
  burn: panel(`
uniform float speed;
vec4 look() {
  float h = at.y * .5 + .5, t = time * speed, tall = area.w / area.z;
  vec2 q = vec2(at.x * .16 + seed * .31, h * tall * .32);
  vec4 n = texture(grain, q - vec2(0., t * .10)) - .5, m = texture(grain, q * 2.1 - vec2(.3, t * .22)) - .5;
  vec2 shift = vec2(n.x * .9 + m.y * .4, -.10 - n.z * .45 - m.a * .25) * area.z * .42 * smoothstep(.04, .8, h);
  vec3 was = paint(vec2(0.), 0.), moved = paint(shift, 0.), air = paint(vec2(0.), log2(max(area.z * .16, 1.)));
  // It narrows as it rises, so that what stands beside its tip never sways with it.
  float inside = smoothstep(1., .45, length(vec2(at.x * (1. + 2.8 * smoothstep(.22, .60, h)), max(at.y, at.y * .72)))) * smoothstep(0., .08, h);
  // Fire is brighter than what lies around it, though that may be lit in the same colour.
  float dim = .8 * dot(paint(vec2(0.), log2(max(area.z, 1.)) + .5), LUMA), least = max(.10, dim) + .16 * h, full = least + .22;
  float fire = max(own(was) * smoothstep(least, full, dot(was, LUMA)), max(own(moved) * smoothstep(least, full, dot(moved, LUMA)), own(air) * smoothstep(least, full, dot(air, LUMA) * 1.15))) * inside;
  // It covers what it burns before, because the scene may already have moved the paint there; between its tongues the air glows, and no dark paint is drawn into it.
  moved = max(moved, air * .92);
  return vec4(lit(moved, moved * strength * (.35 + n.a * 1.6 + m.r)), 1.) * fire;
}`),
  /**
   * A painted beam that streams. Broad waves of light run through it and, where there is room for them, strands that race each
   * in its own lane; between them the beam shows its own colour, and the air beside it is lit as they pass.
   */
  jet: panel(`
uniform float speed, scale;
uniform vec2 surge;           // seconds since its source last sent out light, and how strongly
/** A light with a round head and a long tail, once in every unit. */
float comet(float along) { float a = fract(along); return pow(a, 3.5) * smoothstep(1., .88, a); }
vec4 look() {
  float wide = area.z / ${JET_SPREAD}., tall = area.w * 2. / scale, x = at.x * ${JET_SPREAD}., h = at.y * .5 + .5;
  float on = (speed > 0. ? h : 1. - h) * tall, pace = abs(speed), come = time * pace;
  float ends = smoothstep(0., .04, h) * smoothstep(1., .88, h), wave = 0., strands = 0.;
  for (float i = 0.; i < 2.; i++) wave += 1.1 * comet((on - come * (.8 + .23 * i)) / (tall * (.52 + .21 * i)) + .4 * i);
  for (float i = 0.; i < 5.; i++) {
    vec4 lane = texture(grain, vec2(i * .173 + seed * .31, .37));
    float aside = (x - (i - 2.) * .42 - .10 * sin(on * .6 + i * 2.1 - time * 1.7)) / .19, room = 3. + 4. * lane.g;
    strands += 1.7 * exp(-aside * aside) * comet((on - come * (.8 + lane.r) + aside * aside * .3) / room + lane.b * 7.);
  }
  float light = mix(wave, wave * .45 + strands, smoothstep(3.5 * ratio, 9. * ratio, wide));
  float past = (on - surge.x * pace * 1.5) / max(tall * .13, 1.), crest = surge.y * exp(-past * past);
  // Its outline is read softly, or the shade between its lights would be drawn as a line around it.
  vec3 was = paint(vec2(0.), 0.), body = paint(vec2(0.), max(log2(wide * .7), 0.));
  float beam = smoothstep(1.25, .7, abs(x)) * ends * own(body) * smoothstep(-.02, .10, dot(body, LUMA) - dot(paint(vec2(0.), max(log2(wide * 3.), 1.)), LUMA));
  float air = exp(-max(abs(x) - .7, 0.) * .75) * ends * smoothstep(1., .55, abs(at.x)) * (1. - beam);
  vec3 glow = mix(hue, vec3(1.), .55) * beam * (light * 1.1 + crest * 2.) + hue * (was * 1.4 + .16) * air * (.2 + 1.1 * wave + 3. * crest);
  // Between its lights it falls back to the depth of its own colour.
  return relit(was, mix(vec3(1.), hue * .8 + .14, beam * .55 * (1. - min(light + crest, 1.))), 1. - exp(-glow * strength));
}`),
  /** The light a source throws on the paint around it, unsteady as the source is. What stands out of the dark catches it first. */
  cast: panel(`
uniform float speed, level;   // how bright the source is just now, over its rest
vec4 look() {
  float r = length(at);
  if (r > .97) return vec4(0.);
  vec3 was = paint(vec2(0.), 0.);
  float flicker = texture(grain, vec2(time * speed * .21, seed * .37)).r, edge = smoothstep(0., .12, dot(was - paint(vec2(0.), 3.), LUMA));
  float light = (.12 + .45 * flicker + level) * pow(max(1. - r, 0.), 1.7) * strength;
  // Coloured light keeps its colour on whatever it falls on.
  return instead(was, lit(was, hue * hue * (dot(was, LUMA) * (.55 + .8 * edge) + .06) * light));
}`),
  /** A wave of light that runs outward and wakes all paint of its colour on its way. */
  swell: panel(`
uniform float speed, scale;
uniform vec2 surge;
vec4 look() {
  vec2 uneven = texture(grain, at * .45 + seed).rg - .5;
  float r = length(at), behind = surge.x * speed - r - uneven.x * .16, drifting = behind - uneven.y * .5;
  // It grows out of nothing; its front is sharp on lines, and in the mist it is soft and ragged.
  float power = surge.y * strength * smoothstep(0., .22, surge.x * speed), crest = power * smoothstep(1., .8, r) * exp(behind > 0. ? -behind * 4. : -behind * behind * 420.), haze = power * smoothstep(1., .5, r) * exp(drifting > 0. ? -drifting * 4. : -drifting * drifting * 28.);
  if (max(crest, haze) < .008) return vec4(0.);
  vec3 was = paint(vec2(0.), 0.), soft = paint(vec2(0.), max(log2(scale * 1.2), 1.));
  // Paint is of its colour if it is as vivid, and it stands out from what is around it.
  float pure = vivid(hue), light = dot(was, LUMA), out_ = smoothstep(.0, .12, light - dot(soft, LUMA));
  float mark = own(was) * smoothstep(pure * .62, pure * .92, vivid(was)) * max(out_, .7 * smoothstep(.55, .8, light)) * crest;
  float glow = own(soft) * smoothstep(pure * .62, pure * .92, vivid(soft)) * smoothstep(.12, .40, dot(soft, LUMA)) * haze;
  // What is white already cannot grow brighter, so there the light shows by its colour.
  vec3 now = was * mix(vec3(1.), hue, min(glow, 1.) * .7 * smoothstep(.6, .9, light) * (1. - min(mark, 1.)));
  // It brightens along a curve that keeps light and dark apart, and only what stands out grows whiter.
  float high = clamp(max(was.r, max(was.g, was.b)), .01, .995);
  now *= (1. - pow(1. - high, 1. + min(mark, 1.2) * 1.5)) / high;
  now = lit(now, hue * (mark * .75 * out_ + glow * .32));
  // Red is soon full, and more light would only add green to it: warm paint keeps its own tone, and just its highlights grow paler.
  if (hue.r > hue.b) now.g = min(now.g, now.r * mix(was.g / max(was.r, .02), 1., .45 * min(out_ * mark, 1.)));
  return instead(was, now);
}`),
  /** A sign on a banner or a wall that lights up where it is written, and shines a little on what it is written on. */
  sign: panel(`
uniform float level, scale;
vec4 look() {
  vec3 was = paint(vec2(0.), 0.), near = paint(vec2(0.), max(log2(scale * .9), 0.));
  // What is written is more vivid than the cloth or the wall it stands on.
  float plain = vivid(paint(vec2(0.), max(log2(scale * 8.), 1.))), power = min(level * strength, 1.) * smoothstep(1., .7, abs(at.x)) * smoothstep(1., .85, abs(at.y));
  float ink = own(was) * smoothstep(.10, .34, vivid(was) - plain) * power, halo = own(near) * smoothstep(.03, .22, vivid(near) - plain) * power;
  float high = clamp(max(was.r, max(was.g, was.b)), .01, .995);
  vec3 now = was * (1. - pow(1. - high, 1. + ink * 1.7)) / high * mix(vec3(1.), hue, halo * (1. - ink) * .5 * smoothstep(.45, .8, high));
  return instead(was, lit(now, hue * (ink * .55 + halo * .28)));
}`),
};

/** A soul: smoke of pale light in which a wailing face shows, and which trails off like milk in water. */
export const SOUL = panel(`
vec4 look() {
  float t = time * .8 + seed * 9., down = smoothstep(.5, -1., at.y);
  vec2 q = at * vec2(.30, .42) + vec2(seed * .37, 0.);
  vec4 n = texture(grain, q * .8 + vec2(0., t * .05)), m = texture(grain, q * 2.3 + vec2(.4, t * .11));
  // It wavers, the more the farther from its brow.
  vec2 p = at + (n.rg - .5) * vec2(.12 + 1.25 * down, .10 + .12 * down) + (m.ba - .5) * (.07 + .16 * down), f = (p - vec2(0., .42)) / vec2(.30, .40);
  vec2 eye = vec2(abs(f.x) - .40, f.y - .04 - .16 * abs(f.x)) / vec2(.28, .21), mouth = (f - vec2(0., -.60)) / vec2(.19, .38);
  float hollow = max(exp(-dot(eye, eye) * 1.4), .9 * exp(-dot(mouth, mouth) * 1.4)), head = exp(-dot(f, f) * 1.3) * (1. - .96 * hollow);
  float broad = mix(.20, .55, down), veil = exp(-p.x * p.x / (broad * broad) * 2.2) * smoothstep(.5, -.1, p.y), smoke = smoothstep(.28, .85, n.b * .55 + m.r * .5);
  float edge = smoothstep(1., .6, abs(at.x)) * smoothstep(-1., -.35, at.y) * smoothstep(1., .85, at.y);
  return shine(hue * (head * (.62 + .58 * smoke) + veil * smoke * .50 + exp(-dot(at, at) * 2.6) * .16) * strength * edge);
}`);

/** How many rings a dial may have. */
export const DIAL_RINGS = 5;

/**
 * The painted rings of an array, each turned as one piece, with light that runs round their lines. Only the drawing on
 * them goes round; the light that lies on the platform stays where it falls.
 */
export const DIAL = panel(`
uniform vec4 rings[${DIAL_RINGS}];     // middle and axes of each ring in pixels from the middle of the dial, from the inmost out
uniform vec2 turns[${DIAL_RINGS}]; // how far each ring has turned, and the light on it
uniform float scale;
uniform vec4 beam;            // where a beam stands before the rings: its middle, half its width, its foot and its top
uniform vec2 surge;           // seconds since its middle last sent out a ring of light, and how strongly
uniform float runes;          // how many runes of light go round on the outermost ring
/** How far a spot is from the strokes of a rune, which says nothing. */
float rune(vec2 q, float key) {
  vec3 k = fract(sin(vec3(key, key + 7.3, key + 3.1) * 91.7) * 43758.5);
  float stem = max(abs(q.x - (k.x - .5) * .7), abs(q.y) - .82), bar = max(abs(q.y - (k.y - .5) * 1.1), abs(q.x) - .6);
  return min(min(stem, bar), abs(length(q - vec2(.5 - k.x, k.z - .5) * .8) - .36));
}
vec2 turned(vec2 p, float by) { float a = by * TAU; return vec2(cos(a) * p.x + sin(a) * p.y, cos(a) * p.y - sin(a) * p.x); }
float hidden(vec2 p) { return smoothstep(beam.y * 1.4, beam.y * .8, abs(p.x - beam.x)) * smoothstep(beam.z - beam.y, beam.z, p.y) * smoothstep(beam.w + beam.y, beam.w, p.y); }
vec4 look() {
  vec2 p = at * area.zw;
  vec4 from = vec4(rings[0].xy, 0., 0.), to = from;
  float past = 1., left = 0.;
  vec2 by = vec2(0.);
  for (int i = 0; i < ${DIAL_RINGS}; i++) {
    to = rings[i];
    by = turns[i];
    left = 1. - length((p - to.xy) / max(to.zw, .001));
    if (left > 0.) { past = i == 0 ? 1. - left : past; break; }
    past = -left;
    from = to;
  }
  if (left <= 0.) return vec4(0.);
  // Rings are never painted quite round one middle, so between two of them the drawing goes round on an ellipse between theirs.
  vec4 e = mix(from, to, past / (past + left));
  vec2 o = (p - e.xy) / max(e.zw, .5), q = e.xy + turned(o, by.x) * e.zw, other = e.xy + turned(o, by.x + .23) * e.zw;
  float blur = log2(max(scale * 1.1, 1.));
  vec3 was = paint(vec2(0.), 0.), light = paint(vec2(0.), blur);
  // Where the beam hides a part of a ring, another part of the same ring stands in for it. Two rings meet in the line between them, which stands.
  vec3 drawing = mix(paint(q - p, 0.) - paint(q - p, blur), paint(other - p, 0.) - paint(other - p, blur), hidden(q));
  vec2 border = vec2(left / fwidth(left), past / fwidth(past));
  float free = (1. - hidden(p)) * smoothstep(0., 1., (min(border.x, border.y) - .5) / max(.3 * scale, 2.));
  vec3 now = mix(was, max(light + drawing, 0.), free);
  float line = smoothstep(.02, .20, dot(now - light, LUMA)) * (1. - hidden(p)), turn = atan(o.y, o.x) / TAU;
  float run = pow(.5 + .5 * cos((turn - by.y) * TAU), 6.), breath = texture(grain, vec2(time * .031, seed + length(p) / area.z * .3)).r;
  float written = 0.;
  if (runes > 0. && to.z > area.z * .99) {
    float u = (turn - by.y * .3) * runes, high = (to.w - from.w) / ratio;
    vec2 cell = vec2(fract(u) * 2. - 1., past / (past + left) * 2. - 1.);
    float d = rune(cell, floor(u));
    // What stands on the platform is darker than it, and hides them.
    written = smoothstep(.85 * ratio, .2 * ratio, d / max(fwidth(d), .01)) * smoothstep(2.5, 6., high) * smoothstep(.96, .84, abs(cell.y)) * smoothstep(.20, .36, dot(paint(vec2(0.), 1.), LUMA)) * (1. - hidden(p));
  }
  // A ring of light runs outward over the drawing, and once it is there the rim answers.
  float out_ = length(at), front = surge.x / 1.3, behind = front - out_;
  float ring = surge.y * exp(behind > 0. ? -behind * 7. : -behind * behind * 500.) * smoothstep(1.5, .9, front), rim = surge.y * smoothstep(.90, .96, out_) * smoothstep(.9, 1., front) * exp(-max(front - 1., 0.) * 2.2);
  return instead(was, lit(now, hue * strength * (line * (run * 1.5 + breath * .4) + .16 * breath * smoothstep(1., .1, out_) + ring * (.45 + line * 2.2) + rim * (.3 + line * 1.8) + written * (.55 + 1.3 * run + 1.2 * ring))));
}`);

/** A shooting star, its head to the right. */
export const METEOR = panel(`
vec4 look() {
  float head = at.x * .5 + .5, y = at.y / (.16 + .84 * head);
  vec2 q = vec2((1. - head) * 2. * area.z / area.w - 1., at.y);
  return shine(mix(hue, vec3(1.), .5 * head) * (exp(-y * y * 14.) * head * head * head * smoothstep(1., .96, head) * 1.8 + exp(-dot(q, q) * 9.) * 1.6) * strength);
}`);

/** A band along a path, `half` its width in pixels to either side. */
const band = (half: string) => `#version 300 es
layout(location = 0) in vec4 spine;     // where it lies, and which way it runs
layout(location = 1) in vec4 lane;      // side, share of the path behind it, whether it passes in front, and how much room there is on this side
uniform vec2 pixels, origin;
uniform float scale, reach;             // pixels in a unit; half the ribbon's width
out vec4 v;                             // pixels to the side, share of the path, front, and the room as it is given
out vec2 edge;                          // -1 to 1 from one edge of the ribbon to the other, and how far away the edges are
void main() {
  float side = lane.x * ${half};
  v = vec4(side, lane.yzw);
  edge = vec2(lane.x, abs(side));
  gl_Position = vec4((origin + spine.xy * scale + vec2(-spine.w, spine.z) * side) / pixels * 2. - 1., 0., 1.);
}`;
/** A ribbon as wide as its light reaches. On the inside of a tight bend it stops where it would fold over itself. */
export const RIBBON = band('min(reach, scale * .92 * lane.w)');

const ribbon = (look: string) => `${HEAD}${LINES}
uniform float scale, reach, width, phase;
in vec4 v;
${look}
void main() { color = look() * amount; }`;

/** Lights with tails that run along a path. */
export const TRAIL = ribbon(`
uniform float span, line, lights, row, tail, ends;
vec4 look() {
  float d = abs(v.x), front = mix(.22, 1., smoothstep(-.5, .35, v.z));
  vec4 n = texture(grain, vec2(v.y * span * .021 - time * .03, v.x / reach * .22 + seed));
  // A veil of finer threads drifts about the line.
  float rest = line * ((.55 + .9 * n.r) * stroke(d, width) + .5 * exp(-d * d / (reach * reach * .10)) * smoothstep(.45, .8, n.g));
  float u = v.y * lights - phase, room = span / max(lights, 1.), run = 0., head = 0.;
  for (float i = -1.; i < 2.; i++) {
    // Each light keeps its own brightness and its own place in the row all the way.
    float k = floor(u) + i, id = mod(k, row), behind = (k + .5 + .8 * (chance(id, 1.) - .5) - u) * room, bright = .30 + .70 * chance(id, 2.);
    float fade = exp(-max(behind, 0.) / tail * 2.6), away = length(vec2(behind * scale, v.x)) / (width * 1.8 + 1.8 * ratio);
    run += bright * fade * stroke(length(vec2(min(behind, 0.) * scale, v.x)), width * (.6 + 1.5 * fade * fade));
    head += bright * (exp(-away * away) * 1.7 + .30 * exp(-away * .8));
  }
  float moving = step(.5, lights) * smoothstep(1., .5, d / reach), open = ends > 0. ? smoothstep(0., ends, v.y) * smoothstep(1., 1. - ends, v.y) : 1.;
  return shine((hue * (rest + run * 1.4 * moving) + mix(hue, vec3(1.), .6) * head * moving) * 1.6 * strength * front * open);
}`);

/**
 * The light of a sword: a needle of white light with a sharp point, cool only at its edges, and behind it a tail as thin
 * as a hair. Close up the sword shows in it, and the mist it passes takes up a little of its light.
 */
export const SWORD = ribbon(`${OPEN}
uniform float blade;          // its length in pixels, where it is now
vec4 look() {
  float back = v.y, d = abs(v.x), close = smoothstep(70., 150., blade / ratio), tip = clamp(back / .22, 0., 1.);
  float needle = pow(max(1. - back, 0.), .6), steel = back < .82 ? 1. - .25 * back : .42 * step(back, .97);
  float broad = max(blade * .016, .95 * ratio) * tip * (2. - tip) * mix(needle, steel, close);
  // Close up the steel is bright along its ridge, and one side of it lies in shade.
  float body = smoothstep(broad + .5, broad - .5, d) * step(.004, broad) * mix(1., (.62 + .38 * smoothstep(-.8, .8, v.x)) * (1. - .3 * d / max(broad, .1)), close);
  float hilt = (back - .82 + d / blade * .5) * 110., guard = close * exp(-hilt * hilt) * smoothstep(blade * .040 + .7, blade * .040 - .7, d) * .55;
  float past = max(d - broad, 0.) / (broad * .5 + 1.5 * ratio), rim = exp(-past * past) * smoothstep(-.03, .12, back) * smoothstep(1.15, .7, back);
  float hair = smoothstep(1.2 * ratio, 0., d) * smoothstep(.6, 1., back) * exp(-(back - .8) * .75) * smoothstep(${STREAK}., ${STREAK - 2}., back);
  // The mist it passes takes up its light, before it as well as behind.
  float halo = exp(-d * d / (blade * blade * .030)) * smoothstep(-.45, .35, back) * exp(-max(back - .5, 0.) * .9);
  vec3 light = mix(hue, vec3(1.), .92) * (body + guard) * 3. + hue * rim * 1.7 + mix(hue, vec3(1.), .3) * hair * 1.7 + hue * halo * dot(paint(vec2(0.), 2.), LUMA) * mix(.62, .42, close);
  return shine(light * strength) * open(v.z);
}`);

/**
 * A furnace that is ridden through the air, as the painting shows one: a bronze vessel under a curved roof, which stays almost
 * upright whatever its way, on two fires that draw out into threads behind it.
 */
export const FURNACE = ribbon(`${OPEN}
uniform float blade;          // its length in pixels, where it is now
uniform vec2 way;             // which way it flies on the screen
vec2 turned(vec2 p, float by) { return vec2(cos(by) * p.x - sin(by) * p.y, sin(by) * p.x + cos(by) * p.y); }
vec4 look() {
  // Everything is measured in its own lengths: behind its tip and to the right of its way, and from its middle with its front to the right.
  vec2 aside = vec2(way.y, -way.x), q = way * (.5 - v.y) + aside * v.x / blade;
  float front = way.x < 0. ? -1. : 1., tilt = .35 * front * asin(clamp(way.y, -.95, .95));
  vec2 p = turned(q, -tilt) * vec2(front, 1.);
  float wide = abs(p.x), eave = .09 + .14 * p.x * p.x + 2.2 * p.x * p.x * p.x * p.x, high = clamp((p.y - eave) / (.40 - eave), 0., 1.);
  float roof = min(.05 + .45 * pow(1. - high, 1.6) - wide, min(p.y - eave, .42 - p.y)), belly = min(min(.12 + .75 * (p.y + .24), .30) - wide, min(eave + .01 - p.y, p.y + .26));
  float knob = max(max(.045 - length(p - vec2(0., .56)), .055 - length((p - vec2(0., .48)) * vec2(.8, 2.))), min(.018 - wide, .11 - abs(p.y - .48)));
  float vessel = max(max(roof, belly), knob), cover = clamp(.5 + vessel * blade, 0., 1.);
  // Slate between gilded ridges, lit from the upper left, over dark bronze.
  float gilt = max(smoothstep(.034, .010, abs(p.y - eave - .012)) * step(wide, .5), step(max(roof, belly), knob)), ribs = .5 + .5 * cos(p.x / (.06 + .45 * (1. - high)) * 22.);
  vec3 tone = roof > belly ? mix(vec3(.10, .15, .19), vec3(.30, .40, .46), ribs * .55 + high * .35) : mix(vec3(.09, .10, .11), vec3(.40, .37, .31), smoothstep(.08, .0, abs(wide - .17)) * .7);
  tone = mix(tone, mix(vec3(.34, .27, .18), vec3(.78, .65, .45), smoothstep(-.3, .6, p.y - p.x * 1.6)), gilt * .9) * (1. + .3 * p.y - .45 * p.x);
  float fire = 0., threads = 0.;
  for (int i = 0; i < 2; i++) {
    vec2 at_ = turned((i == 0 ? vec2(-.36, -.07) : vec2(-.17, -.24)) * vec2(front, 1.), tilt), d = vec2(v.y - .5 + dot(at_, way), v.x / blade - dot(at_, aside));
    float far = max(d.x, 0.), flank = d.y / (.05 + .035 * far), lick = .7 + .6 * texture(grain, vec2(far * .35 - time * 1.3, float(i) * .4 + .1)).r;
    fire += exp(-dot(d, d) * 300.) * 2. + step(0., d.x) * exp(-flank * flank - far * 1.3 * lick);
    for (float side = -1.; side < 2.; side += 2.) threads += smoothstep(1.2 * ratio, 0., abs(d.y - side * (.012 + .020 * far)) * blade) * smoothstep(0., .1, far) * exp(-far * .62 * lick);
  }
  vec2 glow = q + way * .55;
  float halo = exp(-dot(glow, glow) * 2.2) * smoothstep(.78, .35, abs(v.x) / blade) * (.10 + dot(paint(vec2(0.), 2.), LUMA));
  vec4 light = shine((mix(hue, vec3(1.), .8 * clamp(fire - .3, 0., 1.)) * fire * 2. + mix(hue, vec3(1.), .4) * threads * 1.7 + hue * halo * .7) * strength);
  return (light + vec4(tone, 1.) * cover * (1. - light.a)) * open(v.z);
}`);

/** The lights that run unevenly through a painted line, for the line itself and for the air around it. */
const RUNNING = `
in vec2 edge;
uniform float gap, tail, speed;
uniform float loose;          // 1 where water or fire moves the paint of the line, so that only light may be laid on it
uniform vec4 surges;          // seconds since its source sent out the last two lights, each with its strength; none of these runs in a row
/** How brightly the lights shine at a pixel, and how brightly their heads do. */
vec2 lights() {
  // A light has a round head: beside the line it comes a little later and begins more softly.
  float u = v.y / gap - phase, run = 0., head = 0., aside = abs(v.x) / scale, late = aside * aside / (tail * .5), front = max(tail * .16, width / scale * .6) + aside * .7;
  bool pulsed = surges.y > 0.;
  for (float i = -1.; i < (pulsed ? 1. : 2.); i++) {
    float k = floor(u) + i, id = mod(k, 97.), behind = (k + .5 + .4 * (chance(id, 1.) - .5) - u) * gap, bright = .6 + .4 * chance(id, 2.);
    if (pulsed) { vec2 surge = i < 0. ? surges.xy : surges.zw; behind = surge.x * speed - v.y; bright = surge.y; }
    behind -= late;
    float near = exp(-behind * behind / (front * front));
    run += bright * (behind > 0. ? exp(-behind / tail * 2.6) : near);
    head += bright * near;
  }
  float n = texture(grain, vec2(v.y / tail * .6 - time * .02, v.x / width * .13 + seed)).r;
  return vec2(min(run * (.6 + .8 * n) * strength, 1.), min(head, 1.)) * smoothstep(0., tail * .35, v.z);
}
/** Inside a tight bend the ribbon is narrower than a light so wide, which is gone before the ribbon ends. */
float within(float wide) {
  float side = abs(v.x), limit = (edge.y + side) / max(1. + sign(v.x) * edge.x, .001);
  return smoothstep(0., min(wide * .7, limit), limit - side);
}
/** How much a spot is white ground. That cannot grow brighter, so there light shows by its colour, and white lines on it stay white. Paint that moves is not tinted. */
float pale(float light, float around) { return (1. - loose) * smoothstep(.58, .86, around) * smoothstep(.10, -.02, light - around); }
/** Lays the new paint over the old one. From paint that moves nothing is taken: it may be another by now. */
vec4 laid(vec3 was, vec3 now) { return instead(was, loose > 0. ? max(now, was) : now); }
`;

/** The painted line lights up where a light runs through it. */
export const VEIN = ribbon(`${RUNNING}
uniform float body;
vec4 look() {
  float side = v.x / width;
  vec2 power = lights() * within(width);
  if (power.x < .008) return vec4(0.);
  // Its colour is read a little softly: a single pixel of another tone would stay dark between lit ones.
  vec3 soft = paint(vec2(0.), log2(max(scale * .6, 1.))), was = paint(vec2(0.), log2(max(scale * .15 * loose, 1.)));
  float light = dot(was, LUMA), around = dot(paint(vec2(0.), log2(max(scale * 1.4, 2.))), LUMA), white = pale(light, around);
  // What stands out of the paint around it takes most of the light, so that broad things keep their texture.
  float line = own(soft) * max(smoothstep(-.04, .12, light - around), .85 * white) * exp(-side * side * 2.2), hot = line * power.x;
  // The light has the colour of the line and is white only at its hottest.
  vec3 now = was + (1. - was) * mix(second, vec3(1.), .45 * line * power.y) * hot;
  // On a pale ground it shows by its colour, but what glows white itself only gains.
  now = mix(now, mix(second, now * second, .5), hot * .8 * white * (1. - smoothstep(.03, .12, light - around)));
  now += (1. - now) * mix(second, vec3(1.), power.y * .75) * body * exp(-side * side * 7.) * power.x;
  return laid(was, now);
}`);

/** What is around a painted line lights up as a light passes. */
export const AIR = ribbon(`${RUNNING}
uniform vec2 halo;            // how far in pixels a light shines around the line, and how strongly
vec4 look() {
  float air = exp(-v.x * v.x / (halo.x * halo.x)) * within(halo.x) * halo.y * lights().x;
  if (air < .006) return vec4(0.);
  vec3 soft = paint(vec2(0.), log2(max(scale * .6, 1.))), was = paint(vec2(0.), log2(max(scale * .15 * loose, 1.)));
  float light = dot(was, LUMA), around = dot(paint(vec2(0.), log2(max(scale * 1.4, 2.))), LUMA), white = pale(light, around);
  // It keeps its own colour over whatever lies there. However strong it is, paint that was brighter than its neighbour stays brighter.
  return laid(was, lit(was * mix(vec3(1.), second, .7 * air * white), second * (.12 + around + light * own(soft) * step(.5, halo.y)) * air * 1.7 * (1. - white)));
}`);

/** A band that stands upright on a skyline, however steep that is. */
export const CURTAIN = band('reach');

/**
 * Painted fire over a skyline. Its strokes travel a short way along their own sweep, up and to the right, and tongues of
 * light of three sizes run up through them. Where no fire is painted nothing burns, and nothing is drawn up from below the skyline.
 */
export const FIRE = ribbon(`
/** The light of fire, from a red ember to its yellow heart. */
vec3 ember(float heat) { return vec3(1., .16 + .60 * heat, .02 + .26 * heat * heat); }
vec4 look() {
  float h = v.x / reach * .5 + .5, over = h * 2. * reach / scale, t = time + seed;
  vec2 p = vec2(v.y, over + v.w), sweep = vec2(.60, .80);
  float along = dot(p, sweep), aside = dot(p, vec2(sweep.y, -sweep.x));
  vec4 bend = texture(grain, vec2(aside * .012, along * .009 - t * .06)) - .5;
  aside += bend.r * 7.;
  float big = texture(grain, vec2(aside * .026, along * .008 - t * .13)).g, mid = texture(grain, vec2(aside * .066 + .3, along * .020 - t * .30)).b, small = texture(grain, vec2(aside * .16, along * .046 - t * .62)).r;
  // Two samples of the paint take turns, so it runs for ever and never leaves its place.
  float turn = t * .55 + bend.g * 1.4, a = fract(turn), b = fract(turn + .5), share = abs(1. - 2. * a), room = min(3.4, over * .7) * scale;
  vec2 way = (sweep + vec2(sweep.y, -sweep.x) * (mid - .5) * .9) * room;
  vec3 was = paint(vec2(0.), 0.), soft = paint(vec2(0.), log2(max(scale * 1.6, 2.))), moved = mix(paint(-way * (a - .5), 0.), paint(-way * (b - .5), 0.), share);
  // Smoke is of the same tone as fire, but not as vivid.
  float heat = own(soft) * smoothstep(.48, .80, vivid(soft)) * smoothstep(.10, .42, dot(soft, LUMA)), inside = smoothstep(.0, .07, h) * smoothstep(1., .75, h) * smoothstep(0., 7., v.z);
  float tongue = smoothstep(.44, .78, big * .50 + mid * .34 + small * .16 + heat * .14) * heat, core = smoothstep(.52, .84, mid * .5 + small * .28 + big * .22 + heat * .12) * heat;
  // The light lies in the strokes: it is strongest where they are.
  vec3 now = lit(moved, ember(.15 + .75 * core) * (tongue * .55 + core * .75) * (.22 + 1.15 * dot(moved, LUMA)) * strength);
  // Fire is never greener than it is yellow.
  now.g = min(now.g, now.r * .88);
  return vec4(now, 1.) * smoothstep(.0, .5, heat) * inside;
}`);

/** A thin ring of light with highlights that run around it. */
export const HALO = ribbon(`
/** A highlight with a long tail, and a short slope ahead of it. */
float chase(float turn, float tail) { float a = fract(turn); return max(exp(-a * tail), smoothstep(.94, 1., a)); }
vec4 look() {
  float d = v.x, turn = v.y, run = chase(phase - turn, 7.) + .7 * chase(phase * .62 - turn + .4, 10.);
  float n = texture(grain, vec2(turn * 4. - phase, seed + .3)).r;
  float light = stroke(abs(d), width * (1. + run)) * (.5 + .4 * n + 1.5 * run) + stroke(abs(d - width * 4.5), width * .5) * (.22 + run);
  light += exp(-d * d / (reach * reach * .10)) * (.05 + .16 * n + .6 * run);
  return shine(mix(hue, second, clamp(run, 0., 1.) * .8) * light * smoothstep(1., .6, abs(d) / reach) * 1.5 * strength * mix(.4, 1., smoothstep(-1., .7, v.z)));
}`);

/** Stars that twinkle each in its own time. */
export const STARS = `#version 300 es
layout(location = 0) in vec4 star;      // where it is, its width, and its own number
uniform vec2 pixels, origin;
uniform float scale, time, ratio;
uniform vec2 chase;                     // seconds from one post to the next, and how many there are; 0 for stars
out float bright;
out float broad;
void main() {
  if (chase.y > 0.) {
    // The round quickens and slows a little.
    float since = mod((time + .8 * sin(time * .31) + .5 * sin(time * .173 + 2.)) / chase.x - star.w, chase.y) * chase.x;
    bright = smoothstep(0., .18, since) * exp(-since * 1.1);
    broad = clamp(star.z * scale, 7. * ratio, 120. * ratio);
    gl_Position = vec4((origin + star.xy * scale) / pixels * 2. - 1., 0., 1.);
    gl_PointSize = broad;
    return;
  }
  // Its pace wanders, or it would blink like a signal.
  float beat = sin(time * (.5 + star.w * 1.7) + star.w * 91. + 1.7 * sin(time * (.17 + .21 * star.w) + star.w * 31.) + .9 * sin(time * .113 + star.w * 63.)) * .5 + .5, flash = pow(sin(time * (.11 + .13 * star.w) + star.w * 47.) * .5 + .5, 24.);
  bright = .35 + .4 * beat + .9 * flash;
  broad = clamp(star.z * scale, 5. * ratio, 60. * ratio) * (.85 + .5 * flash);
  gl_Position = vec4((origin + star.xy * scale) / pixels * 2. - 1., 0., 1.);
  gl_PointSize = broad;
}`;

export const STAR = `${HEAD}
uniform vec2 chase;
in float bright;
in float broad;
void main() {
  if (chase.y > 0.) {
    // The stone itself takes up the light, and shines on what is next to it.
    vec3 was = paint(vec2(0.), 0.);
    float r = length(gl_PointCoord * 2. - 1.), around = smoothstep(1., .1, r) * bright * strength;
    color = instead(was, lit(was, hue * (dot(was, LUMA) * 1.4 + .26) * around + mix(hue, vec3(1.), .5) * exp(-r * r * 26.) * bright * strength)) * amount;
    return;
  }
  vec2 q = abs(gl_PointCoord * 2. - 1.);
  float r = length(q), px = broad * .5;
  // Two thin spikes, as a bright star draws in the eye.
  float spikes = exp(-q.y * q.y * px * px / .9 - q.x * 3.2) + exp(-q.x * q.x * px * px / .9 - q.y * 3.2);
  float light = exp(-r * r * 60.) * 2.4 + exp(-r * 6.) * .55 + spikes * .8 * smoothstep(3., 9., px) * bright;
  color = shine(mix(hue, vec3(1.), exp(-r * 8.) * .8) * light * bright * strength * 2. * smoothstep(1., .5, r)) * amount;
}`;

/** Joints of the coarse line from which a bolt's light spreads. */
export const JOINTS = 9;

/** The channels of a bolt, each tapering to its tip. */
export const BOLT = `#version 300 es
layout(location = 0) in vec4 spine;     // where it lies from the storm's middle, and the way across it
layout(location = 1) in vec3 lane;      // side, how much of the bolt has struck before here, width beside the main channel
uniform vec2 pixels, origin;
uniform float scale, width, ratio;
out vec3 v;
void main() {
  float w = width * lane.z * mix(1., .35, lane.y), side = lane.x * (w * 1.6 + 1.5 * ratio);
  v = vec3(side, lane.y, w);
  gl_Position = vec4((origin + spine.xy * scale + spine.zw * side) / pixels * 2. - 1., 0., 1.);
}`;

export const CORE = `${HEAD}
uniform float struck;
in vec3 v;
void main() {
  float d = abs(v.x), light = smoothstep(v.z * .5 + .8, v.z * .5 - .5, d) * min(1., v.z) + .5 * exp(-d * d / (v.z * v.z + ratio));
  // It comes out of the cloud, and feels its way down before it burns whole.
  light *= smoothstep(-.02, .05, v.y) * smoothstep(struck, struck - .06, v.y) * (1. - .45 * v.y);
  color = shine(mix(hue, vec3(1.), .72) * light * 2.6 * strength) * amount;
}`;

/** The light a bolt throws into the air. What a glowing line sends out falls off with the distance from all of it, so no joint shows. */
export const GLARE = panel(`
uniform vec2 joints[${JOINTS}];
uniform float cloudy;         // whether it comes out of a cloud
vec4 look() {
  vec2 p = at * area.zw;
  float light = 0.;
  for (int i = 0; i < ${JOINTS - 1}; i++) {
    vec2 q = p - joints[i], run = joints[i + 1] - joints[i];
    float whole = max(length(run), .01), s = dot(q, run) / whole, d = sqrt(max(dot(q, q) - s * s, 0.) + 70. * ratio * ratio);
    light += (atan(whole - s, d) + atan(s, d)) / d;
  }
  float mist = texture(grain, p / (520. * ratio) + seed).r * .6 + texture(grain, p / (190. * ratio) - seed).g * .4;
  // The cloud it leaves is lit from within.
  vec2 cloud = (p - joints[0]) / (area.z * .45);
  light = (light * 3.4 * ratio + 2.2 * cloudy * smoothstep(.36, .74, mist) * exp(-dot(cloud, cloud) * 1.6)) * (.35 + 1.1 * mist) * smoothstep(1., .35, length(at));
  // What is bright already takes less of it, so white threads stay threads.
  light *= 1. - .68 * smoothstep(.30, .85, dot(paint(vec2(0.), 1.), LUMA));
  return shine((hue * light + light * light * .12) * strength);
}`);
