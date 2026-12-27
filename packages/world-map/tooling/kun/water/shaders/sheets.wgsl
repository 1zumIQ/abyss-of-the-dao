// The body of the waves: the sheets themselves, and the brush strokes that run along their strands.

const VIEWER = vec3f(0., -RISE, TILT);

/** Which way the surface looks that is seen, and whether that is its back. */
struct Face { normal: vec3f, back: bool }
fn faceOf(normal: vec3f) -> Face {
  let back = dot(normal, VIEWER) < 0.;
  return Face(select(normal, -normal, back), back);
}
/** How light the water is at a spot of a sheet. */
fn toneOf(fan: Fan, face: Face, strand: f32, v: f32) -> f32 {
  let a = clamp(strand, 0., 1.);
  let lit = dot(face.normal, normalize(vec3f(-.46, -.28, .84)));
  var tone = mix(.180, .310, smoothstep(0., .62, v)) + .13 * lit;
  // Its outer strands lie in the light, and below them it is hollow, darkest where the crest hangs over it.
  tone += fan.ridge * .17 * (1. - smoothstep(.07 * fan.lit, fan.lit, a)) * smoothstep(.03, .40, v);
  tone += fan.ridge * .09 * smoothstep(.55, .86, v) * (1. - smoothstep(.15, .5, a));
  tone -= fan.sinks * (1. - smoothstep(0., .62, v));
  tone -= fan.ridge * smoothstep(.24, .80, a) * mix(.06, .15, smoothstep(.35, .85, v));
  return tone - select(0., .05, face.back) + fan.light;
}
/** Light paint that thins out over the dark sea would turn grey. So what goes gets blue as it does. */
fn going(fan: Fan, tone: f32) -> f32 {
  let gone = 1. - fan.body * smoothstep(0., .3, fan.strokes);
  return tone - .62 * gone * max(0., tone - .34);
}

/** How brightly its edge is lit there. */
fn rimOf(fan: Fan, a: f32, v: f32) -> f32 {
  return smoothstep(.30, .8, v) * step(.02, fan.over) * fan.ridge * mix(1., .25, clamp(a, 0., 1.));
}

/** Where a sheet comes out of the sea: each of its strands begins somewhere else, as brush strokes do. */
fn begins(fan: Fan, a: f32, v: f32) -> f32 {
  let seed = u32(fan.seed) + 401u;
  let late = .55 + .45 * noise(vec2f(a * 11., .3), seed) + .25 * noise(vec2f(a * 37., 4.3), seed + 1u);
  let beside = fan.merges.x * (1. - smoothstep(0., .42, a)) + fan.merges.y * smoothstep(.58, 1., a);
  let there = smoothstep(0., .07 + .25 * beside, v - (fan.fades + beside) * max(0., late));
  // The hollow behind a crest is lost in the dark under it.
  if (fan.ridge == 0. && fan.over > .1 && fan.stands < 1.5) { return there * (1. - smoothstep(.50, .94, v)); }
  if (fan.frays < .5) { return there; }
  // What does not roll over runs out in the same way.
  let early = .55 + .45 * noise(vec2f(a * 9., 7.3), seed + 2u) + .25 * noise(vec2f(a * 31., 9.3), seed + 3u);
  return there * smoothstep(0., .07, 1. - v - fan.fades * max(0., early));
}

/** Where the water is that lies so many map units along a strand. */
fn carried(own: u32, strand: f32, s: f32) -> vec3f {
  return pointAt(own, strand, clamp(s / pointAt(own, clamp(strand, 0., 1.), 0.).w, 0., 1.)).xyz;
}
/** How many pixels water goes in the time of a picture. It lies so far along a strand, and `speed` is its share of the
 * speed of the wave. */
fn movesAt(own: u32, strand: f32, s: f32, speed: f32) -> vec2f {
  let flow = fans[own].flow;
  let before = own + MOST_WAVES;
  let after = before + MOST_WAVES;
  return pixelOf(carried(after, strand, s + (fans[after].flow - flow) * speed)) -
      pixelOf(carried(before, strand, s + (fans[before].flow - flow) * speed));
}

// ---- The sheets

struct Sheet {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  /** On which strand, from 0 for the outermost to 1, and how far up that. */
  @location(1) at: vec2f,
  @location(2) runs: f32,
  @location(3) moves: vec2f,
  @location(4) near: f32,
  @location(5) @interpolate(flat) own: u32,
}
/** Between each two strands lies a strip of a sheet. The number of an instance tells the wave and the first strand. */
@vertex fn sheetCorner(@builtin(vertex_index) corner: u32, @builtin(instance_index) number: u32) -> Sheet {
  let own = number / (ACROSS - 1);
  let i = number % (ACROSS - 1) + (corner & 1u);
  let j = corner / 2u;
  let here = grids[own * POINTS + i * ALONG + j];
  let at = vec2f(f32(i) / (ACROSS - 1), f32(j) / (ALONG - 1));
  let s = at.y * here.w;
  let near = nearness(here.xyz);
  return Sheet(
    clipOf(pixelOf(here.xyz), near), facing(&grids, own, i, j), at, s - fans[own].flow, movesAt(own, at.x, s, 1.), near,
    own,
  );
}

struct Painted {
  /** Times how much it covers, which is the last number. */
  @location(0) colour: vec4f,
  /** How many pixels it goes in the time of a picture, and how much its edge is lit. All of it times what it covers. */
  @location(1) facts: vec4f,
}
fn painted(tone: f32, hue: f32, moves: vec2f, rim: f32, cover: f32) -> Painted {
  return Painted(vec4f(colourOf(clamp(tone, .05, .97), hue), 1.) * cover, vec4f(moves, rim, 1.) * cover);
}

/** Veils of water that lie one over the other. Each has one bright, clear edge and from there grows darker until the
 * next one lies over it. `field` counts them, and `strong` is how light such an edge is. */
fn veils(field: f32, seed: u32, fine: f32, line: f32, strong: f32) -> f32 {
  // In pixels, so that an edge is a brush line wherever the sheet is narrow or wide.
  let steep = max(1e-4, length(vec2f(dpdx(field), dpdy(field))));
  let which = i32(floor(field));
  let within = field - f32(which);
  let own = chance(u32(which + 512), seed, 0u);
  let other = chance(u32(which + 512), seed, 3u);
  let before = chance(u32(which + 511), seed, 0u);
  let behind = within / steep;
  let ahead = (1. - within) / steep;
  let glow = exp(-within * mix(2.2, 5.5, other)) * mix(.35, 1., own) - .30;
  // The last pixel before the edge already belongs half to the next veil.
  let next = mix(.35, 1., before) - .30;
  let halves = clamp(.5 - ahead * .7, 0., .5) + clamp(.5 - behind * .7, 0., .5);
  let body = mix(glow, (glow + next) / 2., halves * .6);
  let edge = (1. - smoothstep(line * .4, line * 1.3, abs(behind - line * .4))) * mix(.1, 1., other * other) * strong;
  let shadow = exp(-ahead / (fine * 2.2)) * .28 * own;
  // Where they are too narrow to be seen they melt into one.
  return (body + edge - shadow) * (1. - smoothstep(.10, .36, steep));
}
/** The brushwork on a sheet at a spot of its water: how much lighter or darker than the sheet itself. */
fn brushwork(fan: Fan, strand: f32, v: f32, runs: f32) -> f32 {
  let seed = u32(fan.seed) * 23u;
  let time = scene.time * .35;
  let y = runs / 430.;
  // Large veils cross the strands at a slant and end in points. Their edges have small barbs.
  let wander = 1.10 * restless(vec3f(strand * 2., y * .7, time), seed) +
      .38 * restless(vec3f(strand * 4.5, y * 1.6, time * 1.3), seed + 1u);
  let barbs = restless(vec3f(strand * 9., runs / 64., time), seed + 4u);
  let a = strand + .06 * noise(vec2f(runs / 330., strand * 2.2), seed + 21u) * smoothstep(0., .25, strand);
  let px = scene.scale;
  let crest = smoothstep(.30, .85, v);
  let large = .210 * veils(2.7 * a + wander + .03 * barbs, seed + 11u, 6. * px, 2. * px, .35 + .5 * crest);
  let middle = .080 * veils(6. * a + 2.2 * wander + .05 * barbs, seed + 12u, 4. * px, 1.4 * px, .4 + .5 * crest);
  return (large + middle) * smoothstep(0., .10, v);
}

/** Where a sheet is all foam: above 0 in the cap of its crest. Strokes of foam give it its edge. */
fn capOf(fan: Fan, a: f32, v: f32, runs: f32) -> f32 {
  let seed = u32(fan.seed) + 77u;
  let loose = .07 * restless(vec3f(a * 5., runs / 170., scene.time * .5), seed) +
      .03 * restless(vec3f(a * 14., runs / 90., scene.time * .7), seed + 1u);
  // On the back of the wave, along its outermost strands, it reaches farther down.
  let back = .16 * (1. - smoothstep(0., .14, a)) - .12 * smoothstep(.2, .7, a);
  return v + loose + back - fan.foam;
}

@fragment fn paintSheet(in: Sheet) -> Painted {
  let fan = fans[in.own];
  let face = faceOf(normalize(in.normal));
  let a = in.at.x;
  let v = in.at.y;
  let broad = clouds(vec2f(a * 4. + .001 * in.runs, in.runs / 360.), u32(fan.seed) + 31u);
  let work = brushwork(fan, a, v, in.runs);
  let tone = toneOf(fan, face, a, v) + .045 * broad + work;

  let inside = capOf(fan, a, v, in.runs);
  let steep = max(1e-5, length(vec2f(dpdx(inside), dpdy(inside))));
  let foam = clamp(inside / steep / (3. * scene.scale) + .5, 0., 1.) * step(.001, fan.heads);
  let white = .68 - .18 * smoothstep(.1, .8, a) + .75 * work + .05 * dot(face.normal, vec3f(-.5, 0., .86));

  let rim = select(rimOf(fan, a, v), smoothstep(.55, .95, v), fan.stands > 1.5);
  let hue = mix(fan.hue + .9 * broad, -.2, foam);
  return painted(going(fan, mix(tone, white, foam)), hue, in.moves, rim, begins(fan, a, v) * fan.solid * fan.body);
}

// ---- The strokes

/** One kind of stroke: a leaf that runs along the strands, clear on the side of the light and lost on the other. */
struct Brush {
  /** Least and most, in map units. */
  lengths: vec2f,
  widths: vec2f,
  /** How much lighter or darker than the water below, or how light by itself if it is foam. */
  tones: vec2f,
  strengths: vec2f,
  /** Between which parts of a strand they lie, and on which strands: 0 is the outermost, 1 the innermost. */
  spans: vec2f,
  sides: vec2f,
  /** How much the hairs of the brush show, and how soon it is lost on its far side: 0 not at all, 1 at once. */
  split: f32,
  lost: f32,
  /** How far it may stray beyond the edge of the sheet, below 0. */
  stray: f32,
  /** How light the line is that runs along its clear edge, and how unsteady its edges are. */
  line: f32,
  wavy: f32,
  /** A number of its own, and whether it is foam. */
  seed: f32,
  foam: f32,
}
@group(0) @binding(7) var<uniform> brushes: array<Brush, KINDS>;

struct Stroke {
  @builtin(position) position: vec4f,
  /** Along it from 0 to 1, across it from -1 to 1. */
  @location(0) at: vec2f,
  @location(1) tone: f32,
  @location(2) hue: f32,
  @location(3) strength: f32,
  /** In pixels. */
  @location(4) width: f32,
  @location(5) moves: vec2f,
  @location(6) salt: vec2f,
  @location(7) rim: f32,
  @location(8) @interpolate(flat) kind: u32,
}

/** So far the strokes of a wave go round, in map units: one that has run off the crest begins anew at the foot. */
const ROUND = 1700.;

/** How wide the back of a wave is at a third of its height. */
fn broadOf(own: u32) -> f32 { return distance(pointAt(own, .1, .35).xyz, pointAt(own, .9, .35).xyz) / .8; }

/** Where a stroke is, on which strand and how far up that. */
struct Along { at: vec4f, strand: f32, v: f32 }
/** Where it is `s` map units along its strand, from which it strays a little. */
fn onStroke(fan: Fan, brush: Brush, own: u32, which: u32, life: u32, a: f32, middle: f32, s: f32) -> Along {
  let slant = .00042 * noise(vec2f(a * 3., middle / 260.), life % 13u + 90u) +
      .00022 * (chance(which, life, 13u) * 2. - 1.);
  // Neighbours meander together, or the water would look combed.
  let seed = u32(fan.seed) * 7u + 911u;
  let runs = s - fan.flow * .55;
  let meanders = .085 * noise(vec2f(runs / 330., a * 2.2), seed) + .040 * noise(vec2f(runs / 150., a * 4.5), seed + 1u);
  // On a wide wall that is not as large a share of it.
  let shares = min(1., 520. / max(broadOf(own), 1.));
  var strand = a + shares * (slant * (s - middle) + .025 * noise(vec2f(s / 210., f32(which) * .37), life) +
      meanders * smoothstep(0., .25, a) * smoothstep(0., .25, 1. - a));
  let v = clamp(s / pointAt(own, clamp(strand, 0., 1.), 0.).w, 0., 1.);
  // Beyond the crest none strays.
  let stray = mix(brush.stray, .004, smoothstep(.45, .70, v));
  strand = clamp(strand, stray, 1. - stray);
  return Along(pointAt(own, strand, v), strand, v);
}

/** One end of a stroke across its way, in pixels. */
struct Edge {
  place: vec2f,
  /** Where that is, from -1 at its clear edge to 1 at the other. It is less where there is a dark gap. */
  across: f32,
  /** Half the width of the stroke, never less than about a pixel, and how much weaker a thinner one is instead. */
  halfWide: f32,
  weaker: f32,
  near: f32,
}
const THINNEST = .55;

/** A ribbon lies on the sheet: its edges are strands too, so it bends with the water and gets narrow towards the crest.
 * `gone` is how far one has gone along it, `share` half its width as a share of the strands, and `side` below 0 for its
 * clear edge. */
fn ribbonAt(brush: Brush, own: u32, which: u32, life: u32, here: Along, gone: f32, share: f32, side: f32) -> Edge {
  let first = gone / 150. + f32(which) * 3.1;
  let second = gone / 60. + f32(which) * 1.7;
  let swings = vec2f(
    noise(vec2f(first, 0.), life) + .5 * noise(vec2f(second, 0.), life + 1u),
    noise(vec2f(first, 7.3), life) + .5 * noise(vec2f(second, 7.3), life + 1u),
  );
  let edges = clamp(here.strand + vec2f(-1., 1.) * share * (1. + brush.wavy * swings), vec2f(0.), vec2f(1.));
  let clear = pointAt(own, edges.x, here.v).xyz;
  let lost = pointAt(own, edges.y, here.v).xyz;
  let one = pixelOf(clear);
  let other = pixelOf(lost);
  let wide = distance(one, other);
  let halfWide = max(wide / 2., THINNEST);
  let weaker = min(1., wide / 2. / THINNEST);
  if (side > 0.) { return Edge(other, 1., halfWide, weaker, nearness(lost)); }
  // Beyond its clear edge there is room for the dark gap.
  let gap = 3. * scene.scale;
  let way = select(vec2f(0.), (one - other) / wide, wide > 1e-3);
  return Edge(one + way * gap, -1. - gap / halfWide, halfWide, weaker, nearness(clear));
}
/** A thin line lies flat in the picture. What is seen from the side is narrower. */
fn lineAt(own: u32, here: Along, along: vec2f, wide: f32, side: f32) -> Edge {
  let pixel = pixelOf(here.at.xyz);
  let across = vec2f(-along.y, along.x);
  let beside = pointAt(own, here.strand + .02, here.v).xyz - pointAt(own, here.strand - .02, here.v).xyz;
  let flat = pixelOf(here.at.xyz + beside) - pixel;
  let shows = clamp(abs(dot(flat, across)) / max(1e-3, length(beside) * scene.scale), .22, 1.);
  let thin = wide / 2. * scene.scale * shows;
  let halfWide = max(thin, THINNEST);
  let place = pixel + across * side * halfWide;
  return Edge(
    place, select(-side, side, dot(flat, across) > 0.), halfWide, min(1., thin / THINNEST), nearness(here.at.xyz),
  );
}

/** A stroke is a strip that bends BENDS times. The number of an instance tells the wave, the brush and the stroke. */
@vertex fn strokeCorner(@builtin(vertex_index) corner: u32, @builtin(instance_index) number: u32) -> Stroke {
  let which = number % MOST_STROKES;
  let kind = number / MOST_STROKES % KINDS;
  let own = number / MOST_STROKES / KINDS;
  let fan = fans[own];
  let brush = brushes[kind];
  let seed = u32(fan.seed) * 131u + u32(brush.seed) * 17u + 7u;
  // The strokes are carried round and round: one that has run off the crest begins anew at the foot as another one.
  let speed = .86 + .28 * chance(which, seed, 1u);
  let way = chance(which, seed, 2u) + fan.flow * speed / ROUND;
  let life = seed + u32(i32(floor(way)) + 64) * 977u;
  let middle = fract(way) * ROUND - 200.;
  let a = mix(brush.sides.x, brush.sides.y, chance(which, life, 3u));
  let long = mix(brush.lengths.x, brush.lengths.y, chance(which, life, 4u));
  let w = chance(which, life, 5u);
  // On a wall, which is seen from farther away, they are narrower.
  let width = mix(brush.widths.x, brush.widths.y, w * w) * select(1., .62, fan.stands > 1.5);
  let q = f32(corner / 2u) / BENDS;
  let side = select(-1., 1., (corner & 1u) == 1u);

  let here = onStroke(fan, brush, own, which, life, a, middle, middle + (q - .5) * long);
  let behind = onStroke(fan, brush, own, which, life, a, middle, middle + (q - .6 / BENDS - .5) * long);
  let ahead = onStroke(fan, brush, own, which, life, a, middle, middle + (q + .6 / BENDS - .5) * long);
  let goes = pixelOf(ahead.at.xyz) - pixelOf(behind.at.xyz);
  let along = select(vec2f(1., 0.), goes / length(goes), length(goes) > 1e-3);
  let strand = here.strand;
  let v = here.v;

  // When there are to be fewer strokes, one after the other grows thin.
  let left = smoothstep(0., .22, fan.strokes * 1.22 - chance(which, life, 14u));
  // Short strands take small strokes only, or these would lie there like shards.
  let fits = min(1., pointAt(own, clamp(strand, 0., 1.), 0.).w / 460.);
  var edge: Edge;
  if (brush.line > 0.) {
    let taper = pow(clamp(sin(PI * pow(q, .8)), 0., 1.), .8);
    let broad = max(80., broadOf(own));
    // On a narrow swell they are narrow too, or it would be a board.
    let half = min(width, .30 * broad) / 2. * taper * left * fits * fits;
    edge = ribbonAt(brush, own, which, life, here, q * long, half / broad, side);
  } else {
    let taper = pow(clamp(sin(PI * pow(q, .72)), 0., 1.), 1.15) *
        (1. + .22 * noise(vec2f(q * 5. + f32(which) * 3.1, side), life));
    edge = lineAt(own, here, along, width * taper * left * fits * fits, side);
  }

  let i = u32(clamp(strand * (ACROSS - 1) + .5, 0., ACROSS - 1));
  let j = u32(clamp(v * (ALONG - 1) + .5, 0., ALONG - 1));
  let face = faceOf(facing(&grids, own, i, j));
  let isFoam = brush.foam > 0.;
  // Light and dark ribbons lie together in bands, or none of them would tell.
  let bands = noise(vec2f(strand * 4.2, (v * here.at.w - fan.flow) / 620.), u32(fan.seed) + 611u);
  let below = select(toneOf(fan, face, strand, v) + .10 * bands, -.20 * smoothstep(.08, .7, strand), isFoam);
  var there = smoothstep(brush.spans.x - .08, brush.spans.x + .10, v) *
      (1. - smoothstep(brush.spans.y - .05, brush.spans.y, v));
  // At its very ends a strand gives none of them.
  there *= begins(fan, strand, v) * step(v, .9995);
  // Foam is thickest at the crest and along the outermost strands.
  if (isFoam) {
    let thin = v - fan.foam + .10 + .22 * (1. - smoothstep(0., .3, strand)) - .12 * smoothstep(.2, .7, strand) -
        .30 * chance(which, life, 12u);
    there *= step(.001, fan.heads) * smoothstep(-.02, .05, thin);
  }

  var out: Stroke;
  out.at = vec2f(q, edge.across);
  out.position = clipOf(edge.place, edge.near + 7. + 2. * chance(which, life, 9u));
  out.tone = going(fan, below + mix(brush.tones.x, brush.tones.y, chance(which, life, 6u)));
  out.hue = fan.hue + (chance(which, life, 8u) * 2. - 1.) * 1.1;
  // What is left of a ribbon that thins out is not its line alone.
  out.strength = mix(brush.strengths.x, brush.strengths.y, chance(which, life, 7u)) * there * edge.weaker *
      step(.001, left) * fan.solid * select(1., smoothstep(0., .6, left), brush.line > 0.) *
      smoothstep(0., .30, fan.strokes);
  out.width = edge.halfWide * 2.;
  out.moves = movesAt(own, strand, v * here.at.w, speed);
  out.salt = vec2f(chance(which, life, 10u), chance(which, life, 11u)) * 60.;
  out.rim = rimOf(fan, strand, v);
  out.kind = kind;
  return out;
}

@fragment fn paintStroke(in: Stroke) -> Painted {
  let brush = brushes[in.kind];
  let q = in.at.x;
  let x = in.at.y;
  let soft = 1.1 / max(1.1, in.width / 2.);
  let edge = 1. - smoothstep(1. - soft, 1., abs(x));
  // From its clear side, at -1, it is lost towards the other.
  let lost = mix(1., 1. - smoothstep(1. - 1.9 * brush.lost, 1., x), step(.01, brush.lost));
  // The hairs of the brush part where the stroke runs out.
  let hairs = noise(vec2f(x * in.width * .14 + in.salt.x, q * 2.4 + in.salt.y), 5u);
  let dry = smoothstep(-.25, .35, hairs + 1.25 - brush.split * (.30 + 1.6 * q));
  var body = in.strength * edge * lost * dry;
  // Pixels from its clear edge.
  let off = (x + 1.) * in.width / 2.;
  var tone = in.tone - .030 * x + .012 * hairs + .05 * (1. - smoothstep(0., 3.2, off)) * step(.01, brush.lost);
  if (brush.line > 0.) {
    // A light line of unlike strength, and beyond it a dark gap.
    let press = .55 + .45 * noise(vec2f(q * 6. + in.salt.x, in.salt.y), 9u);
    let ends = smoothstep(0., .12, q) * smoothstep(1., .86, q);
    let line = (1. - smoothstep(.9 * scene.scale, 2.3 * scene.scale, abs(off - scene.scale))) * ends * press;
    tone += brush.line * line * (.16 + .26 * in.rim);
    body = max(body, in.strength * line * smoothstep(-.6, .6, off));
    if (off < 0.) {
      tone = in.tone - .17;
      body = .5 * in.strength * exp(off / (1.1 * scene.scale)) * ends * press;
    }
  }
  return painted(tone, select(in.hue, in.hue * .3 - .2, brush.foam > 0.), in.moves, in.rim, body);
}
