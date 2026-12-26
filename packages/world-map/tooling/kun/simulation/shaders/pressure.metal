// The pressure that keeps the water from being squeezed together. It solves one equation for every cell with water in
// it, by conjugate gradients, which take a sweep through coarser and coarser grids (multigrid) as their guess.
//
// The equation of a cell: `own` times its pressure, less `west`, `below` and `north` times that of the cells before it
// and the same of the cells after it, is what flows into it too much.

/** One grid of the multigrid. `Level` in Layout.swift has the same fields in the same order. */
struct Level {
  int3 cells;
  /** The rows of it that are in use. */
  int rows;
  /** Cells of the next coarser grid. */
  int3 coarser;
};

/** How open the face between two cells is, from 0 where something solid stands in it to 1. */
inline float opennessOf(device const float* solid, int3 before, int3 after, constant Tank& tank) {
  if (!within(before, tank) || !within(after, tank)) return 0.;
  return clamp(.5 * (solid[indexOf(before, tank)] + solid[indexOf(after, tank)]) + .5, 0., 1.);
}
/** Where the surface lies between a cell with water and one without, never too near, or the pressure would run away. */
inline float shareOfWater(float inside, float outside) {
  return max(.05, inside / (inside - outside));
}

/** Sets up the equations. */
kernel void balance(
    device const float* U, device const float* V, device const float* W, device const uint* surface,
    device const float* solid, device const packed_float3* bodyVelocity, device const uint* count, device half* west,
    device half* below, device half* north, device half* own, device float* excess, constant Tank& tank,
    uint3 g [[thread_position_in_grid]]) {
  int3 c = int3(g);
  int i = indexOf(c, tank);
  west[i] = below[i] = north[i] = own[i] = 0.;
  excess[i] = 0.;
  float here = decoded(surface[i]);
  if (here >= 0.) return;
  float sum = 0., outflow = 0., openness = 0.;
  float before[3];
  for (int a = 0; a < 3; a++) {
    device const float* flow = a == 0 ? U : a == 1 ? V : W;
    for (int side = 0; side < 2; side++) {
      int3 face = c + AXES[a] * side, other = side ? c + AXES[a] : c - AXES[a];
      float open = opennessOf(solid, face - AXES[a], face, tank), sign = side ? 1. : -1.;
      float through = within(face, tank) ? flow[indexOf(face, tank)] : 0.;
      float held = 0.;
      if (within(other, tank)) {
        int j = indexOf(other, tank);
        held = .5 * (float3(bodyVelocity[i])[a] + float3(bodyVelocity[j])[a]);
        // Water is not held by a body that leaves it behind.
        float away = (through - held) * (solid[j] < solid[i] ? -sign : sign);
        if (away > 0.) held = through;
      }
      outflow += sign * (open * through + (1. - open) * held);
      openness += open;
      float link = 0.;
      if (open > 0.) {
        float there = decoded(surface[indexOf(other, tank)]);
        if (there < 0.) link = open;
        else sum += open / shareOfWater(here, there);
      }
      sum += link;
      if (!side) before[a] = link;
    }
  }
  if (openness <= .02) return;
  west[i] = before[0];
  below[i] = before[1];
  north[i] = before[2];
  own[i] = sum;
  // Where particles have crowded together deep down they are let apart again, slowly.
  float crowding = here < -.9 ? clamp((float(count[i]) - 8.) / 8., -.5, 1.) * .02 : 0.;
  excess[i] = crowding - outflow;
}

/** The equations of a coarser grid, each the sum of eight. */
kernel void coarsen(
    device const half* west, device const half* below, device const half* north, device const half* own,
    device half* coarseWest, device half* coarseBelow, device half* coarseNorth, device half* coarseOwn,
    constant Level& level, uint3 g [[thread_position_in_grid]]) {
  float3 outer = 0.;
  float inner = 0., sum = 0.;
  for (int k = 0; k < 8; k++) {
    int3 corner = cornerOf(k), c = int3(g) * 2 + corner;
    if (any(c >= level.cells)) continue;
    int i = indexIn(c, level.cells);
    if (own[i] <= 0.) continue;
    sum += own[i];
    float3 links = float3(west[i], below[i], north[i]);
    for (int a = 0; a < 3; a++) {
      // A link within the block is none any more.
      if (corner[a]) inner += links[a];
      else outer[a] += links[a];
    }
  }
  int j = indexIn(int3(g), level.coarser);
  coarseWest[j] = outer.x * .5;
  coarseBelow[j] = outer.y * .5;
  coarseNorth[j] = outer.z * .5;
  coarseOwn[j] = (sum - 2. * inner) * .5;
}

/** What the six cells around contribute. */
inline float aroundOf(
    device const float* x, device const half* west, device const half* below, device const half* north, int3 c, int i,
    constant Level& level) {
  int3 n = level.cells;
  int row = n.x, layer = n.x * n.y;
  float sum = 0.;
  if (c.x > 0) sum += west[i] * x[i - 1];
  if (c.x + 1 < n.x) sum += west[i + 1] * x[i + 1];
  if (c.y > 0) sum += below[i] * x[i - row];
  if (c.y + 1 < n.y) sum += below[i + row] * x[i + row];
  if (c.z > 0) sum += north[i] * x[i - layer];
  if (c.z + 1 < n.z) sum += north[i + layer] * x[i + layer];
  return sum;
}
/** Solves every other cell for itself, as on a chessboard: first those of one colour, then those of the other. */
kernel void relax(
    device float* x, device const float* excess, device const half* west, device const half* below,
    device const half* north, device const half* own, constant Level& level, constant int& colour,
    uint3 g [[thread_position_in_grid]]) {
  int3 c = int3(g.x * 2 + ((g.y + g.z + colour) & 1), g.y, g.z);
  if (c.x >= level.cells.x) return;
  int i = indexIn(c, level.cells);
  if (own[i] > 0.) x[i] = (excess[i] + aroundOf(x, west, below, north, c, i, level)) / own[i];
}
/** How far each equation is from being solved. */
kernel void residual(
    device const float* x, device const float* excess, device const half* west, device const half* below,
    device const half* north, device const half* own, device float* left, constant Level& level,
    uint3 g [[thread_position_in_grid]]) {
  int3 c = int3(g);
  int i = indexIn(c, level.cells);
  left[i] = own[i] <= 0. ? 0. : excess[i] + aroundOf(x, west, below, north, c, i, level) - own[i] * x[i];
}
/** What is left over goes to the coarser grid, */
kernel void handDown(
    device const float* left, device float* coarseExcess, device float* coarseX, constant Level& level,
    uint3 g [[thread_position_in_grid]]) {
  float sum = 0.;
  for (int k = 0; k < 8; k++) {
    int3 c = int3(g) * 2 + cornerOf(k);
    if (all(c < level.cells)) sum += left[indexIn(c, level.cells)];
  }
  int j = indexIn(int3(g), level.coarser);
  coarseExcess[j] = sum;
  coarseX[j] = 0.;
}
/** and what was found there comes back. */
kernel void handUp(
    device float* x, device const float* coarseX, device const half* own, constant Level& level,
    uint3 g [[thread_position_in_grid]]) {
  int i = indexIn(int3(g), level.cells);
  if (own[i] > 0.) x[i] += coarseX[indexIn(int3(g) / 2, level.coarser)];
}
kernel void clearLevel(device float* x, constant Level& level, uint3 g [[thread_position_in_grid]]) {
  x[indexIn(int3(g), level.cells)] = 0.;
}

// ---- Conjugate gradients. Their few numbers stay on the graphics card.

struct Gradient {
  /** The product of what is left and the guess, of the direction and what it does, and how large the step and the turn
   * that follow from them are. */
  float left;
  float bend;
  float stepSize;
  float turnSize;
  float nextLeft;
};

/** What the equations make of a direction. */
kernel void applyEquations(
    device const float* direction, device float* effect, device const half* west, device const half* below,
    device const half* north, device const half* own, constant Level& level, uint3 g [[thread_position_in_grid]]) {
  int3 c = int3(g);
  int i = indexIn(c, level.cells);
  effect[i] = own[i] <= 0. ? 0. : own[i] * direction[i] - aroundOf(direction, west, below, north, c, i, level);
}
kernel void findStep(device Gradient& s, uint g [[thread_position_in_grid]]) {
  s.stepSize = s.bend > 1e-30 ? s.left / s.bend : 0.;
}
kernel void takeStep(
    device float* pressure, device float* left, device const float* direction, device const float* effect,
    device const Gradient& s, constant Level& level, uint3 g [[thread_position_in_grid]]) {
  int i = indexIn(int3(g), level.cells);
  pressure[i] += s.stepSize * direction[i];
  left[i] -= s.stepSize * effect[i];
}
kernel void findTurn(device Gradient& s, uint g [[thread_position_in_grid]]) {
  s.turnSize = s.left > 1e-30 ? s.nextLeft / s.left : 0.;
  s.left = s.nextLeft;
}
kernel void takeTurn(
    device float* direction, device const float* guess, device const Gradient& s, constant Level& level,
    uint3 g [[thread_position_in_grid]]) {
  int i = indexIn(int3(g), level.cells);
  direction[i] = guess[i] + s.turnSize * direction[i];
}

/** The product of two fields, summed up in three goes: along each line, over groups of lines, and over the groups. */
kernel void multiplyLines(
    device const float* a, device const float* b, device float* lines, constant Level& level,
    uint2 g [[thread_position_in_grid]]) {
  int first = level.cells.x * (g.x + level.cells.y * g.y);
  float sum = 0.;
  for (int k = 0; k < level.cells.x; k++) sum += a[first + k] * b[first + k];
  lines[g.x + level.rows * g.y] = sum;
}
kernel void sumGroups(
    device const float* lines, device float* groups, constant int& count, uint g [[thread_position_in_grid]]) {
  float sum = 0.;
  for (int k = g * 256; k < min(int(g + 1) * 256, count); k++) sum += lines[k];
  groups[g] = sum;
}
kernel void sumAll(
    device const float* groups, device float* sum, constant int& count, uint g [[thread_position_in_grid]]) {
  float all = 0.;
  for (int k = 0; k < count; k++) all += groups[k];
  *sum = all;
}

/** The pressure pushes the water, and what is solid holds it. */
kernel void pushFlow(
    device float* U, device float* V, device float* W, device uchar* knownU, device uchar* knownV, device uchar* knownW,
    device const float* pressure, device const uint* surface, device const float* solid,
    device const packed_float3* bodyVelocity, constant Tank& tank, uint3 g [[thread_position_in_grid]]) {
  int3 c = int3(g);
  int i = indexOf(c, tank);
  for (int a = 0; a < 3; a++) {
    device float* flow = a == 0 ? U : a == 1 ? V : W;
    device uchar* known = a == 0 ? knownU : a == 1 ? knownV : knownW;
    int3 before = c - AXES[a];
    known[i] = 1;
    if (!within(before, tank)) {
      flow[i] = 0.;
      continue;
    }
    int j = indexOf(before, tank);
    if (opennessOf(solid, before, c, tank) <= 0.) {
      flow[i] = .5 * (float3(bodyVelocity[i])[a] + float3(bodyVelocity[j])[a]);
      continue;
    }
    float here = decoded(surface[i]), there = decoded(surface[j]);
    if (here >= 0. && there >= 0.) {
      known[i] = 0;
      continue;
    }
    // Outside the water there is no pressure, and the surface may lie anywhere between the two cells.
    float rise = (here < 0. ? pressure[i] : 0.) - (there < 0. ? pressure[j] : 0.);
    float share = here >= 0. ? shareOfWater(there, here) : there >= 0. ? shareOfWater(here, there) : 1.;
    flow[i] -= rise / share;
  }
}
