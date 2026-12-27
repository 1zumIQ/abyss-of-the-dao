// What lies flat on the sea or hangs in the air: rings that run outwards, the lace of old foam, and mist.

struct Ring {
  float2 middle;  // where it began, east and north on the sea
  float age;      // seconds
  float strong;
  float fast;  // map units in the first second
  float seed;
};

/// Dark, restless water that lies under all the rest, whatever mist the map may show there.
struct Dark {
  float2 middle;
  float reach;  // how far from there it lies, in map units
  float strong;
  float deep;  // whether it is a pit: all but black, and with a clean edge, for that lies behind a wall
  float seed;
};

static float4 over(float4 under, float3 colour, float cover) {
  return float4(colour * cover, cover) + under * (1 - cover);
}

kernel void surface(
    texture2d<float, access::read_write> picture [[texture(0)]],
    texture2d<float, access::read_write> facts [[texture(1)]], texture2d<float, access::read> coast [[texture(2)]],
    constant Scene& scene [[buffer(0)]], constant Ring* rings [[buffer(1)]], constant int& many [[buffer(2)]],
    constant Dark* darks [[buffer(3)]], constant int& pieces [[buffer(4)]], uint2 id [[thread_position_in_grid]]) {
  float2 seen_ = (float2(id) + 0.5 - scene.size / 2) / scene.scale * float2(1, -1) + scene.middle;
  float2 ground = float2(seen_.x, seen_.y / TILT);
  float pixel = 1 / scene.scale;
  float4 out = 0;
  float2 moves = 0;

  for (int k = 0; k < pieces; k++) {
    constant Dark& dark = darks[k];
    uint own = uint(dark.seed);
    float2 from = ground - dark.middle;
    float far = length(from), strays = 1 - 0.85 * dark.deep;
    // Round a circle, or one would see where its bearings begin anew.
    float2 way = from / max(far, 1.0);
    float edge = far + strays * (90 * noise(float3(way * 2.2, scene.time * 0.15), own) +
                                 40 * noise(float3(way * 7, scene.time * 0.2), own + 1));
    float there = 1 - smoothstep(dark.reach - 200 * strays, dark.reach, edge);
    if (there <= 0) {
      continue;
    }
    // Its strokes run round.
    float field = far / 74 + 1.3 * noise(float3(way * 3.1 + far / 210, 0.15 * scene.time), own + 2) - scene.time * 0.35;
    float stroke = exp(-2.6 * fract(field)) * (0.4 + 0.6 * chance(uint(int(floor(field)) + 64), own));
    stroke *= smoothstep(-0.25, 0.45, noise(float3(way * 5.5 + floor(field) * 3.7, scene.time * 0.25), own + 3));
    float pit = 0.062 + 0.105 * stroke + 0.03 * noise(from / 160, own + 12);
    out = over(
        out, colourOf(mix(0.100 + 0.16 * stroke, pit, dark.deep), 0.4),
        there * dark.strong * mix(0.70 + 0.30 * stroke, 1.0, dark.deep));
  }

  for (int k = 0; k < many; k++) {
    constant Ring& ring = rings[k];
    if (ring.age <= 0) {
      continue;
    }
    uint own = uint(ring.seed);
    float2 from = ground - ring.middle;
    float far = length(from);
    float2 way = from / max(far, 1.0);
    float front = 40 + ring.fast * pow(ring.age, 0.72);
    for (int j = 0; j < 5; j++) {
      float place = front - (52 + 11 * j) * j * (0.6 + 0.4 * smoothstep(0.0, 1.5, ring.age));
      if (place < 20) {
        continue;
      }
      float wobble = 26 * noise(float3(way * 3.4 + j * 5.1, scene.time * 0.3), own) +
                     9 * noise(float3(way * 11 + j * 3.3, scene.time * 0.5), own + 1);
      float behind = place - far + wobble;
      // Thick and thin like a line of ink, and broken now and then.
      float press = noise(float3(way * 2.6 + j * 9.7, scene.time * 0.22 + j), own + 2) +
                    0.4 * noise(float3(way * 8 + j * 4.4, scene.time * 0.4), own + 3);
      float wide = 26 * smoothstep(-0.35, 0.75, press) * exp(-0.22 * j) * (0.5 + 0.5 * smoothstep(0.0, 0.8, ring.age));
      if (wide < 0.4) {
        continue;
      }
      float crisp = pixel / TILT * 1.2;
      float cover = smoothstep(-crisp, crisp, behind) * exp(-2.4 * max(0.0, behind) / wide);
      float strong = ring.strong * exp(-0.42 * j) * exp(-ring.age * 0.55) * smoothstep(0.0, 0.25, ring.age);
      float tone = 0.34 + 0.42 * exp(-4.5 * max(0.0, behind) / wide);
      out = over(out, colourOf(tone, 0.5), clamp(cover * strong, 0.0, 0.92));
      if (cover * strong > 0.05 && far > 1) {
        float speed = ring.fast * 0.72 * pow(max(ring.age, 0.05), -0.28) / scene.pace;
        moves = from / far * speed * float2(1, -TILT) * scene.scale;
      }
    }
  }
  out *= seenBefore(coast, scene, id, -RISE * ground.y);
  picture.write(out, id);
  facts.write(float4(moves * out.a, 0, out.a), id);
}

struct Puff {
  float2 middle;  // where it is seen, east and up the picture
  float2 wide;    // half its width and height
  float strong;
  float light;
  float age;
  float seed;
};

/// Mist as a wash of thin ink: pale, with a fringe where the water dried.
kernel void mist(
    texture2d<float, access::read_write> picture [[texture(0)]], texture2d<float, access::read> coast [[texture(1)]],
    constant Scene& scene [[buffer(0)]], constant Puff* puffs [[buffer(1)]], constant int& many [[buffer(2)]],
    uint2 id [[thread_position_in_grid]]) {
  float2 at = (float2(id) + 0.5 - scene.size / 2) / scene.scale * float2(1, -1) + scene.middle;
  float4 out = picture.read(id);
  float open = seenBefore(coast, scene, id, -RISE * at.y / TILT);
  for (int k = 0; k < many; k++) {
    constant Puff& puff = puffs[k];
    float2 in = (at - puff.middle) / puff.wide;
    float round = max(0.0, 1 - dot(in, in));
    if (round <= 0 || puff.strong <= 0) {
      continue;
    }
    uint own = uint(puff.seed);
    // It hangs in soft layers that drift past each other, and thins out to nothing.
    float2 bent = at + 70 * float2(
                                noise(float3(at / 260, puff.age * 0.25), own),
                                noise(float3(at / 260 + 7.7, puff.age * 0.25), own + 1));
    float layers = 0.5 + 0.32 * noise(bent / float2(330, 120) + float2(puff.age * 0.16, 0), own + 2) +
                   0.20 * noise(bent / float2(150, 62) - float2(puff.age * 0.22, 0), own + 3) +
                   0.09 * noise(bent / float2(64, 30), own + 4);
    float cover = puff.strong * round * round * smoothstep(0.18, 0.92, layers);
    out = over(out, colourOf(puff.light + 0.10 * (layers - 0.5), 0.2), cover * open);
  }
  picture.write(out, id);
}
