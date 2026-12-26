// Spray: what is too fine for the grid. Lone particles and torn rims shed it. It flies, the more held back by the air
// the finer it is, and is gone when it meets the water.

struct Spray {
  packed_float3 at;
  /** From 0, a heavy drop, to 1, mist. */
  float fine;
  packed_float3 velocity;
  /** Seconds left. There is none where nothing is left. */
  float life;
};

kernel void noSpray(device Spray* spray, uint i [[thread_position_in_grid]]) {
  spray[i] = {GONE, 0., float3(0.), 0.};
}

kernel void shed(
    device const packed_float3* position, device const packed_float3* velocity, device const uint* count,
    device const half* air, device const uchar* deep, device Spray* spray, device atomic_uint& shedSoFar,
    constant Tank& tank, constant Air& airs, uint i [[thread_position_in_grid]]) {
  float3 p = position[i], v = velocity[i];
  if (gone(p)) return;
  int3 c = cellOf(p, tank);
  if (deep[indexOf(c, tank)]) return;
  float crowd = float(crowdAt(c, count, tank));
  float speed = length(v) * airs.cell, high = (p.y - tank.rest) * airs.cell;
  float torn = (1. - smoothstep(6., 26., crowd)) * smoothstep(12., 48., high) * smoothstep(50., 360., speed);
  float rim = smoothstep(.25, 1., float(air[i])) * smoothstep(150., 700., speed) * (1. - smoothstep(26., 48., crowd));
  float wanted = airs.sheds * (torn + airs.rimSheds * rim) * tank.step;
  uint seed = hash(i * 31 + uint(tank.time * 4801.));
  int drops = min(int(wanted) + (random(seed) < fract(wanted) ? 1 : 0), 12);
  for (int k = 0; k < drops; k++) {
    float round = 6.2832 * random(seed), up = 2. * random(seed) - 1.;
    float far = random(seed), fine = pow(random(seed), 1.6);
    float3 way = float3(sqrt(1. - up * up) * float2(cos(round), sin(round)), up);
    Spray drop;
    drop.at = p + way * (.25 + .65 * far) - v * tank.step * random(seed);
    drop.fine = fine;
    drop.velocity =
        v * (1. + .16 * (random(seed) - .5)) + way * speed / airs.cell * (.05 + .11 * fine) + way * 18. / airs.cell;
    drop.life = mix(2.6, 4.2, random(seed)) * mix(1., 1.35, fine);
    // The oldest make room.
    uint slot = atomic_fetch_add_explicit(&shedSoFar, 1, memory_order_relaxed) % uint(tank.sprays);
    spray[slot] = drop;
  }
}

inline float3 gustAt(float3 p, float t) {
  float3 q = p * .043 + float3(0., -t * .12, t * .07);
  return float3(
      sin(q.y * 2.3 + 1.7 * sin(q.z * 1.9 + t * .5)) + .5 * sin(q.z * 5.1 + q.x * 2.),
      .6 * sin(q.z * 2.1 + 1.3 * sin(q.x * 2.2 - t * .4)) + .3 * sin(q.x * 4.7 - q.y * 3.),
      sin(q.x * 2.4 + 1.9 * sin(q.y * 1.7 + t * .3)) + .5 * sin(q.y * 4.9 + q.z * 2.3));
}

/** `wind`: its velocity in cells a second, and how strong its gusts are. */
kernel void fly(
    device Spray* spray, device const uint* surface, constant Tank& tank, constant float4& wind, texture3d<float> U,
    texture3d<float> V, texture3d<float> W, texture3d<float> solid, uint i [[thread_position_in_grid]]) {
  Spray drop = spray[i];
  if (drop.life <= 0.) return;
  float3 p = drop.at, v = drop.velocity, size = float3(tank.cells);
  int3 c = int3(floor(p));
  if (!within(c, tank)) {
    spray[i].life = 0.;
    return;
  }
  // The air goes along with the water beside it, and else as the wind blows.
  float toWater = decoded(surface[indexOf(c, tank)]), high = max(0., p.y - tank.rest);
  float3 airflow = wind.xyz * smoothstep(0., 30., high) + gustAt(p, tank.time) * wind.w;
  airflow = mix(airflow, Flow{U, V, W, size}.at(p), .55 * (1. - smoothstep(.5, 3., toWater)));
  // Mist hangs in the air, a drop falls.
  float held = mix(.25, 7., drop.fine * drop.fine * drop.fine);
  v.y -= tank.gravity * tank.step * mix(1., .16, smoothstep(.45, 1., drop.fine));
  v = airflow + (v - airflow) * exp(-held * tank.step);
  p += v * tank.step;
  drop.life = toWater < -.35 && v.y < 0. ? 0. : drop.life - tank.step;
  float4 wall = solid.sample(smoothly, p / size);
  if (wall.w < .1) v = mix(v, wall.xyz, .5);
  drop.at = p;
  drop.velocity = v;
  spray[i] = drop;
}
