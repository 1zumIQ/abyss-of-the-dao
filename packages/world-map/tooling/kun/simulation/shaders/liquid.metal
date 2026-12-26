// The water: particles carry it, and a grid keeps it from being squeezed together (FLIP on a staggered grid).

/** A calm sea, eight particles to a cell. Each notes where it is, for the foam. */
kernel void seed(
    device packed_float3* position, device packed_float3* velocity, device half* air, device packed_ushort3* originA,
    device packed_ushort3* originB, device const float* land, constant Tank& tank, uint i [[thread_position_in_grid]]) {
  uint cell = i / 8;
  int3 c = int3(cell % tank.cells.x, 0, 0);
  cell /= tank.cells.x;
  c.z = cell % tank.cells.z;
  c.y = cell / tank.cells.z;
  uint seed = hash(i * 7 + 3);
  float3 p = float3(c) + float3(cornerOf(i % 8)) * .5 + float3(random(seed), random(seed), random(seed)) * .5;
  velocity[i] = float3(0.);
  air[i] = 0.;
  originA[i] = originB[i] = ushort3(p * 100.);
  position[i] = land[indexOf(c, tank)] < 0. ? GONE : p;
}

// ---- The body of the Kun: balls that fill its trunk, and points all over its fins, each with a speed of its own.

struct Ball {
  packed_float3 at;
  float radius;
  packed_float3 velocity;
  /** How fast its radius grows. */
  float swells;
};
/** So many cells around the body know how far it is. */
constant float FELT = 4.;

inline float distanceTo(Ball ball, int3 c) {
  return length(float3(c) + .5 - float3(ball.at)) - ball.radius;
}
/** Two passes: the first finds what is nearest to each cell, the second takes over the speed of just that. */
inline bool isNearest(float distance, uint nearest) {
  return distance < FELT && coded(distance) <= nearest + 2;
}
inline void narrow(device atomic_uint& nearest, float distance) {
  if (distance < FELT) atomic_fetch_min_explicit(&nearest, coded(distance), memory_order_relaxed);
}
/** The cells around a point of a fin, nine each way. */
inline int3 cellBeside(Ball point, uint3 g) {
  return int3(floor(float3(point.at))) - 4 + int3(g.x % 9, g.x / 9, g.y);
}

kernel void ballDistance(
    device atomic_uint* nearest, constant Ball& ball, constant int3& first, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  int3 c = first + int3(g);
  if (within(c, tank)) narrow(nearest[indexOf(c, tank)], distanceTo(ball, c));
}
kernel void ballVelocity(
    device const uint* nearest, device packed_float3* bodyVelocity, constant Ball& ball, constant int3& first,
    constant Tank& tank, uint3 g [[thread_position_in_grid]]) {
  int3 c = first + int3(g);
  if (!within(c, tank) || !isNearest(distanceTo(ball, c), nearest[indexOf(c, tank)])) return;
  float3 outward = normalize(float3(c) + .5 - float3(ball.at) + 1e-4);
  bodyVelocity[indexOf(c, tank)] = float3(ball.velocity) + outward * ball.swells;
}
kernel void pointsDistance(
    device atomic_uint* nearest, device const Ball* points, constant Tank& tank, uint3 g [[thread_position_in_grid]]) {
  Ball point = points[g.z];
  int3 c = cellBeside(point, g);
  if (within(c, tank)) narrow(nearest[indexOf(c, tank)], distanceTo(point, c));
}
kernel void pointsVelocity(
    device const uint* nearest, device packed_float3* bodyVelocity, device const Ball* points, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  Ball point = points[g.z];
  int3 c = cellBeside(point, g);
  if (!within(c, tank) || !isNearest(distanceTo(point, c), nearest[indexOf(c, tank)])) return;
  bodyVelocity[indexOf(c, tank)] = point.velocity;
}
/** How far each cell is from the body or the coast, whichever is nearer. The coast stands still. */
kernel void solidDistance(
    device const uint* nearest, device const float* land, device float* solid, device packed_float3* bodyVelocity,
    constant Tank& tank, uint3 g [[thread_position_in_grid]]) {
  int i = indexOf(int3(g), tank);
  float distance = nearest[i] == UINT_MAX ? 8. : decoded(nearest[i]);
  if (land[i] < distance) {
    distance = land[i];
    bodyVelocity[i] = float3(0.);
  }
  solid[i] = distance;
}

// ---- From the particles to the grid

kernel void toGrid(
    device const packed_float3* position, device const packed_float3* velocity, device atomic_float* U,
    device atomic_float* V, device atomic_float* W, device atomic_float* weightU, device atomic_float* weightV,
    device atomic_float* weightW, device atomic_uint* count, constant Tank& tank, uint i [[thread_position_in_grid]]) {
  float3 p = position[i], v = velocity[i];
  if (gone(p)) return;
  auto lay = [&](device atomic_float* sum, device atomic_float* weight, float3 spot, float speed) {
    shareOut(spot, tank.cells, [&](int cell, float share) {
      add(sum[cell], share * speed);
      add(weight[cell], share);
    });
  };
  lay(U, weightU, p - float3(0., .5, .5), v.x);
  lay(V, weightV, p - float3(.5, 0., .5), v.y);
  lay(W, weightW, p - float3(.5, .5, 0.), v.z);
  int3 c = int3(p);
  if (within(c, tank)) atomic_fetch_add_explicit(&count[indexOf(c, tank)], 1, memory_order_relaxed);
}
kernel void average(
    device float* flow, device const float* weight, device uchar* known, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  int i = indexOf(int3(g), tank);
  known[i] = weight[i] > 1e-4;
  flow[i] = known[i] ? flow[i] / weight[i] : 0.;
}

/** The size of the ball for which a particle stands. */
constant float PARTICLE = .62;
/** Cells with water all around are deep: there nothing has to be measured. */
kernel void findDeep(
    device const uint* count, device uint* surface, device uchar* deep, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  bool full = true;
  for (int k = 0; k < 27 && full; k++) {
    int3 c = int3(g) + neighbourOf(k);
    full = within(c, tank) ? count[indexOf(c, tank)] > 0 : c.y < tank.cells.y;
  }
  int i = indexOf(int3(g), tank);
  deep[i] = full;
  surface[i] = coded(full ? -1.2 : 3.);
}
/** How far the surface is, below 0 inside: measured to the ball of the nearest particle. */
kernel void findSurface(
    device const packed_float3* position, device atomic_uint* surface, device const uchar* deep, constant Tank& tank,
    uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (gone(p)) return;
  int3 own = int3(p);
  if (!within(own, tank) || deep[indexOf(own, tank)]) return;
  for (int k = 0; k < 27; k++) {
    int3 c = own + neighbourOf(k);
    if (!within(c, tank)) continue;
    uint distance = coded(length(float3(c) + .5 - p) - PARTICLE);
    atomic_fetch_min_explicit(&surface[indexOf(c, tank)], distance, memory_order_relaxed);
  }
}

/** Takes the flow a cell farther, to where no water told it. */
kernel void extend(
    device float* flow, device const uchar* known, device uchar* nowKnown, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  int i = indexOf(int3(g), tank);
  nowKnown[i] = known[i];
  if (known[i]) return;
  float sum = 0.;
  int from = 0;
  for (int k = 1; k < 7; k++) {
    int3 c = int3(g) + CROSS[k];
    if (!within(c, tank) || !known[indexOf(c, tank)]) continue;
    sum += flow[indexOf(c, tank)];
    from++;
  }
  nowKnown[i] = from > 0;
  if (from) flow[i] = sum / from;
}

kernel void fall(device float* V, constant Tank& tank, uint3 g [[thread_position_in_grid]]) {
  V[indexOf(int3(g), tank)] -= tank.gravity * tank.step;
}

// ---- From the grid back to the particles

/** A flow and how much it has changed in this step, for the particles to read between the cells. */
kernel void flowTexture(
    device const float* flow, device const float* before, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  int i = indexOf(int3(g), tank);
  out.write(float4(flow[i], flow[i] - before[i], 0., 0.), g);
}
/** How fast the body or the coast moves, and how far it is. */
kernel void solidTexture(
    device const float* solid, device const packed_float3* bodyVelocity, constant Tank& tank,
    texture3d<float, access::write> out, uint3 g [[thread_position_in_grid]]) {
  int i = indexOf(int3(g), tank);
  out.write(float4(float3(bodyVelocity[i]), solid[i]), g);
}

struct Flow {
  texture3d<float> U, V, W;
  float3 size;
  float3 at(float3 p) const {
    return float3(
        U.sample(smoothly, (p + float3(.5, 0., 0.)) / size).x, V.sample(smoothly, (p + float3(0., .5, 0.)) / size).x,
        W.sample(smoothly, (p + float3(0., 0., .5)) / size).x);
  }
  float3 gainAt(float3 p) const {
    return float3(
        U.sample(smoothly, (p + float3(.5, 0., 0.)) / size).y, V.sample(smoothly, (p + float3(0., .5, 0.)) / size).y,
        W.sample(smoothly, (p + float3(0., 0., .5)) / size).y);
  }
  float3 whirlAt(float3 p) const {
    float3 x = at(p + float3(1., 0., 0.)) - at(p - float3(1., 0., 0.));
    float3 y = at(p + float3(0., 1., 0.)) - at(p - float3(0., 1., 0.));
    float3 z = at(p + float3(0., 0., 1.)) - at(p - float3(0., 0., 1.));
    return .5 * float3(y.z - z.y, z.x - x.z, x.y - y.x);
  }
};

/** How water takes up air, which makes it white. `Air` in Layout.swift has the same fields in the same order. */
struct Air {
  /** How fast it does by flying in drops, by whirling, by a blow and along the body. */
  float drops;
  float whirls;
  float blows;
  float body;
  /** How fast it is lost again, a second. */
  float loss;
  /** The whirls at which it begins and at which it is at its most, and the speed of a full blow, in map units a second.
   */
  float whirlFrom;
  float whirlTo;
  float blow;
  /** Seconds after which a particle notes anew where it is. */
  float renewal;
  /** Drops a second that a lone particle sheds, and how many fewer the rim of a wave does. */
  float sheds;
  float rimSheds;
  /** Map units a cell. */
  float cell;
};

/** Fewer particles than this in the cells around, and one flies by itself. */
constant float LONELY = 3.;
/** A particle knows its origin within a hundredth of a cell. */
inline ushort3 originOf(float3 p) {
  return ushort3(clamp(p * 100., 0., 65535.));
}

kernel void advance(
    device packed_float3* position, device packed_float3* velocity, device half* air, device packed_ushort3* originA,
    device packed_ushort3* originB, device const uint* count, device const uchar* deep, constant Tank& tank,
    constant Air& airs, texture3d<float> U, texture3d<float> V, texture3d<float> W, texture3d<float> solid,
    uint i [[thread_position_in_grid]]) {
  float3 p = position[i], v = velocity[i];
  if (gone(p)) return;
  float3 size = float3(tank.cells);
  float step = tank.step;
  int3 c = cellOf(p, tank);
  bool below = deep[indexOf(c, tank)];
  uint crowd = below ? 99 : crowdAt(c, count, tank);
  // Foam is drawn by where the water came from, so it is stretched as the water is. Two such places, taken in turn,
  // hide the moment at which one of them is renewed.
  float turn = tank.time / airs.renewal, before = (tank.time - step) / airs.renewal;
  if (floor(turn) != floor(before)) originA[i] = originOf(p);
  if (floor(turn + .5) != floor(before + .5)) originB[i] = originOf(p);

  Flow flow = {U, V, W, size};
  float3 stream = flow.at(p), kept = v + flow.gainAt(p);
  float alone = 1. - smoothstep(LONELY, LONELY * 3., float(crowd));
  float blow = length(kept - stream);
  v = mix(stream, kept, mix(tank.flip, 1., alone));
  // A lone drop flies by itself, all other water goes with the stream.
  float3 k1 = mix(stream, v, alone);
  float3 k2 = mix(flow.at(p + .5 * step * k1), v, alone);
  float3 k3 = mix(flow.at(p + .75 * step * k2), v, alone);
  float3 q = p + step * (2. * k1 + 3. * k2 + 4. * k3) / 9.;

  float4 wall = solid.sample(smoothly, q / size);
  float touch = 0.;
  if (wall.w < tank.reach && length(wall.xyz) > .5) {
    touch = 1. - smoothstep(.2, tank.reach, wall.w);
    v = mix(v, wall.xyz, 1. - exp(-tank.cling * step * touch));
  }
  if (wall.w < .12) {
    // It has come into something solid: out again the shortest way, and no farther into it.
    float3 out;
    for (int a = 0; a < 3; a++) {
      float3 e = .75 * float3(AXES[a]);
      out[a] = solid.sample(smoothly, (q + e) / size).w - solid.sample(smoothly, (q - e) / size).w;
    }
    float steep = length(out);
    if (steep > 1e-3) {
      out /= steep;
      q += out * min(.12 - wall.w, 2.5);
      float into = dot(v - wall.xyz, out);
      if (into < 0.) v -= out * into;
    }
  }

  if (below) {
    air[i] *= half(exp(-step * airs.loss * 1.8));
  } else {
    float gain = airs.drops * alone + airs.whirls * smoothstep(airs.whirlFrom, airs.whirlTo, length(flow.whirlAt(p))) +
                 airs.blows * smoothstep(.4, 1., blow * airs.cell / airs.blow) +
                 airs.body * touch * smoothstep(60., 360., length(v - wall.xyz) * airs.cell);
    float held = float(air[i]);
    air[i] = half(clamp(held * exp(-step * airs.loss) + gain * step * (1.6 - held), 0., 1.6));
  }

  float2 rim = min(q.xz, size.xz - q.xz);
  float calm = 1. - smoothstep(0., tank.rim, min(rim.x, rim.y));
  v *= exp(-calm * calm * tank.calming * step);
  bool leaves = q.y > size.y - 2. || (q.y > tank.rest + 3. && min(rim.x, rim.y) < 1.5);
  bool cleared = alone > .35 && tank.time < tank.clears && q.y > tank.rest + 6.;
  position[i] = leaves || cleared ? GONE : clamp(q, float3(.02), size - .02);
  velocity[i] = v;
}

kernel void highest(device const packed_float3* position, device atomic_uint* top, uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (!gone(p)) atomic_fetch_max_explicit(top, uint(max(p.y, 0.)), memory_order_relaxed);
}
