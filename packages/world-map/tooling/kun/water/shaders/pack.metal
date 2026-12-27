// Writes a picture down as the sheet that the map plays: `render/shaders/film.ts` tells what stands where on it.

struct Packing {
  float4 ground;  // the plain sea
  uint2 size;     // of the picture
  float scale;    // pixels of the picture to a map unit
  float edge;     // the farthest from the edge of what is before the Kun that is told, in map units
  float reach;    // the farthest that water is told to go until the next picture
  float finer;    // how many times finer the picture was drawn
  uint2 cells;    // on how many cells it is told where the water goes
};

static void put(device uchar* sheet, constant Packing& packing, uint2 at, float3 colour) {
  uint first = (at.y * packing.size.x + at.x) * 3;
  uchar3 bytes = uchar3(clamp(colour, 0.0, 1.0) * 255 + 0.5);
  sheet[first] = bytes.x;
  sheet[first + 1] = bytes.y;
  sheet[first + 2] = bytes.z;
}

/// The water in its colours on the plain sea.
kernel void packColours(
    device const float4* colours [[buffer(0)]], device uchar* sheet [[buffer(1)]],
    constant Packing& packing [[buffer(2)]], uint2 id [[thread_position_in_grid]]) {
  float4 own = colours[id.y * packing.size.x + id.x];
  put(sheet, packing, id, own.rgb + packing.ground.rgb * (1 - own.a));
}

/// The map takes what covers less than a half for the soft edge of what is beside it, and shows nothing of it: that is
/// how foam keeps clean edges, though this is told on fewer pixels than the colours. So whatever covers a spot in part
/// is told above a half, where the map finds it again by `smoothstep(.5, 1., it)`.
static float coded(float cover) {
  return cover < 0.004 ? 0 : 0.5 + 0.5 * (0.5 - sin(asin(1 - 2 * min(cover, 1.0)) / 3));
}

static float nearAt(device const float4* told, constant Packing& packing, int2 spot) {
  int2 at = clamp(spot, int2(0), int2(packing.size) - 1);
  return told[at.y * packing.size.x + at.x].z;
}

/// On the left how much it covers, on the right how far within what is before the Kun each spot lies.
kernel void packCover(
    device const float4* colours [[buffer(0)]], device const float4* told [[buffer(1)]],
    device uchar* sheet [[buffer(2)]], constant Packing& packing [[buffer(3)]], uint2 id [[thread_position_in_grid]]) {
  uint wide = packing.size.x, high = packing.size.y;
  float cover = 0;
  for (uint k = 0; k < 4; k++) {
    cover += colours[(id.y * 2 + (k >> 1)) * wide + id.x * 2 + (k & 1)].a / 4;
  }
  put(sheet, packing, uint2(id.x, high + id.y), coded(cover));

  // The nearest spot on the other side of the edge, looked for between the pixels.
  float2 at = float2(id) * 2 + 1;
  int around = int(ceil(packing.edge * packing.scale)) + 1;
  float own = 0;
  for (int k = 0; k < 4; k++) {
    own += nearAt(told, packing, int2(id) * 2 + int2(k & 1, k >> 1)) / 4;
  }
  bool inside = own > 0.5;
  float least = packing.edge * packing.scale;
  for (int y = -around; y <= around; y++) {
    for (int x = -around; x <= around; x++) {
      int2 spot = int2(id) * 2 + int2(x, y);
      float here = nearAt(told, packing, spot);
      if ((here > 0.5) == inside) {
        continue;
      }
      // How much of that pixel is on the other side tells where in it the edge runs.
      float share = inside ? 0.5 - here : here - 0.5;
      least = min(least, max(0.0, distance(float2(spot) + 0.5, at) - share));
    }
  }
  float within = (inside ? least : -least) / packing.scale;
  put(sheet, packing, uint2(wide / 2 + id.x, high + id.y), 0.5 + within / (2 * packing.edge));
}

/// Where the water goes, on far fewer cells: `told` holds that weighed by how much of a pixel moves. What is fast
/// counts for more than what is slow beside it, or the edge of a wave that shoots up would lag behind.
kernel void gatherMoves(
    device const float4* told [[buffer(0)]], device float4* out [[buffer(1)]], constant Packing& packing [[buffer(2)]],
    uint2 id [[thread_position_in_grid]]) {
  float3 sum = 0;
  for (uint y = 0; y < 8; y++) {
    for (uint x = 0; x < 3; x++) {
      float4 own = told[(id.y * 8 + y) * packing.size.x + min(id.x * 5 / 2 + x, packing.size.x - 1)];
      float fast = length(own.xy) / max(own.w, 1e-3) / (packing.scale * packing.finer);
      sum += own.xyw * (1 + fast * fast / 150) / 24;
    }
  }
  out[id.y * packing.cells.x + id.x] = float4(sum, 0);
}
kernel void spreadMoves(
    device const float4* from [[buffer(0)]], device float4* to [[buffer(1)]], constant int2& way [[buffer(2)]],
    constant float& sigma [[buffer(3)]], uint2 id [[thread_position_in_grid]], uint2 size [[threads_per_grid]]) {
  float4 sum = 0;
  float weights = 0;
  int reach = int(ceil(sigma * 2.5));
  for (int k = -reach; k <= reach; k++) {
    int2 at = clamp(int2(id) + way * k, int2(0), int2(size) - 1);
    float weight = exp(-0.5 * float(k * k) / (sigma * sigma));
    sum += weight * from[at.y * size.x + at.x];
    weights += weight;
  }
  to[id.y * size.x + id.x] = sum / weights;
}
/// Beyond its outline all goes as the water beside it, or that would be seen twice between two pictures. `goes` tells
/// it in pixels.
kernel void settleMoves(
    device const float4* close [[buffer(0)]], device const float4* wide [[buffer(1)]],
    device const float4* far [[buffer(2)]], device float4* goes [[buffer(3)]], constant Packing& packing [[buffer(4)]],
    uint2 id [[thread_position_in_grid]]) {
  uint at = id.y * packing.cells.x + id.x;
  float4 sum = close[at] + 0.03 * wide[at] + 0.001 * far[at];
  float2 moves = sum.xy / max(sum.z, 1e-6) / packing.finer, reach = packing.reach * packing.scale;
  goes[at] = float4(clamp(moves, -reach, reach), 0, 0);
}

/// What a grid of numbers holds between its cells, the first of which has its middle at a half.
static float3 mixed(device const float4* cells, uint2 size, float2 at) {
  float2 spot = at - 0.5, low = floor(spot), t = spot - low;
  float3 sum = 0;
  for (int k = 0; k < 4; k++) {
    int2 corner = int2(k & 1, k >> 1), cell = clamp(int2(low) + corner, int2(0), int2(size) - 1);
    float2 share = mix(1 - t, t, float2(corner));
    sum += share.x * share.y * cells[cell.y * size.x + cell.x].rgb;
  }
  return sum;
}
static float apart(float3 a, float3 b) {
  float3 by = abs(a - b);
  return max(by.x, max(by.y, by.z));
}

static float3 pictureAt(device const float4* colours, constant Packing& packing, float2 at) {
  uint2 pixel = uint2(clamp(int2(floor(at)), int2(0), int2(packing.size) - 1));
  return colours[pixel.y * packing.size.x + pixel.x].rgb;
}

/// At the edge of a wave two waters meet that go different ways, and a cell is too large to tell both. The map has to
/// carry that edge along unbroken, whatever becomes of the water behind it. What is seen between the two pictures is
/// known, so each cell takes over from those round it the way that comes nearest to that.
kernel void seekMoves(
    device const float4* first [[buffer(0)]], device const float4* between [[buffer(1)]],
    device const float4* second [[buffer(2)]], device const float4* goes [[buffer(3)]],
    device float4* out [[buffer(4)]], constant Packing& packing [[buffer(5)]], uint2 id [[thread_position_in_grid]]) {
  const int2 beside[27] = {int2(0, 0),   int2(4, 0), int2(-4, 0), int2(8, 0),  int2(-8, 0),  int2(14, 0),
                           int2(-14, 0), int2(0, 1), int2(0, -1), int2(5, 1),  int2(-5, 1),  int2(5, -1),
                           int2(-5, -1), int2(0, 2), int2(0, -2), int2(4, 2),  int2(-4, 2),  int2(4, -2),
                           int2(-4, -2), int2(9, 2), int2(-9, 2), int2(9, -2), int2(-9, -2), int2(0, 4),
                           int2(0, -4),  int2(7, 3), int2(-7, -3)};
  float2 middle = (float2(id) + 0.5) * float2(2.5, 8);
  float3 own[35];
  for (int k = 0; k < 35; k++) {
    own[k] = pictureAt(between, packing, middle + float2(k % 5 - 2, k / 5 - 3) * float2(3, 4));
  }
  float2 before = goes[id.y * packing.cells.x + id.x].xy, best = before;
  float least = 1e9;
  for (int n = 0; n < 27; n++) {
    int2 cell = clamp(int2(id) + beside[n], int2(0), int2(packing.cells) - 1);
    float2 way = goes[cell.y * packing.cells.x + cell.x].xy;
    float missed = 0;
    for (int k = 0; k < 35; k++) {
      float2 at = middle + float2(k % 5 - 2, k / 5 - 3) * float2(3, 4);
      missed += min(0.4, apart(own[k], pictureAt(first, packing, at - way / 2))) +
                min(0.4, apart(own[k], pictureAt(second, packing, at + way / 2)));
    }
    missed = missed / 35 + 0.0004 * distance(way, before);
    if (missed < least) {
      least = missed;
      best = way;
    }
    // Where nothing is amiss all stays as it is.
    if (n == 0 && missed < 0.006) {
      break;
    }
  }
  out[id.y * packing.cells.x + id.x] = float4(best, 0, 0);
}

kernel void packMoves(
    device const float4* goes [[buffer(0)]], device uchar* sheet [[buffer(1)]], constant Packing& packing [[buffer(2)]],
    uint2 id [[thread_position_in_grid]]) {
  float2 moves = goes[id.y * packing.cells.x + id.x].xy / packing.scale;
  for (uint k = 0; k < 2; k++) {
    put(sheet, packing, uint2(id.x + k * packing.cells.x, packing.size.y * 3 / 2 + id.y),
        0.5 + moves[k] / (2 * packing.reach));
  }
}

/// Where one wave passes another the two pictures show different water. This tells which of them shows what is seen
/// between them, 0 for the first and 1 for the second.
kernel void packShown(
    device const float4* first [[buffer(0)]], device const float4* between [[buffer(1)]],
    device const float4* second [[buffer(2)]], device const float4* goes [[buffer(3)]],
    device uchar* sheet [[buffer(4)]], constant Packing& packing [[buffer(5)]], uint2 id [[thread_position_in_grid]]) {
  float2 wrong = 0;
  for (uint y = 0; y < 8; y++) {
    for (uint x = 0; x < 5; x++) {
      float2 at = float2(id * uint2(5, 8) + uint2(x, y)) + 0.5;
      float2 half_ = mixed(goes, packing.cells, at / float2(2.5, 8)).xy / 2;
      float3 one = mixed(first, packing.size, at - half_), other = mixed(second, packing.size, at + half_);
      float3 own = mixed(between, packing.size, at);
      wrong += smoothstep(0.12, 0.30, apart(one, other)) * float2(apart(own, one), apart(own, other));
    }
  }
  float shown = 0.5 + 0.5 * (wrong.x - wrong.y) / (wrong.x + wrong.y + 0.3);
  put(sheet, packing, uint2(packing.cells.x * 2 + id.x, packing.size.y * 3 / 2 + id.y), shown);
}
