// The drops that fly off the crests.

/** A drop: a round head with a tail. */
struct Drop {
  /** SPINE knots from the end of its tail to its head: east, north and up, and half as wide as it is there. */
  spine: array<vec4f, SPINE>,
  /** How light it is, and a number of its own. */
  tone: f32,
  seed: f32,
}
/** Those of this moment, and after MOST_DROPS each the same half a picture earlier and half a picture later. */
@group(0) @binding(6) var<storage, read> drops: array<Drop>;

fn spineAt(own: u32, q: f32) -> vec4f {
  let at = clamp(q, 0., 1.) * (SPINE - 1);
  let k = min(i32(at), SPINE - 2);
  return mix(drops[own].spine[k], drops[own].spine[k + 1], at - f32(k));
}

struct Bead {
  @builtin(position) position: vec4f,
  /** From -1 to 1 across it. */
  @location(0) across: f32,
  /** Half as wide as it is there, in map units, and how much weaker it is where it is thinner than a pixel. */
  @location(1) wide: vec2f,
  @location(2) moves: vec2f,
  @location(3) near: f32,
  @location(4) @interpolate(flat) own: u32,
}
@vertex fn dropCorner(@builtin(vertex_index) corner: u32, @builtin(instance_index) own: u32) -> Bead {
  let q = f32(corner / 2u) / BENDS;
  let side = select(-1., 1., (corner & 1u) == 1u);
  let here = spineAt(own, q);
  let goes = pixelOf(spineAt(own, q + .04).xyz) - pixelOf(spineAt(own, q - .04).xyz);
  let along = goes / max(length(goes), 1e-4);
  let half = max(here.w, .62 / scene.scale);
  // A pixel more on both sides, for its soft edge.
  let room = 1. + 1. / (scene.scale * half);
  let near = nearness(here.xyz);
  return Bead(
    clipOf(pixelOf(here.xyz) + vec2f(-along.y, along.x) * side * half * room * scene.scale, near), side * room, vec2f(half, max(here.w, 0.) / half),
    pixelOf(spineAt(own + 2u * MOST_DROPS, q).xyz) - pixelOf(spineAt(own + MOST_DROPS, q).xyz), near, own,
  );
}
/** One sees through it, and its rim shines, on one side more than on the other. The smallest are nothing but light. */
@fragment fn paintDrop(in: Bead) -> Painted {
  let off = (1. - abs(in.across)) * in.wide.x;
  let large = smoothstep(1.2, 5., in.wide.x);
  let side = select(-1., 1., lotsOf(vec4i(i32(drops[in.own].seed), 7, 0, 0)).x > .3);
  let rim = lineOf(off - 1.3, 1.9) * (.72 + .28 * sign(in.across) * side);
  let tone = mix(drops[in.own].tone - .06 * (1. - abs(in.across)), .88, max(rim * large, (1. - large) * .72));
  let cover = smoothstep(-.5, .5, off * scene.scale) * in.wide.y * .95 * mix(1., .82, large * (1. - rim));
  if (cover < .004 || isPainted(in.position)) { discard; }
  return Painted(vec4f(colourOf(tone, .1), 1.) * cover, vec4f(in.moves, in.near / 1000., 1.) * cover);
}
