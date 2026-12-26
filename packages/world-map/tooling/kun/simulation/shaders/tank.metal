// The sea of a leap in three dimensions, worked out and painted on the graphics card. Lengths are cells of the tank,
// x runs east, y up and z towards the viewer. A face between two cells belongs to the one after it.
#include <metal_stdlib>
using namespace metal;

/** The map is seen from the south and from above: this much of a step towards the viewer goes down the picture, and
 * this much of a step up goes up it. */
constant float TILT = .51;
constant float RISE = .8601744;

/** What every kernel knows about the tank. `Tank` in Layout.swift has the same fields in the same order. */
struct Tank {
  int3 cells;
  /** How many rows of them are in use, from the ground up. */
  int rows;
  /** The most drops of spray that there is room for. */
  int sprays;
  /** Seconds after the press, and of one step. */
  float time;
  float step;
  /** In cells a second squared. */
  float gravity;
  /** How much of its own speed a particle keeps. The rest it takes from the grid. */
  float flip;
  /** The level of the calm sea, and the plane in which the Kun swims. */
  float rest;
  float middle;
  /** How wide the rim is that calms the waves before they come to a wall, and how fast it does. */
  float rim;
  float calming;
  /** How fast the body drags along the water that is nearer to it than `reach`. */
  float cling;
  float reach;
  /** Water that flies by itself is taken away until then. */
  float clears;
};

constant int3 AXES[3] = {int3(1, 0, 0), int3(0, 1, 0), int3(0, 0, 1)};
/** A cell and the six that share a face with it. */
constant int3 CROSS[7] = {int3(0),        int3(1, 0, 0), int3(-1, 0, 0), int3(0, 1, 0),
                          int3(0, -1, 0), int3(0, 0, 1), int3(0, 0, -1)};
/** The eight corners of a cell, or cells of a block. */
inline int3 cornerOf(int k) {
  return int3(k & 1, (k >> 1) & 1, k >> 2);
}
/** A cell and the 26 around it. */
inline int3 neighbourOf(int k) {
  return int3(k % 3, (k / 3) % 3, k / 9) - 1;
}

inline bool within(int3 c, int3 cells) {
  return all(c >= 0) && all(c < cells);
}
inline int indexIn(int3 c, int3 cells) {
  return c.x + cells.x * (c.y + cells.y * c.z);
}
inline bool within(int3 c, constant Tank& tank) {
  return within(c, tank.cells);
}
inline int indexOf(int3 c, constant Tank& tank) {
  return indexIn(c, tank.cells);
}
inline int3 cellOf(float3 p, constant Tank& tank) {
  return clamp(int3(p), int3(0), tank.cells - 1);
}

/** A depth or a height where there is nothing. */
constant float NOTHING = -1e9;
inline bool isNothing(float v) {
  return v < -1e8;
}

/** A particle that has left the tank stays in its list, west of everything. */
constant float3 GONE = float3(-1.);
inline bool gone(float3 p) {
  return p.x < 0.;
}

inline uint hash(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352dU;
  x ^= x >> 15;
  x *= 0x846ca68bU;
  x ^= x >> 16;
  return x;
}
inline float random(thread uint& seed) {
  seed = hash(seed + 0x9e3779b9U);
  return float(seed >> 8) / 16777216.;
}

/** Distances that many threads narrow down at once are kept as whole numbers, which one can take the least of. */
inline uint coded(float distance) {
  return uint(clamp((distance + 64.) * 1048576., 0., 4.29e9));
}
inline float decoded(uint code) {
  return float(code) / 1048576. - 64.;
}

inline void add(device atomic_float& sum, float value) {
  atomic_fetch_add_explicit(&sum, value, memory_order_relaxed);
}
/** Shares something out among the eight cells around a spot, to each the more, the nearer it is: `give(cell, share)`.
 */
template <typename Give>
inline void shareOut(float3 spot, int3 cells, Give give) {
  int3 low = int3(floor(spot));
  float3 part = spot - float3(low);
  for (int k = 0; k < 8; k++) {
    int3 corner = cornerOf(k), c = low + corner;
    if (!within(c, cells)) continue;
    float3 share = select(1. - part, part, corner == 1);
    give(indexIn(c, cells), share.x * share.y * share.z);
  }
}

/** How many particles are in a cell and the six beside it. */
inline uint crowdAt(int3 c, device const uint* count, constant Tank& tank) {
  uint crowd = 0;
  for (int k = 0; k < 7; k++) {
    int3 beside = c + CROSS[k];
    if (within(beside, tank)) crowd += count[indexOf(beside, tank)];
  }
  return crowd;
}

constexpr sampler smoothly(coord::normalized, filter::linear, address::clamp_to_edge);
constexpr sampler tiled(coord::normalized, filter::linear, address::repeat);

kernel void fillFloats(device float* a, constant float& value, uint i [[thread_position_in_grid]]) {
  a[i] = value;
}
kernel void fillWords(device uint* a, constant uint& value, uint i [[thread_position_in_grid]]) {
  a[i] = value;
}
kernel void copyFloats(device const float* a, device float* b, uint i [[thread_position_in_grid]]) {
  b[i] = a[i];
}
