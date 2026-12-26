// What a picture is painted from, each a field in space: the surface, finer than the grid; where the water came from
// and how much air it holds; torn water, mist and light; how fast all of it moves; and noise for what is finer still.

// ---- Noise that repeats, made once

inline float3 randomIn(int3 c, int period, uint kind) {
  c = ((c % period) + period) % period;
  uint seed = hash(uint(c.x) * 73856093U ^ uint(c.y) * 19349663U ^ uint(c.z) * 83492791U ^ kind * 2654435761U);
  float x = random(seed), y = random(seed), z = random(seed);
  return float3(x, y, z);
}
/** Cells like those of a sponge: how far the nearest middle of one is, and how near the wall to the next. */
kernel void makeCells(texture3d<float, access::write> out, constant int& period, uint3 g [[thread_position_in_grid]]) {
  float3 p = (float3(g) + .5) / float(out.get_width()) * period;
  int3 own = int3(floor(p));
  float nearest = 9., second = 9.;
  for (int k = 0; k < 27; k++) {
    int3 c = own + neighbourOf(k);
    float distance = length(float3(c) + randomIn(c, period, 7) - p);
    second = min(second, max(nearest, distance));
    nearest = min(nearest, distance);
  }
  out.write(float4(nearest, second - nearest, 0., 0.), g);
}
inline float gradientNoise(float3 p, int period, uint kind) {
  int3 low = int3(floor(p));
  float3 part = p - float3(low), eased = part * part * part * (part * (part * 6. - 15.) + 10.);
  float sum = 0.;
  for (int k = 0; k < 8; k++) {
    int3 corner = cornerOf(k);
    float3 slope = normalize(randomIn(low + corner, period, kind) - .5 + 1e-4);
    float3 share = select(1. - eased, eased, corner == 1);
    sum += share.x * share.y * share.z * dot(slope, part - float3(corner));
  }
  return sum;
}
/** Four clouds, one in each channel. */
kernel void makeClouds(texture3d<float, access::write> out, constant int& period, uint3 g [[thread_position_in_grid]]) {
  float3 p = (float3(g) + .5) / float(out.get_width()) * period;
  float4 clouds;
  for (int a = 0; a < 4; a++) {
    float sum = 0.;
    for (int octave = 0; octave < 3; octave++) {
      int finer = 1 << octave;
      sum += gradientNoise(p * finer, period * finer, 20 + a * 5 + octave) / finer;
    }
    clouds[a] = .5 + sum * .82;
  }
  out.write(clouds, g);
}

// ---- The surface: the mean of the particles near a spot and not each of them, or it would look like gravel

/** `Surface` in Layout.swift has the same fields in the same order. */
struct Surface {
  int3 cells;
  /** How many times finer than the tank it is. */
  int finer;
  /** How far a particle reaches, and the size of its ball, in cells of the tank. */
  float reach;
  float ball;
  /** How full the cells around water have to be, or it is torn and has no surface. */
  float whole;
  /** It is worked out in slices: the first layer of this one and how many it has. */
  int firstLayer;
  int layers;
};

/** How full the cells around a spot are, five each way, from 0 to 1. The calm sea has about half at its surface, a
 * sheet of water two fifths and a heap of scraps a quarter. */
kernel void fillFullness(
    device const uint* count, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  out.write(float4(min(1., float(count[indexOf(int3(g), tank)]) / 6.)), g);
}
kernel void blurFullness(
    texture3d<float, access::read> in, texture3d<float, access::write> out, constant int3& axis,
    uint3 g [[thread_position_in_grid]]) {
  int3 last = int3(in.get_width(), in.get_height(), in.get_depth()) - 1;
  float sum = 0.;
  for (int k = -2; k <= 2; k++) sum += in.read(uint3(clamp(int3(g) + k * axis, int3(0), last))).x;
  out.write(float4(sum / 5.), g);
}
/** Whether water hangs together, from 0 to 1. Clear water does so sooner than water full of air. */
inline float wholenessAt(float3 p, float air, float from, float to, texture3d<float> fullness, constant Tank& tank) {
  float full = fullness.sample(smoothly, p / float3(tank.cells)).x;
  return smoothstep(from, to, full + mix(.17, 0., smoothstep(.10, .48, air)));
}

/** For each spot of the finer grid how many particles are near, and where their middle lies. */
kernel void sumSurface(
    device const packed_float3* position, device const uchar* deep, device const half* air, device atomic_float* sum,
    constant Tank& tank, constant Surface& surface, texture3d<float> fullness, uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (gone(p) || deep[indexOf(cellOf(p, tank), tank)]) return;
  if (wholenessAt(p, air[i], surface.whole, surface.whole + .10, fullness, tank) < .5) return;
  float finer = float(surface.finer), reach = surface.reach * finer;
  float3 q = p * finer - .5;
  int3 low = max(int3(ceil(q - reach)), int3(0)), high = min(int3(floor(q + reach)), surface.cells - 1);
  low.z = max(low.z, surface.firstLayer);
  high.z = min(high.z, surface.firstLayer + surface.layers - 1);
  for (int z = low.z; z <= high.z; z++)
    for (int y = low.y; y <= high.y; y++)
      for (int x = low.x; x <= high.x; x++) {
        float3 toward = (q - float3(x, y, z)) / reach;
        float weight = 1. - dot(toward, toward);
        if (weight <= 0.) continue;
        weight = weight * weight * weight;
        int j = 4 * indexIn(int3(x, y, z - surface.firstLayer), surface.cells);
        add(sum[j], weight);
        for (int a = 0; a < 3; a++) add(sum[j + 1 + a], weight * toward[a] * surface.reach);
      }
}
/** How far the surface is, below 0 in the water: from the ball around that middle. */
kernel void findLevel(
    device const float* sum, device const uchar* deep, constant Tank& tank, constant Surface& surface,
    texture3d<float, access::write> out, uint3 g [[thread_position_in_grid]]) {
  int j = 4 * indexIn(int3(g), surface.cells);
  int3 spot = int3(g) + int3(0, 0, surface.firstLayer);
  bool below = deep[indexOf(spot / surface.finer, tank)];
  float distance = below ? -1. : 2.;
  if (sum[j] > 1e-3) {
    distance = length(float3(sum[j + 1], sum[j + 2], sum[j + 3]) / sum[j]) - surface.ball;
    if (below) distance = min(-.6, distance);
  }
  out.write(float4(distance), uint3(spot));
}
kernel void softenLevel(
    texture3d<float, access::read> in, texture3d<float, access::write> out, uint3 g [[thread_position_in_grid]]) {
  int3 last = int3(in.get_width(), in.get_height(), in.get_depth()) - 1;
  float sum = 0.;
  for (int k = 0; k < 27; k++) {
    int3 beside = neighbourOf(k);
    int steps = abs(beside.x) + abs(beside.y) + abs(beside.z);
    sum += in.read(uint3(clamp(int3(g) + beside, int3(0), last))).x * float(8 >> steps);
  }
  out.write(float4(sum / 64.), g);
}

// ---- What the water carries

/** Where it came from, by both anchors, and how much air is in it. */
kernel void sumMatter(
    device const packed_float3* position, device const uchar* deep, device const half* air,
    device const packed_ushort3* originA, device const packed_ushort3* originB, device atomic_float* sum,
    constant Tank& tank, uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (gone(p) || deep[indexOf(cellOf(p, tank), tank)]) return;
  float3 a = float3(ushort3(originA[i])) / 100., b = float3(ushort3(originB[i])) / 100.;
  float carried[8] = {a.x, a.y, a.z, float(air[i]), b.x, b.y, b.z, 1.};
  shareOut(p - .5, tank.cells, [&](int cell, float share) {
    for (int k = 0; k < 8; k++) add(sum[8 * cell + k], share * carried[k]);
  });
}
kernel void matterTexture(
    device const float* sum, constant Tank& tank, texture3d<float, access::write> outA,
    texture3d<float, access::write> outB, uint3 g [[thread_position_in_grid]]) {
  int j = 8 * indexOf(int3(g), tank);
  outA.write(float4(sum[j], sum[j + 1], sum[j + 2], sum[j + 3]), g);
  outB.write(float4(sum[j + 4], sum[j + 5], sum[j + 6], sum[j + 7]), g);
}

/** How fast it goes, so that the map can work out what is between two pictures. */
kernel void sumMotion(
    device const packed_float3* position, device const packed_float3* velocity, device const uchar* deep,
    device atomic_float* sum, constant Tank& tank, uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (gone(p) || deep[indexOf(cellOf(p, tank), tank)]) return;
  float4 carried = float4(float3(velocity[i]), 1.);
  shareOut(p - .5, tank.cells, [&](int cell, float share) {
    for (int k = 0; k < 4; k++) add(sum[4 * cell + k], share * carried[k]);
  });
}
kernel void motionTexture(
    device const float* sum, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  int j = 4 * indexOf(int3(g), tank);
  out.write(float4(sum[j], sum[j + 1], sum[j + 2], sum[j + 3]), g);
}

/** Torn water, which is painted as a veil of threads. A lump by itself is none: it is painted as a swarm of drops. */
kernel void sumVeil(
    device const packed_float3* position, device const uchar* deep, device const half* air, device atomic_float* sum,
    constant Tank& tank, constant Surface& surface, texture3d<float> fullness, uint i [[thread_position_in_grid]]) {
  float3 p = position[i];
  if (gone(p) || deep[indexOf(cellOf(p, tank), tank)]) return;
  float torn = 1. - wholenessAt(p, air[i], surface.whole - .02, surface.whole + .16, fullness, tank);
  torn *= smoothstep(.035, .13, fullness.sample(smoothly, p / float3(tank.cells)).x);
  if (torn <= .01) return;
  shareOut(p - .5, tank.cells, [&](int cell, float share) { add(sum[cell], torn * share / 8.); });
}
kernel void veilTexture(
    device const float* sum, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  out.write(float4(sum[indexOf(int3(g), tank)]), g);
}

/** The finest spray as a cloud, on a grid of half as many cells. */
kernel void sumMist(
    device const Spray* spray, device atomic_float* sum, constant Tank& tank, uint i [[thread_position_in_grid]]) {
  Spray drop = spray[i];
  if (drop.life <= 0.) return;
  float much = mix(.35, 1., smoothstep(.3, .9, drop.fine)) * smoothstep(0., .9, drop.life);
  shareOut(float3(drop.at) * .5 - .5, tank.cells / 2, [&](int cell, float share) { add(sum[cell], much * share); });
}
kernel void mistTexture(
    device const float* sum, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  out.write(float4(sum[indexIn(int3(g), tank.cells / 2)]), g);
}

kernel void groundTexture(
    device const float* land, constant Tank& tank, texture3d<float, access::write> out,
    uint3 g [[thread_position_in_grid]]) {
  out.write(float4(clamp(land[indexOf(int3(g), tank)], -4., 4.)), g);
}

// ---- Where the sea is lively, seen from above. The calm sea is no picture at all, for the map has its own.

kernel void findHeights(
    device const uint* count, device float* heights, constant Tank& tank, uint2 g [[thread_position_in_grid]]) {
  float height = NOTHING;
  for (int y = min(tank.rows, tank.cells.y - 1); y > 0; y--) {
    uint particles = count[indexOf(int3(g.x, y, g.y), tank)];
    if (particles == 0) continue;
    height = float(y) + min(1., float(particles) / 8.) - tank.rest;
    break;
  }
  heights[g.x + tank.cells.x * g.y] = height;
}
/** By how far the water stands off its rest and how steep it is. A hole down to the ground is as lively as can be. */
kernel void findLiveliness(
    device const float* heights, device const float* land, constant Tank& tank, constant float& cell,
    texture2d<float, access::write> out, uint2 g [[thread_position_in_grid]]) {
  int2 last = tank.cells.xz - 1;
  auto heightAt = [&](int2 c) {
    c = clamp(c, int2(0), last);
    return heights[c.x + tank.cells.x * c.y];
  };
  float coast = land[indexOf(int3(g.x, int(tank.rest) - 1, g.y), tank)], height = heightAt(int2(g)), lively;
  if (isNothing(height)) {
    lively = coast > 0. ? 1.6 : 0.;
  } else {
    float steep = 0.;
    for (int k = 0; k < 4; k++) {
      const int2 beside[4] = {int2(3, 0), int2(-3, 0), int2(0, 3), int2(0, -3)};
      float there = heightAt(int2(g) + beside[k]);
      if (!isNothing(there)) steep = max(steep, abs(there - height) / 3.);
    }
    // Close to the coast the grid is never quite calm.
    float off = smoothstep(2.5, 7., coast);
    lively = max(0., abs(height) * cell - mix(26., 7., off)) / 60. + max(0., steep - .13) * 1.7 * off;
  }
  out.write(float4(min(lively, 1.6)), g);
}
/** Widely, so that a swell fades into the calm sea around it. */
kernel void blurLiveliness(
    texture2d<float, access::read> in, texture2d<float, access::write> out, constant int2& axis, constant int& reach,
    uint2 g [[thread_position_in_grid]]) {
  int2 last = int2(in.get_width(), in.get_height()) - 1;
  float sum = 0., weights = 0.;
  for (int k = -reach; k <= reach; k++) {
    float weight = 1. - abs(float(k)) / float(reach + 1);
    sum += weight * in.read(uint2(clamp(int2(g) + k * axis, int2(0), last))).x;
    weights += weight;
  }
  out.write(float4(sum / weights), g);
}
