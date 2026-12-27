// The foam: claws that reach out of a crest, the round heads on it, and drops. All of them consist of beads, which melt
// into one form.

struct Bead {
  /** The pixel it lies on, how wide it is in pixels, and how near it is to the viewer. */
  place: vec2f,
  radius: f32,
  near: f32,
  /** How many pixels it goes in the time of a picture, how light it is, and to which claw, head or drop it belongs. */
  goes: vec2f,
  light: f32,
  whose: f32,
  /** Which way the brush went there, how far along the claw it is, and how much of a shaded side it has. */
  way: vec2f,
  along: f32,
  shaded: f32,
}
/** GRAINS for every wave: first the beads of its claws, one claw after the other, and then its heads. After MOST_WAVES
 * waves come the drops behind the Kun and those before it, each as if they were one wave more. */
@group(0) @binding(8) var<storage, read_write> outBeads: array<Bead>;
@group(0) @binding(9) var<storage, read> beads: array<Bead>;

fn turned(v: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
}
/** The way between two pixels, or another one where they are the same. */
fn wayOf(v: vec2f, otherwise: vec2f) -> vec2f { return select(otherwise, normalize(v), length(v) > 1e-3); }

/** A claw: where each of its beads lies, how wide and how near it is, which way the brush went there, and on which side
 * it is hollow. */
struct Claw { beads: array<vec4f, BEADS>, ways: array<vec2f, BEADS>, side: f32 }
/** One claw at a moment, in pixels. The first ones hang on the front edge of the crest, the others on its back. `flow`
 * is how far the water has run at the moment that is drawn, which tells how often a claw has wandered over the crest
 * and begun anew. */
fn clawOf(own: u32, which: u32, time: f32, flow: f32) -> Claw {
  let fan = fans[own];
  let isWall = fan.stands > 1.5;
  let seed = u32(fan.seed) * 61u + 5u;
  let number = f32(which);
  let many = i32(fan.claws);
  let front = select((many * 11 + 19) / 20, many, isWall);
  let hangs = i32(which) < front;
  let c1 = chance(which, seed, 1u);
  let c2 = chance(which, seed, 2u);
  let c3 = chance(which, seed, 3u);
  let c4 = chance(which, seed, 4u);
  var a = .012;
  var v = .992;
  var grown: f32;
  var lean: f32;
  var reaches = 1.;
  if (hangs) {
    // They stand closest where the crest runs out in its beak, and there they are largest.
    a = clamp(pow((number + .35 + .5 * (c1 - .5)) / f32(front), 1.45), .015, .97);
    grown = mix(1.25, .52, sqrt(a)) * select(1., .72, which % 2u == 1u);
    lean = .55 * (c2 - .4);
    // The first ones reach far out, like tendrils.
    reaches = 1. + .55 * (1. - smoothstep(.02, .22, a)) * (.4 + .6 * c3);
    if (isWall) {
      // Along a wall they stand in uneven groups, and few of them are large.
      let stray = .055 * noise(vec2f(number * .9, 1.5), seed) + .6 * (c1 - .5) / f32(front);
      a = clamp((number + .5) / f32(front) + stray, .01, .99);
      let group = .5 + .5 * noise(vec2f(a * 6.5, 4.5), seed + 1u);
      grown = mix(.30, 1.45, group * group) * mix(.75, 1.2, c4);
      lean = 1.1 * (c2 - .5);
    } else {
      // While a wave is small only its beak has claws. The others come as it grows.
      grown *= smoothstep(a - .12, a + .08, fan.heads / .6 * 1.1);
    }
  } else {
    // Those on the back wander with the foam to the front and grow on the way.
    let begun = (number - f32(front) + .6 * c1) / f32(many - front);
    let way = clamp(begun + fan.flow * .00042 - floor(begun + flow * .00042), 0., 1.);
    v = mix(fan.foam - .34, .97, way);
    grown = mix(.42, .72, c4) * smoothstep(0., .35, way) * (1. - .55 * smoothstep(.8, 1., way)) *
        smoothstep(1., .97, way);
    lean = mix(.80, .35, way);
  }

  let root = pointAt(own, a, v).xyz;
  let early = pixelOf(pointAt(own, a, v - .05).xyz);
  var at = pixelOf(root);
  let along = at - early;
  var way = wayOf(along, vec2f(0., 1.));
  // The way in which the crest rolls is that in which its claws bend.
  let before = early - pixelOf(pointAt(own, a, v - .12).xyz);
  let bend = before.x * along.y - before.y * along.x;
  var side = select(1., sign(bend), abs(bend) > 1e-3);
  if (hangs) {
    way = turned(way, -side * lean);
  } else {
    var outwards = at - pixelOf(pointAt(own, min(a + .12, 1.), v).xyz);
    outwards -= way * dot(outwards, way);
    if (length(outwards) > 1e-3) {
      way = normalize(way * cos(lean) + normalize(outwards) * sin(lean));
      side = select(-1., 1., way.x * along.y - way.y * along.x > 0.);
    }
  }
  let size = fan.claw * scene.scale * (.70 + .62 * c3 * c3) * grown;
  let long = size * reaches * (1. + .07 * sin(time * 2.3 + number * 1.7));
  let thick = size * (.100 + .045 * c4);
  // A claw goes with the strand on which it hangs.
  let isThere = grown > .02 && begins(fan, a, min(v, .93)) >= .5;
  let curls = select(1.9 + .6 * c2, (1.45 + c4) / sqrt(reaches), hangs) + .12 * sin(time * 2.9 + number * 2.1);
  let near = nearness(root) + select(3., 9., hangs);

  var claw: Claw;
  claw.side = side;
  at -= way * thick * 1.4;
  for (var m = 0; m < BEADS; m += 1) {
    let q = f32(m) / (BEADS - 1);
    let radius = thick * mix(1.5, .24, pow(q, .66)) * (1. + .6 * smoothstep(.86, 1., q));
    let goes = turned(way, side * curls * pow(q, 1.35));
    claw.beads[m] = vec4f(at, select(0., max(radius, 0.), isThere), near);
    claw.ways[m] = goes;
    at += goes * long / (BEADS - 1);
  }
  return claw;
}

/** One of the round heads of foam at a moment, which are carried over the crest: its bead, but for how far it goes. */
fn headOf(own: u32, which: u32, flow: f32) -> Bead {
  let fan = fans[own];
  let seed = u32(fan.seed) * 47u + 3u;
  let begun = chance(which, seed, 1u);
  let pace = .00062 + .00025 * chance(which, seed, 2u);
  let times = floor(begun + flow * pace);
  let life = seed + u32(i32(times) + 64) * 389u;
  let way = clamp(begun + fan.flow * pace - times, 0., 1.);
  let r = chance(which, life, 3u);
  let a = chance(which, life, 4u);
  // They ride on the back of the crest and look out from behind it. On a wall they ride along all of its rim.
  let isWall = fan.stands > 1.5;
  let strand = select(.012 * a, a, isWall);
  let v = mix(select(fan.foam - .02, .84, isWall), 1., way);
  let at = pointAt(own, strand, v).xyz;
  let there = step(.5, begins(fan, max(strand, .01), min(v, .93)));
  let radius = there * fan.claw * scene.scale * mix(.07, .25, r * r) * pow(sin(PI * clamp(way, .02, .98)), .6);
  let along = pixelOf(pointAt(own, strand, min(v + .02, 1.)).xyz) - pixelOf(pointAt(own, strand, v - .02).xyz);
  return Bead(
    pixelOf(at), radius, nearness(at) - 6. - 1.2 * radius / scene.scale, vec2f(0.), chance(which, life, 5u),
    f32(which) + 2., wayOf(along, vec2f(1., 0.)), .5, 0.,
  );
}

/** Makes all claws and heads of a wave: one of them for each number across, and one wave below the other. */
@compute @workgroup_size(8) fn makeFoam(@builtin(global_invocation_id) id: vec3u) {
  let which = id.x;
  let own = id.y;
  let before = own + MOST_WAVES;
  let after = before + MOST_WAVES;
  let fan = fans[own];
  if (which < CLAWS) {
    let first = own * GRAINS + which * BEADS;
    if (which >= u32(fan.claws)) {
      for (var m = 0u; m < BEADS; m += 1u) { outBeads[first + m].radius = 0.; }
      return;
    }
    let half = .5 / scene.pace;
    let was = clawOf(before, which, scene.time - half, fan.flow).beads;
    let soon = clawOf(after, which, scene.time + half, fan.flow).beads;
    let now = clawOf(own, which, scene.time, fan.flow);
    for (var m = 0u; m < BEADS; m += 1u) {
      let bead = now.beads[m];
      outBeads[first + m] = Bead(
        bead.xy, bead.z, bead.w, soon[m].xy - was[m].xy, .5, f32(which) + 2., now.ways[m], f32(m) / (BEADS - 1),
        now.side,
      );
    }
  } else if (which < CLAWS + HEADS) {
    var head = headOf(own, which, fan.flow);
    head.goes = headOf(after, which, fan.flow).place - headOf(before, which, fan.flow).place;
    if (f32(which - CLAWS) >= fan.heads * HEADS) { head.radius = 0.; }
    outBeads[own * GRAINS + CLAWS * BEADS + which - CLAWS] = head;
  }
}

/** A drop on its way. */
struct Drop {
  /** Where it is, east, north and up, and its radius. */
  at: vec3f,
  size: f32,
  /** How far it flies in a second, and how far round its tail is bent. */
  way: vec3f,
  bent: f32,
  /** A number that no other drop has just then. */
  whose: f32,
}
/** MOST_DROPS behind the Kun and as many before it. Where there is none its radius is 0. */
@group(0) @binding(10) var<storage, read> drops: array<Drop>;

/** A drop is drawn out along its way: a round head and a tail that thins, PEARLS beads in all. */
@compute @workgroup_size(PEARLS) fn drawOutDrops(@builtin(global_invocation_id) id: vec3u) {
  let drop = drops[id.y * MOST_DROPS + id.x / PEARLS];
  let q = f32(id.x % PEARLS) / (PEARLS - 1);
  let at = pixelOf(drop.at);
  let goes = pixelOf(drop.at + drop.way) - at;
  let fast = length(goes) / scene.scale;
  let way = select(vec2f(0., 1.), normalize(goes), fast > 1.);
  let radius = drop.size * scene.scale;
  let long = radius * (1.2 + min(fast / 130., 3.4));
  outBeads[(MOST_WAVES + id.y) * GRAINS + id.x] = Bead(
    at + turned(-way, drop.bent * q) * long * q, radius * mix(1., .16, pow(q, .7)), nearness(drop.at),
    goes / scene.pace, .6, drop.whose, way, 1. - q, 1.,
  );
}

// ---- How they are drawn

struct Grain {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) number: u32,
}
@vertex fn beadCorner(@builtin(vertex_index) id: u32, @builtin(instance_index) number: u32) -> Grain {
  let bead = beads[number];
  let corner = vec2f(vec2u(id & 1u, id >> 1u)) * 2. - 1.;
  return Grain(clipOf(bead.place + corner * bead.radius, bead.near), corner, number);
}

struct Foam {
  /** Whether it is there, and to what it belongs: 1 is a sheet, and all others are above that. */
  @location(0) form: vec2f,
  /** How many pixels it goes in the time of a picture, how light it is, and how near. */
  @location(1) facts: vec4f,
  @builtin(frag_depth) depth: f32,
}
@fragment fn paintBead(in: Grain) -> Foam {
  let bead = beads[in.number];
  let off = dot(in.at, in.at);
  if (off > 1.) { discard; }
  let near = bead.near + sqrt(1. - off) * bead.radius / scene.scale;
  // The hairs of the brush run along the claw. Within its bend it lies in the shade.
  let across = in.at.y * bead.way.x - in.at.x * bead.way.y;
  let q = bead.along * 60. + dot(in.at * bead.radius, bead.way) / scene.scale;
  let seed = u32(bead.whose) * 13u;
  let hairs = noise(vec2f(across * 2.3 + f32(seed) * .7, q / 34.), seed) * .6 +
      noise(vec2f(across * 5.5, q / 22.), seed + 1u) * .4;
  let shade = select(smoothstep(-.1, .95, across * bead.shaded), smoothstep(-.2, .9, in.at.y), bead.shaded == 0.);
  let tone = .93 + .07 * bead.light - .17 * shade - .13 * smoothstep(.05, .55, hairs);
  return Foam(vec2f(1., bead.whose), vec4f(bead.goes, tone, near), depthOf(near));
}
/** A sheet is foam in the cap of its crest. Where it is none it hides what is behind it all the same. */
@fragment fn paintCap(in: Sheet) -> Foam {
  let fan = fans[in.own];
  let there = capOf(fan, in.at.x, in.at.y, in.runs) > 0. && fan.heads > 0. && fan.body > .1 &&
      begins(fan, in.at.x, in.at.y) > .5;
  return Foam(vec2f(select(0., 1., there), 1.), vec4f(in.moves, .5, in.near), in.position.z);
}
