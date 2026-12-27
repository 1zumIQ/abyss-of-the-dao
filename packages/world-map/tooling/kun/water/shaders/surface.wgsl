// What lies flat on the sea or hangs in the air: dark water, rings that run outwards, and mist.

/** Dark, restless water that lies under all the rest, whatever mist the map may show there. */
struct Dark {
  middle: vec2f,
  /** How far from there it lies, in map units. */
  reach: f32,
  strong: f32,
  /** Whether it is a pit: all but black, and with a clean edge, for that lies behind a wall. */
  deep: f32,
  seed: f32,
}
struct Ring {
  /** Where it began, east and north on the sea, and how many seconds ago. */
  middle: vec2f,
  age: f32,
  strong: f32,
  /** Map units in the first second. */
  fast: f32,
  seed: f32,
}
@group(0) @binding(11) var<storage, read> darks: array<Dark>;
@group(0) @binding(12) var<storage, read> rings: array<Ring>;
/** The picture so far: the colour of the water times how much it covers, and that. And how many pixels it goes in the
 * time of a picture, how much of it is before the Kun, and how much of it is there at all, all of it times that. */
@group(0) @binding(14) var picture: texture_storage_2d<rgba16float, read_write>;
@group(0) @binding(15) var facts: texture_storage_2d<rgba16float, read_write>;

fn over(below: vec4f, colour: vec3f, cover: f32) -> vec4f {
  return vec4f(colour * cover, cover) + below * (1. - cover);
}

@compute @workgroup_size(8, 8) fn paintSurface(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(picture))) { return; }
  let place = seenAt(id.xy) / vec2f(1., TILT);
  let time = scene.time;
  var out = vec4f(0.);
  var moves = vec2f(0.);

  for (var k = 0u; k < arrayLength(&darks); k += 1u) {
    let dark = darks[k];
    if (dark.strong <= 0.) { continue; }
    let seed = u32(dark.seed);
    let off = place - dark.middle;
    let far = length(off);
    let strays = 1. - .85 * dark.deep;
    // Round a circle, or one would see where its bearings begin anew.
    let way = off / max(far, 1.);
    let edge = far + strays * (90. * restless(vec3f(way * 2.2, time * .15), seed) +
        40. * restless(vec3f(way * 7., time * .2), seed + 1u));
    let there = 1. - smoothstep(dark.reach - 200. * strays, dark.reach, edge);
    if (there <= 0.) { continue; }
    // Its strokes run round.
    let field = far / 74. + 1.3 * restless(vec3f(way * 3.1 + far / 210., .15 * time), seed + 2u) - time * .35;
    let stroke = exp(-2.6 * fract(field)) * (.4 + .6 * chance(u32(i32(floor(field)) + 64), seed, 0u)) *
        smoothstep(-.25, .45, restless(vec3f(way * 5.5 + floor(field) * 3.7, time * .25), seed + 3u));
    let pit = .062 + .105 * stroke + .03 * noise(off / 160., seed + 12u);
    let cover = there * dark.strong * mix(.70 + .30 * stroke, 1., dark.deep);
    out = over(out, colourOf(mix(.100 + .16 * stroke, pit, dark.deep), .4), cover);
  }

  for (var k = 0u; k < arrayLength(&rings); k += 1u) {
    let ring = rings[k];
    if (ring.age <= 0.) { continue; }
    let seed = u32(ring.seed);
    let off = place - ring.middle;
    let far = length(off);
    let way = off / max(far, 1.);
    let front = 40. + ring.fast * pow(ring.age, .72);
    // Each is followed by four weaker ones.
    for (var j = 0; j < 5; j += 1) {
      let n = f32(j);
      let line = front - (52. + 11. * n) * n * (.6 + .4 * smoothstep(0., 1.5, ring.age));
      if (line < 20.) { continue; }
      let wobble = 26. * restless(vec3f(way * 3.4 + n * 5.1, time * .3), seed) +
          9. * restless(vec3f(way * 11. + n * 3.3, time * .5), seed + 1u);
      let behind = line - far + wobble;
      // Thick and thin like a line of ink, and broken now and then.
      let press = restless(vec3f(way * 2.6 + n * 9.7, time * .22 + n), seed + 2u) +
          .4 * restless(vec3f(way * 8. + n * 4.4, time * .4), seed + 3u);
      let wide = 26. * smoothstep(-.35, .75, press) * exp(-.22 * n) * (.5 + .5 * smoothstep(0., .8, ring.age));
      if (wide < .4) { continue; }
      let crisp = 1.2 / TILT / scene.scale;
      let strong = ring.strong * exp(-.42 * n) * exp(-ring.age * .55) * smoothstep(0., .25, ring.age);
      let cover = smoothstep(-crisp, crisp, behind) * exp(-2.4 * max(0., behind) / wide) * strong;
      out = over(out, colourOf(.34 + .42 * exp(-4.5 * max(0., behind) / wide), .5), clamp(cover, 0., .92));
      if (cover > .05 && far > 1.) {
        let speed = ring.fast * .72 * pow(max(ring.age, .05), -.28) / scene.pace;
        moves = off / far * speed * vec2f(1., -TILT) * scene.scale;
      }
    }
  }
  out *= seenBefore(id.xy, -RISE * place.y);
  textureStore(picture, id.xy, out);
  textureStore(facts, id.xy, vec4f(moves * out.a, 0., out.a));
}

/** A wash of mist. */
struct Puff {
  /** Where it is seen, east and up the picture, and half its width and height. */
  middle: vec2f,
  wide: vec2f,
  strong: f32,
  light: f32,
  age: f32,
  seed: f32,
}
@group(0) @binding(13) var<storage, read> puffs: array<Puff>;

/** Mist is a wash of thin ink: pale, with a fringe where the water dried. */
@compute @workgroup_size(8, 8) fn paintMist(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(picture))) { return; }
  let at = seenAt(id.xy);
  var out = textureLoad(picture, id.xy);
  let open = seenBefore(id.xy, -RISE * at.y / TILT);
  for (var k = 0u; k < arrayLength(&puffs); k += 1u) {
    let puff = puffs[k];
    let within = (at - puff.middle) / puff.wide;
    let round = max(0., 1. - dot(within, within));
    if (round <= 0. || puff.strong <= 0.) { continue; }
    let seed = u32(puff.seed);
    // It hangs in soft layers that drift past each other, and thins out to nothing.
    let bent = at + 70. * vec2f(
      restless(vec3f(at / 260., puff.age * .25), seed), restless(vec3f(at / 260. + 7.7, puff.age * .25), seed + 1u),
    );
    let layers = .5 + .32 * noise(bent / vec2f(330., 120.) + vec2f(puff.age * .16, 0.), seed + 2u) +
        .20 * noise(bent / vec2f(150., 62.) - vec2f(puff.age * .22, 0.), seed + 3u) +
        .09 * noise(bent / vec2f(64., 30.), seed + 4u);
    let cover = puff.strong * round * round * smoothstep(.18, .92, layers);
    out = over(out, colourOf(puff.light + .10 * (layers - .5), .2), cover * open);
  }
  textureStore(picture, id.xy, out);
}
