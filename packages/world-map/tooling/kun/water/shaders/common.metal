#include <metal_stdlib>
using namespace metal;

// What a shader is told. Each struct has the same fields in the same order as its namesake in Forms.swift.

struct Scene {
  float2 size;  // of the picture, in pixels
  float2
      middle;   // what lies in its middle, in map units from where the Kun crosses the water: east, and up the picture
  float scale;  // pixels to a map unit
  float time;   // seconds after the press
  float pace;   // pictures a second
  float4 ground;  // the middle of the area of the film, as `middle`, and its width and height
};

/// A sheet of water: strands that run from the sea to a crest, which rolls over.
struct Fan {
  float4
      outer[4];  // four points through which its outermost strand goes: east, north and up, and the bearing from `ring`
  float4 inner[4];  // and its innermost one
  float4 rolls;     // the bearing in which the crest rolls, how far, how wide the roll is, how much it tightens
  float4 shape;     // how far the strands between bulge, how ragged the crest is, how much farther the outer ones roll,
                    // and how high the water swells
  float4 water;     // how far the water has run along its strands, a number of its own, how solid it is, how light
  float4 foam;      // from which part of a strand it is foam, how much of that, the size of its claws and how many
  float4 ring;      // the middle of the ring round which its strands stand, if the third number is 1. If it is 2 each
                    // of them rolls its own way outwards. If the last one is 1 they fray at their ends as at the foot
  float4 narrows;   // how far apart its strands still are at the crest, and how far up the outermost and the innermost
                    // ones are lost in the water beside them
  float4 tint;  // how dark its foot is, how wide the light on its back is as a share of its strands, how much of its
                // body is seen, and how many of its strokes
  float4
      looks;  // how blue (-1) or green (1), how strong its veils are, how it fades at the foot, its place in the order
};

constant int ACROSS = 65, ALONG = 129;
constant float TILT = 0.51, RISE = 0.86017440;
constant float PI = 3.14159265;

/// Where a point of the water is seen: to the east, and up the picture.
static float2 seen(float3 at) {
  return float2(at.x, TILT * at.y + RISE * at.z);
}
/// How near it is to the viewer.
static float nearness(float3 at) {
  return TILT * at.z - RISE * at.y;
}
static float2 pixelOf(constant Scene& scene, float3 at) {
  return scene.size / 2 + (seen(at) - scene.middle) * float2(1, -1) * scene.scale;
}
static float4 clipOf(constant Scene& scene, float2 pixel, float near) {
  float2 at = pixel / scene.size * 2 - 1;
  return float4(at.x, -at.y, clamp(0.5 - near / 8000, 0.0, 1.0), 1);
}

/// How much of the sea there is at a spot of the picture, and how much of what is so near can be seen before the land.
/// `coast` tells how near the land is in each of its pixels, and very little where there is none.
static float2 openAt(texture2d<float, access::read> coast, constant Scene& scene, float2 at, float near) {
  float2 size = float2(coast.get_width(), coast.get_height());
  float2 spot = ((at - scene.ground.xy) / scene.ground.zw * float2(1, -1) + 0.5) * size - 0.5;
  int2 low = int2(floor(spot));
  float2 t = spot - float2(low), open = 0;
  for (int k = 0; k < 4; k++) {
    int2 corner = int2(k & 1, k >> 1);
    float land = coast.read(uint2(clamp(low + corner, int2(0), int2(size) - 1))).r;
    float2 share = mix(1 - t, t, float2(corner));
    open += share.x * share.y * float2(land < -1e8 ? 1.0 : 0.0, step(land, near));
  }
  return open;
}

/// How much of what is so near to the viewer is seen at a pixel. The land of the map hides what is behind it, and there
/// is no water on it, unless a crest reaches out over it.
static float seenBefore(texture2d<float, access::read> coast, constant Scene& scene, uint2 pixel, float near) {
  if (coast.get_width() < 2) {
    return 1;
  }
  float2 at = (float2(pixel) + 0.5 - scene.size / 2) / scene.scale * float2(1, -1) + scene.middle;
  float high = RISE * at.y + TILT * near, north = TILT * at.y - RISE * near;
  float below = openAt(coast, scene, float2(at.x, TILT * north), 0).x;
  return openAt(coast, scene, at, near).y * max(below, smoothstep(50.0, 130.0, high));
}

static uint scrambled(uint x) {
  x = (x ^ 61) ^ (x >> 16);
  x *= 9;
  x ^= x >> 4;
  x *= 0x27d4eb2d;
  return x ^ (x >> 15);
}
static float chance(uint a, uint b = 0, uint c = 0) {
  return float(scrambled(a + scrambled(b + scrambled(c + 1013904223)) * 1664525) & 0xffffff) / 16777216.0;
}
static float spot(int2 at, uint seed) {
  return chance(uint(at.x + 32768), uint(at.y + 32768), seed);
}
/// Smooth noise from -1 to 1 with cells of size 1.
static float noise(float2 at, uint seed = 0) {
  int2 cell = int2(floor(at));
  float2 in = at - float2(cell);
  float2 t = in * in * in * (in * (in * 6 - 15) + 10);
  float a = spot(cell, seed), b = spot(cell + int2(1, 0), seed), c = spot(cell + int2(0, 1), seed);
  float d = spot(cell + int2(1, 1), seed);
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y) * 2 - 1;
}
/// The same in three dimensions, the third of which is time.
static float noise(float3 at, uint seed = 0) {
  float low = floor(at.z), t = at.z - low;
  t = t * t * (3 - 2 * t);
  uint first = seed + uint(int(low) + 4096) * 7919;
  return mix(noise(at.xy, first), noise(at.xy, first + 7919), t);
}
static float clouds(float2 at, uint seed = 0) {
  return 0.57 * noise(at, seed) + 0.29 * noise(at * 2.03 + 11.3, seed + 1) + 0.14 * noise(at * 4.1 + 5.7, seed + 2);
}

/// The colours of the water in the reference paintings, from the darkest to the lightest, each as blue and as green as
/// it is found there.
constant int TONES = 15;
constant float3 BLUE[TONES] = {float3(0.012, 0.062, 0.140), float3(0.027, 0.124, 0.249), float3(0.052, 0.170, 0.307),
                               float3(0.092, 0.240, 0.387), float3(0.137, 0.308, 0.459), float3(0.199, 0.376, 0.516),
                               float3(0.274, 0.447, 0.571), float3(0.354, 0.515, 0.621), float3(0.442, 0.579, 0.662),
                               float3(0.540, 0.644, 0.701), float3(0.639, 0.707, 0.740), float3(0.727, 0.767, 0.782),
                               float3(0.802, 0.825, 0.833), float3(0.873, 0.886, 0.890), float3(0.945, 0.955, 0.950)};
constant float3 GREEN[TONES] = {float3(0.012, 0.070, 0.140), float3(0.027, 0.135, 0.236), float3(0.053, 0.196, 0.313),
                                float3(0.082, 0.265, 0.393), float3(0.125, 0.332, 0.464), float3(0.176, 0.402, 0.532),
                                float3(0.235, 0.468, 0.588), float3(0.303, 0.532, 0.637), float3(0.376, 0.590, 0.681),
                                float3(0.469, 0.648, 0.721), float3(0.564, 0.708, 0.764), float3(0.655, 0.768, 0.811),
                                float3(0.743, 0.824, 0.850), float3(0.833, 0.879, 0.887), float3(0.930, 0.955, 0.950)};
/// A colour of the water. `tone` is how light it is, `hue` from -1 for blue to 1 for green.
static float3 colourOf(float tone, float hue) {
  float at = clamp((tone - 0.027) / 0.0662, 0.0, TONES - 1.001);
  int low = int(at);
  float3 blue = mix(BLUE[low], BLUE[low + 1], at - low), green = mix(GREEN[low], GREEN[low + 1], at - low);
  float3 out = mix(blue, green, 0.5 + 0.5 * clamp(hue, -1.4, 1.4));
  // Strokes that lie half over each other come out a little greyer than they are.
  // Foam is cream.
  out.b *=
      1 + 0.035 * smoothstep(0.22, 0.42, tone) * (1 - smoothstep(0.50, 0.64, tone)) - 0.03 * smoothstep(0.6, 0.8, tone);
  return out;
}
