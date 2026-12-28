// The sheets of water: how a net of a few strands becomes a surface, and how the water on it is painted.

/** A sheet of water: strands that run from where it leaves the sea to where it is torn, and beyond that. */
struct Sheet {
  /** STRANDS strands of KNOTS knots each: east, north and up, and how light the water is there. */
  net: array<vec4f, STRANDS * KNOTS>,
  /** How wide it is and how long its strands are, how far its water has run along them, and a number of its own. */
  wide: f32,
  long: f32,
  flow: f32,
  seed: f32,
  /** How far up its strands the water has come, over which share of them it is torn there, how much of it is there at all
   * (above 1 it is whole, and at 0 it is gone), and how much foam runs in it. */
  front: f32,
  torn: f32,
  thin: f32,
  foam: f32,
  /** How far in it is torn at its first and at its last strand, and how far in it is lost there in the water beside it. */
  sides: vec2f,
  merges: vec2f,
  /** Over which share of its strands it comes out of the sea, how much lighter it is, how blue (-1) or green (1), and how
   * coarse the brush is. */
  foot: f32,
  light: f32,
  hue: f32,
  brush: f32,
  /** How far it is torn to lace and not to rags, how far it has gone from light to blue, how far the sea has climbed up on it
   * to where that really stands (0 is never), and how far it has been torn on while it fell. */
  lace: f32,
  going: f32,
  drowns: f32,
  spent: f32,
}
/** The sheets of this moment. After MOST_SHEETS come the same half a picture earlier, and then half a picture later. */
@group(0) @binding(1) var<storage, read> sheets: array<Sheet>;

/** East, north and up, and how light it is: one strand after the other. */
@group(0) @binding(3) var<storage, read_write> outGrids: array<vec4f>;
@group(0) @binding(4) var<storage, read> grids: array<vec4f>;

/** The curve through four knots, between the middle two. */
fn curve(a: vec4f, b: vec4f, c: vec4f, d: vec4f, t: f32) -> vec4f {
  return b + .5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a)));
}

/** Lays out a strand: the strands of a sheet across, the sheets down, the moments deep. */
@compute @workgroup_size(ACROSS) fn layStrands(@builtin(global_invocation_id) id: vec3u) {
  let own = id.y + id.z * MOST_SHEETS;
  let a = f32(id.x) / (ACROSS - 1);
  let at = a * (STRANDS - 1);
  let first = min(i32(at), STRANDS - 2);
  var line: array<vec4f, KNOTS>;
  for (var k = 0; k < KNOTS; k += 1) {
    var four: array<vec4f, 4>;
    for (var n = 0; n < 4; n += 1) { four[n] = sheets[own].net[clamp(first + n - 1, 0, STRANDS - 1) * KNOTS + k]; }
    // Beyond the last strand it goes on as it came.
    if (first == 0) { four[0] = 2. * four[1] - four[2]; }
    if (first == STRANDS - 2) { four[3] = 2. * four[2] - four[1]; }
    line[k] = curve(four[0], four[1], four[2], four[3], at - f32(first));
  }
  let seed = u32(sheets[own].seed) * 7u;
  let long = sheets[own].long;
  for (var j = 0; j < ALONG; j += 1) {
    let v = f32(j) / (ALONG - 1) * BEYOND;
    let along = f32(j) / (ALONG - 1) * (KNOTS - 1);
    let k = min(i32(along), KNOTS - 2);
    let before = select(line[max(k - 1, 0)], 2. * line[0] - line[1], k == 0);
    let after = select(line[min(k + 2, KNOTS - 1)], 2. * line[KNOTS - 1] - line[KNOTS - 2], k == KNOTS - 2);
    var here = curve(before, line[k], line[k + 1], after, along - f32(k));
    // No strand runs quite as smoothly as it was traced: it swings to both sides as the water runs along it.
    let goes = seen(line[k + 1].xyz - line[k].xyz);
    let aside = vec2f(-goes.y, goes.x) / max(length(goes), 1e-3);
    let runs = v * long - sheets[own].flow;
    let swings = 7. * waves(vec3f(a * 2.6, runs / 230., 3.5), seed) + 3.2 * waves(vec3f(a * 6., runs / 95., 7.5), seed + 1u);
    let much = smoothstep(0., .25, v) * min(1., long / 420.);
    here = vec4f(here.x + aside.x * swings * much, here.y, here.z + aside.y * swings * much / RISE, here.w);
    outGrids[(own * ACROSS + id.x) * ALONG + u32(j)] = here;
  }
}

/** A spot of a sheet, so far across and so far along. */
fn pointAt(own: u32, a: f32, v: f32) -> vec4f {
  let at = vec2f(clamp(a, 0., 1.), clamp(v / BEYOND, 0., 1.)) * vec2f(ACROSS - 1, ALONG - 1);
  let low = min(vec2u(at), vec2u(ACROSS - 2, ALONG - 2));
  let t = at - vec2f(low);
  let first = (own * ACROSS + low.x) * ALONG + low.y;
  return mix(
    mix(grids[first], grids[first + 1u], t.y), mix(grids[first + ALONG], grids[first + ALONG + 1u], t.y), t.x,
  );
}

struct Skin {
  @builtin(position) position: vec4f,
  /** On which strand, from 0 for the first to 1, and how far up that. */
  @location(0) at: vec2f,
  @location(1) light: f32,
  /** How many pixels its water goes in the time of a picture. */
  @location(2) moves: vec2f,
  @location(3) near: f32,
  /** How high above the sea it is. */
  @location(4) high: f32,
  @location(5) @interpolate(flat) own: u32,
}
/** Between each two strands lies a strip of a sheet. The number of an instance tells the sheet and the first strand. */
@vertex fn sheetCorner(@builtin(vertex_index) corner: u32, @builtin(instance_index) number: u32) -> Skin {
  let own = number / (ACROSS - 1);
  let i = number % (ACROSS - 1) + (corner & 1u);
  let j = corner / 2u;
  let here = grids[(own * ACROSS + i) * ALONG + j];
  let at = vec2f(f32(i) / (ACROSS - 1), f32(j) / (ALONG - 1) * BEYOND);
  let before = own + MOST_SHEETS;
  let after = before + MOST_SHEETS;
  let long = sheets[own].long;
  let was = pointAt(before, at.x, at.y + (sheets[before].flow - sheets[own].flow) / long).xyz;
  let soon = pointAt(after, at.x, at.y + (sheets[after].flow - sheets[own].flow) / long).xyz;
  let near = nearness(here.xyz);
  return Skin(clipOf(pixelOf(here.xyz), near), at, here.w, pixelOf(soon) - pixelOf(was), near, here.z, own);
}

struct Painted {
  /** Times how much it covers, which is the last number. */
  @location(0) colour: vec4f,
  /** How many pixels it goes in the time of a picture, and how near it is. All of it times what it covers. */
  @location(1) facts: vec4f,
}
/** What lies nearer than this has been painted already. */
@group(0) @binding(5) var painted: texture_depth_2d;
fn isPainted(position: vec4f) -> bool {
  return position.z <= textureLoad(painted, vec2u(position.xy), 0) + .12 / DEEP;
}

/** A spot of the water: how far across the sheet and how far along it, in map units, and how both go from one pixel of the
 * picture to the next. What is told of the water there is told of the water itself, so it goes along with it. */
struct Spot { x: f32, runs: f32, dx: vec2f, druns: vec2f }
/** Waves on a sheet: how high they are, and how they rise from one pixel to the next, in map units. Each of them is so
 * wide and so long. */
struct Swell { high: f32, steep: vec2f }
fn swellOf(at: Spot, wide: f32, long: f32, restless: f32, seed: u32) -> Swell {
  let own = wavesOf(vec3f(at.x / wide, at.runs / long, restless), seed);
  return Swell(own.x, (own.y / wide * at.dx + own.z / long * at.druns) * scene.scale);
}
/** Bends the way in which the water runs. */
fn bentBy(at: Spot, much: f32, by: Swell) -> Spot {
  return Spot(at.x + much * by.high, at.runs, at.dx + much * by.steep / scene.scale, at.druns);
}
/** How far from where a swell is 0 a spot lies, in map units. */
fn offLine(own: Swell) -> f32 { return own.high / max(length(own.steep), 1e-4); }
/** A line of such a width in map units, or a fainter one where that is less than a pixel. */
fn lineOf(off: f32, wide: f32) -> f32 {
  let least = .8 / scene.scale;
  let half = max(wide / 2., least);
  return (1. - smoothstep(half - least, half + least, abs(off))) * min(1., wide / 2. / least);
}
/** How much is seen of something that is so wide: where the sheet is pinched it melts into what is beside it. */
fn seenOf(at: Spot, wide: f32) -> f32 { return smoothstep(1.6, 4.5, wide / max(length(at.dx), 1e-4)); }

/** Water as the brush leaves it: how light it is, and how blue or green. */
struct Brushed { tone: f32, hue: f32 }
/**
 * One stroke of a brush at a spot, both told in strokes across and along: it has a pointed, clear tip and is lost towards its
 * tail and a little on one side. How much of it is seen there, how far that is from its tail (0) to its tip (1), where its
 * middle lies, how much light its clear edge has, and chances of its own.
 */
struct Stroke { cover: f32, tip: f32, middle: vec2f, edge: f32, more: vec4f, last: vec4f }
fn strokeIn(cell: vec2i, place: vec2f, wide: f32, pixel: f32, seed: i32) -> Stroke {
  let who = vec4i(inLaps(cell), seed, 0);
  let lots = lotsOf(who);
  let middle = vec2f(cell) + .5 + .5 * (lots.xy - .5);
  let q = (place.y - middle.y) / (.92 * mix(.5, 1., lots.z));
  if (abs(q) >= 1.) { return Stroke(); }
  let more = lotsOf(who + vec4i(0, 0, 0, 1));
  let tip = .5 + .5 * q;
  let half = .56 * mix(.45, 1., lots.w) * 2.4 * pow(tip, .55) * pow(1. - tip, .85);
  let bend = (more.x - .5) * .8 * tip * tip + (more.y - .5) * .4 * q;
  let across = (place.x - middle.x - bend) * select(-1., 1., more.z > .35);
  let off = (half - abs(across)) * wide;
  if (off < -1.5) { return Stroke(); }
  let lost = smoothstep(.02, .62, tip) * mix(1., smoothstep(-1., .35, across / max(half, 1e-3)), .75);
  let edge = lineOf(off - 1., 1.8) * smoothstep(-.2, .3, across) * smoothstep(.3, .7, tip);
  return Stroke(smoothstep(-.7, .7, off / pixel) * lost, tip, middle, edge, more, lotsOf(who + vec4i(0, 0, 0, 2)));
}
/** Which of the cells round a spot comes next. Of two strokes that lie over each other always the same one is on top. */
fn cellOf(first: vec2i, k: i32, layer: i32) -> vec2i { return first + vec2i(select(k % 3 - 1, 1 - k % 3, layer == 1), k / 3 - 1); }
/**
 * Strokes that lie over each other like tongues of a flame. They are so wide and so long, and the water carries them along.
 * The lightest are so much `lighter` than the water, and the darkest so much `darker`. Strokes of `foam` are pale whatever they lie on, and the more
 * of it there is the more of them there are.
 */
fn strokesOn(at: Spot, wide: f32, long: f32, own: Brushed, lighter: f32, darker: f32, foam: f32, seed: u32) -> Brushed {
  var out = own;
  let place = vec2f(at.x / wide, at.runs / long);
  let first = vec2i(floor(place));
  let pixel = max(length(at.dx), 1e-4);
  let shows = smoothstep(.40, .16, pixel / wide);
  if (shows <= 0.) { return out; }
  for (var layer = 0; layer < 2; layer += 1) {
    for (var k = 0; k < 9; k += 1) {
      let stroke = strokeIn(cellOf(first, k, layer), place, wide, pixel, i32(seed) + layer * 97);
      if (stroke.cover <= 0. && stroke.edge <= 0.) { continue; }
      let press = mix(.45, 1., stroke.more.w) * shows;
      let luck = stroke.last.x * 2. - 1.;
      var tone = own.tone + select(darker, lighter, luck > 0.) * luck * (1. + .25 * (stroke.tip - .6));
      var cover = stroke.cover * press;
      if (foam >= 0.) {
        tone = .81 + .10 * luck + .08 * (stroke.tip - .6);
        cover = stroke.cover * mix(.75, 1., stroke.more.w) * shows * smoothstep(0., .10, foam * 1.1 - stroke.last.z);
      }
      out.tone = mix(out.tone, tone, cover);
      out.hue = mix(out.hue, own.hue + 2. * (stroke.last.y * 2. - 1.), cover * .8);
      // A little light along its clear edge, near the tip.
      out.tone += .07 * stroke.edge * press * step(0., luck);
    }
  }
  return out;
}

@fragment fn paintSheet(in: Skin) -> Painted {
  let own = in.own;
  let seed = u32(sheets[own].seed) * 23u;
  let time = scene.time;
  let v = in.at.y;
  let wide = sheets[own].wide;
  let x = in.at.x * wide;
  let runs = v * sheets[own].long - sheets[own].flow;
  let flat = Spot(x, runs, vec2f(dpdx(x), dpdy(x)), vec2f(dpdx(runs), dpdy(runs)));
  if (isPainted(in.position) || v > sheets[own].front * (1. + .5 * sheets[own].torn)) { discard; return Painted(); }
  // What is narrow is painted with a finer brush.
  let k = sheets[own].brush * clamp(wide / 250., .30, 1.15);

  // Nothing runs quite along the strands.
  var at = bentBy(flat, 30. * k, swellOf(flat, 130. * k, 330. * k, time * .16, seed));
  at = bentBy(at, 10. * k, swellOf(flat, 46. * k, 120. * k, time * .24, seed + 1u));
  at = bentBy(at, 3. * k, swellOf(flat, 17. * k, 40. * k, time * .3, seed + 2u));
  // Whatever is torn, is torn along these waves, which the water draws out.
  let f1 = swellOf(at, 38. * k, 210. * k, time * .3, seed + 3u);
  let f2 = swellOf(at, 15. * k, 84. * k, time * .4, seed + 4u);
  let f3 = swellOf(at, 6.4 * k, 32. * k, time * .5, seed + 5u);
  let torn = f1.high + .55 * f2.high + .30 * f3.high;
  let steep = f1.steep + .55 * f2.steep + .30 * f3.steep;

  // How far it still is to its end, as a share of what is torn. There it runs out in rags, or in lace: in strings that lie
  // where two waves cross 0, meet, and part again round open eyes. Nothing of it reaches the end of the net.
  // What falls is torn on and on, from its end down to its foot: eyes open in it, until only threads are left round them.
  let uneven = waves(vec3f(at.x / (70. * k), runs / 900., 9.5), seed + 6u);
  let spent = sheets[own].spent;
  let ahead = min((sheets[own].front * (1. + .5 * uneven * sheets[own].torn) - v) / max(sheets[own].torn, 1e-3), 1.3) - spent * mix(SPENT_LOW, SPENT_HIGH, v);
  let within = smoothstep(BEYOND - .01, BEYOND - .10, v);
  let rags = min(ahead - .16 + .62 * torn * smoothstep(1.5, .5, ahead), 1.2 * within - .4) / max(length(.62 * steep), .006);
  let coarse = swellOf(at, 42. * k, 150. * k, time * .22, seed + 7u);
  let fine = swellOf(bentBy(at, 34. * k, coarse), 19. * k, 66. * k, time * .3 + 5., seed + 8u);
  let whole = clamp(ahead + .12, 0., 1.);
  let strings = max(
    (.72 * pow(whole, 1.35) - .02 - abs(coarse.high)) / max(length(coarse.steep), .004),
    (.64 * pow(clamp(ahead * 1.15 - .1, 0., 1.), 1.6) - .02 - .8 * abs(fine.high)) / max(.8 * length(fine.steep), .004),
  );
  // From here on `edge` is how far within its outline a spot lies, in map units.
  let lace = mix(sheets[own].lace, 1., smoothstep(0., .35, spent));
  var edge = mix(rags, strings, lace);
  // Its sides swing, and long rags hang on them.
  let swings = vec2f(
    waves(vec3f(runs / (210. * k), .5, time * .3), seed + 9u), waves(vec3f(runs / (210. * k), 20.5, time * .3), seed + 9u),
  );
  let sides = (vec2f(x, wide - x) - sheets[own].sides * (.7 + .6 * swings - .9 * torn)) / (scene.scale * max(length(flat.dx), 1e-4));
  if (sheets[own].sides.x > 0.) { edge = min(edge, sides.x); }
  if (sheets[own].sides.y > 0.) { edge = min(edge, sides.y); }
  var there = smoothstep(-.6, .6, edge * scene.scale) * smoothstep(0., .3, within);

  // It comes out of the sea in single strokes, and is lost in them where there is other water beside it. When it goes, one
  // stroke goes after the other. And where it falls back into the sea it sinks.
  let strokes = .5 + .62 * waves(vec3f(at.x / (17. * k), runs / (250. * k), 6.5), seed + 18u) +
      .26 * waves(vec3f(at.x / (7. * k), runs / (120. * k), 8.5), seed + 21u);
  let beside = vec2f(x, wide - x) / max(sheets[own].merges, vec2f(.01));
  let comes = min(v / max(sheets[own].foot, 1e-3), min(beside.x, beside.y));
  let sea = highAt(vec2f(seenAt(vec2u(in.position.xy)).x, (TILT * in.high - in.near) / RISE), 0);
  let above = select(1e3, in.high - sea + 6. + 34. * (strokes - .5) + 240. * (1. - sheets[own].drowns), sheets[own].drowns > 0.);
  there *= smoothstep(-.16, .16, comes * 1.35 - strokes * 1.1 - .08) * smoothstep(0., .35, comes) *
      smoothstep(-.14, .14, sheets[own].thin * 1.25 - strokes * 1.05 - .08) * smoothstep(0., 9., above);
  if (there < .004) { discard; return Painted(); }

  // How light it is: as the design has it there, in broad bands. Where it is light, and towards its end, it foams.
  let bands = waves(vec3f(at.x / (95. * k), runs / (560. * k), time * .1), seed + 12u) +
      .5 * waves(vec3f(at.x / (40. * k), runs / (330. * k), time * .14), seed + 13u);
  let light = .44 + 1.12 * (in.light + sheets[own].light - .44);
  let foamy = clamp(.55 * sheets[own].foam * smoothstep(1.3, .1, ahead) + 2.9 * (light - .43) + .30 * bands, 0., 1.);
  var brushed = Brushed(light + .12 * bands - .19 * foamy, sheets[own].hue + 1.2 * bands);
  brushed = strokesOn(at, 88. * k, 380. * k, brushed, .16, .20, -1., seed + 14u);
  brushed = strokesOn(at, 48. * k, 210. * k, brushed, .15, .18, -1., seed + 15u);
  brushed = strokesOn(at, 23. * k, 105. * k, brushed, .07, .08, -1., seed + 16u);
  // Foam lies over that in pale strokes and in small torn pieces.
  brushed = strokesOn(at, 44. * k, 200. * k, brushed, 0., 0., foamy, seed + 19u);
  brushed = strokesOn(at, 21. * k, 100. * k, brushed, 0., 0., foamy * 1.05, seed + 20u);
  let white = smoothstep(-.7, .7, (torn + 1.3 * foamy - 1.26) / max(length(steep), .006) * scene.scale);
  var tone = mix(brushed.tone, max(.82 + .10 * f2.high, brushed.tone), white * .75);
  // Bright veins of foam run through it, meet and part again, drawn out long by the water: closest where that thins out.
  let net = clamp(.75 * foamy + .55 * bands + .5 * smoothstep(2.2, .4, ahead) - .12, 0., 1.) * mix(.5, 1., lace);
  let veins = swellOf(at, 34. * k, 330. * k, time * .2, seed + 22u);
  let hairs = swellOf(bentBy(at, 12. * k, veins), 15. * k, 170. * k, time * .3, seed + 24u);
  let threads = net * max(
    lineOf(offLine(veins), 1.6 + 2.8 * net) * seenOf(at, 22. * k), .8 * lineOf(offLine(hairs), 1.2 + 1.3 * net) * seenOf(at, 10. * k),
  );
  tone = mix(tone, max(tone + .12, .78), threads * .85);
  // The hairs of the brush.
  tone += .034 * waves(vec3f(at.x / 3.4, runs / 80., .5), seed + 17u) * seenOf(at, 3.4);
  // Where it is torn it is thin and light, and its rim shines.
  let thins = smoothstep(1.05, .35, whole);
  tone = mix(tone, max(tone, .17 + .7 * tone), thins * .7);
  let rim = lineOf(edge - 1.4, 2.4) * mix(.6, 1., lace);
  tone = mix(tone, .87, rim * .9);
  // Every stroke comes out of the dark of the sea. What falls back into that foams, and what goes gets blue.
  let rises = v / max(sheets[own].foot, 1e-3) * 1.35 - strokes * 1.1 - .08;
  tone = mix(tone, .10 + .32 * tone, (1. - smoothstep(-.15, .95, rises)) * .9 * (1. - spent));
  tone = mix(tone, max(tone, .66), smoothstep(34., 8., above) * step(.02, sheets[own].going) * .7);
  tone -= .5 * sheets[own].going * max(0., tone - .30);

  let cover = there * .97 * mix(1., .84, thins * (1. - rim));
  return Painted(
    vec4f(colourOf(tone, brushed.hue * (1. - .6 * white)), 1.) * cover, vec4f(in.moves, in.near / 1000., 1.) * cover,
  );
}
