// The forms of the water: where every strand of every fan goes, and the beads of which its claws consist.

static float3 rotated(float3 v, float3 axis, float angle) {
  float c = cos(angle);
  return v * c + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1 - c);
}

/// Lays out the strands of a fan: ACROSS of them with ALONG points each at even distances. The last number of a point
/// is how long its strand is.
kernel void strands(
    device float4* grid [[buffer(0)]], constant Fan* fans [[buffer(1)]], uint2 id [[thread_position_in_grid]]) {
  constant Fan& fan = fans[id.y];
  float a = float(id.x) / (ACROSS - 1);
  uint own = uint(fan.water.y);

  // The curve through four points.
  float3 p[4];
  float bulge = 4 * a * (1 - a) * fan.shape.x;
  for (int k = 0; k < 4; k++) {
    p[k] = mix(fan.outer[k].xyz, fan.inner[k].xyz, a) + float3(0, -bulge * (1 - 0.30 * k), 0);
    if (fan.ring.z > 0.5) {
      float bearing = mix(fan.outer[k].w, fan.inner[k].w, a);
      float far = mix(distance(fan.outer[k].xy, fan.ring.xy), distance(fan.inner[k].xy, fan.ring.xy), a);
      p[k].xy = fan.ring.xy + far * float2(cos(bearing), sin(bearing));
    }
  }
  // No strand comes to quite the same height as the next one.
  float ragged = (noise(float2(a * 5, 0.5), own) * 0.6 + noise(float2(a * 14, 3.5), own) * 0.4) * fan.shape.y;
  p[3] += (p[3] - p[2]) * 0.16 * ragged;
  // The rim of a wall is torn: it rises to points and sinks between them.
  if (fan.ring.z > 1.5) {
    float torn = 0.34 * noise(float2(a * 7.5, 1.5), own + 9) + 0.18 * noise(float2(a * 19, 2.5), own + 9);
    p[3].z *= 1 + torn;
    p[2].z *= 1 + 0.55 * torn;
  }
  float3 b = (-5 * p[0] + 18 * p[1] - 9 * p[2] + 2 * p[3]) / 6, c = (2 * p[0] - 9 * p[1] + 18 * p[2] - 5 * p[3]) / 6;

  constexpr int STEPS = 72;
  float3 path[STEPS + 1];
  float gone[STEPS + 1];
  for (int i = 0; i <= STEPS; i++) {
    float t = float(i) / STEPS, u = 1 - t;
    path[i] = u * u * u * p[0] + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * p[3];
    gone[i] = i == 0 ? 0 : gone[i - 1] + distance(path[i], path[i - 1]);
  }
  float rolled_ = fan.rolls.x + (fan.ring.z > 1.5 ? mix(fan.outer[3].w, fan.inner[3].w, a) : 0.0);
  float3 comes = normalize(p[3] - c), rolls = float3(cos(rolled_), sin(rolled_), 0);
  float3 axis = normalize(cross(float3(0, 0, 1), rolls));
  // The strands on the outside of the roll go round those within it, and farther, so that the crest runs out in a beak.
  float goes = mix(1.0, 1 - fan.shape.z, pow(a, 0.8)) * (1 + 0.16 * ragged), over = fan.rolls.y * goes;
  float wide = fan.rolls.z * mix(1.75, 0.60, pow(a, 0.7));
  float body = gone[STEPS], roll = max(1.0, over * wide), length_ = body + roll;

  float3 line[ALONG];
  int at = 0;
  float3 here = p[3];
  float rolled = 0;
  for (int j = 0; j < ALONG; j++) {
    float s = length_ * j / (ALONG - 1);
    if (s <= body) {
      while (at < STEPS - 1 && gone[at + 1] < s) {
        at++;
      }
      here = mix(path[at], path[at + 1], (s - gone[at]) / max(1e-3, gone[at + 1] - gone[at]));
    } else {
      float step = (s - body - rolled) / 4;
      if (rolled == 0) {
        here = p[3];
      }
      for (int k = 0; k < 4; k++) {
        float q = (rolled + step / 2) / roll;
        here += step * rotated(comes, axis, over * ((1 - fan.rolls.w) * q + fan.rolls.w * q * q));
        rolled += step;
      }
    }
    line[j] = here;
  }
// Where it begins to roll the strand would have a corner. It is drawn round there.
#pragma clang loop unroll(disable)
  for (int turn = 0; turn < 36; turn++) {
    float3 last = line[0];
#pragma clang loop unroll(disable)
    for (int j = 1; j < ALONG - 1; j++) {
      float off = (length_ * j / (ALONG - 1) - body) / (0.10 * length_);
      float3 own = line[j];
      line[j] = mix(own, (last + 2 * own + line[j + 1]) / 4, exp(-off * off));
      last = own;
    }
  }
  for (int j = 0; j < ALONG; j++) {
    grid[(id.y * ACROSS + id.x) * ALONG + j] = float4(line[j], length_);
  }
}

/// A spot of a sheet. Beyond its first and last strand it goes on as if there were more of them, for wisps.
static float4 pointAt(device const float4* grid, int fan, float a, float v) {
  float2 at = float2(clamp(a, -0.2, 1.2), clamp(v, 0.0, 1.0)) * float2(ACROSS - 1, ALONG - 1);
  int2 low = int2(clamp(int(floor(at.x)), 0, ACROSS - 2), min(int(at.y), ALONG - 2));
  float2 t = at - float2(low);
  if (t.x < 0) {
    low.x = 0;
    t.x /= 4;
  }
  device const float4* first = grid + (fan * ACROSS + low.x) * ALONG + low.y;
  device const float4* second = first + (t.x < 0 ? 4 : 1) * ALONG;
  float4 one = mix(first[0], first[1], t.y), other = mix(second[0], second[1], t.y);
  float4 out = mix(one, other, t.x);
  out.w = t.x < 0 || t.x > 1 ? one.w : out.w;
  return out;
}

/// Which way the surface looks at a point of the grid. It is turned towards the viewer.
static float3 facing(device const float4* grid, int fan, int i, int j) {
  device const float4* own = grid + fan * ACROSS * ALONG;
  float3 across = own[min(i + 1, ACROSS - 1) * ALONG + j].xyz - own[max(i - 1, 0) * ALONG + j].xyz;
  float3 along = own[i * ALONG + min(j + 1, ALONG - 1)].xyz - own[i * ALONG + max(j - 1, 0)].xyz;
  return normalize(cross(across, along) + 1e-5);
}

/// Folds the sheets a little: long swells that run up them with the water.
kernel void folds(
    device const float4* flat [[buffer(0)]], device float4* grid [[buffer(1)]], constant Fan* fans [[buffer(2)]],
    uint2 id [[thread_position_in_grid]]) {
  constant Fan& fan = fans[id.y];
  int i = id.x / ALONG, j = id.x % ALONG;
  float4 here = flat[(id.y * ACROSS + i) * ALONG + j];
  float a = float(i) / (ACROSS - 1), v = float(j) / (ALONG - 1), s = v * here.w;
  // Towards the crest they gather round one of the outer ones.
  float3 lead = flat[(id.y * ACROSS + (ACROSS - 1) / 5) * ALONG + j].xyz;
  here.xyz = mix(lead, here.xyz, mix(1.0, fan.narrows.x, smoothstep(0.40, 0.97, v)));
  float3 normal = facing(flat, id.y, i, j);
  uint own = uint(fan.water.y) * 7;
  float runs = s - fan.water.x;
  float fold = noise(float2(a * 4.5 + 0.0012 * runs, runs / 420), own) +
               0.45 * noise(float2(a * 11 + 0.002 * runs, runs / 260), own + 1);
  float much = here.w * 0.022 * smoothstep(0.02, 0.3, v) * (1 - 0.6 * smoothstep(0.7, 1.0, v));
  // Where the sea lies flat it swells.
  float swell =
      noise(float2(a * 1.3 + 0.0011 * runs, runs / 330), own + 2) + 0.5 * noise(float2(a * 2.4, runs / 170), own + 3);
  float3 lifts = float3(0, 0, fan.shape.w * swell * smoothstep(0.0, 0.2, v) * (1 - smoothstep(0.8, 1.0, v)));
  // Its edges are never smooth: they swing out and in as the water runs along them, each in its own way. The crest is
  // calm, or its claws would twitch.
  float edge = pow(abs(2 * a - 1), 3.0), side = a < 0.5 ? 0.0 : 9.0;
  float3 beside = flat[(id.y * ACROSS + min(i + 1, ACROSS - 1)) * ALONG + j].xyz -
                  flat[(id.y * ACROSS + max(i - 1, 0)) * ALONG + j].xyz;
  float wide = length(beside) * (ACROSS - 1) / 2;
  float swings = 0.075 * noise(float2(runs / 175, side), own + 5) + 0.045 * noise(float2(runs / 74, side), own + 6) +
                 0.018 * noise(float2(runs / 31, side), own + 7);
  float3 strays = beside / max(length(beside), 1e-3) * min(wide, 420.0) * swings * edge * smoothstep(0.05, 0.30, v) *
                  (1 - 0.85 * smoothstep(0.66, 0.90, v));
  grid[(id.y * ACROSS + i) * ALONG + j] = float4(here.xyz + normal * fold * much + lifts + strays, here.w);
}
