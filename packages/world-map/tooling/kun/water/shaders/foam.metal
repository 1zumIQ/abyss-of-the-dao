// The foam: claws that reach out of a crest, and the round heads on it. Both consist of beads, which melt into one
// form.

struct Bead {
  float4 place;  // the pixel it lies on, how wide it is in pixels, how near it is to the viewer
  float4 facts;  // how many pixels it goes in the time of a picture, how light it is, to which claw or head it belongs
  float4 brush;  // which way the brush went there, how far along the claw it is, how much of a shaded side it has
};

constant int CLAWS = 26, BEADS = 40, HEADS = 110;
constant int GRAINS = CLAWS * BEADS + HEADS;

static float2 turned(float2 v, float angle) {
  float c = cos(angle), s = sin(angle);
  return float2(v.x * c - v.y * s, v.x * s + v.y * c);
}

/// One claw, bead by bead, in pixels. The first ones hang on the front edge of the crest, the others on its back.
/// `ways` tells where the brush went at each bead, and on which side the claw is hollow. `flow` is how far the water
/// has run at the moment that is drawn, which tells how often a claw has wandered over the crest and begun anew.
static void claw(
    device const float4* grid, constant Fan& fan, constant Scene& scene, int own, int which, float time, float flow,
    thread float4* out, thread float3* ways) {
  uint seed = uint(fan.water.y) * 61 + 5;
  int many = int(fan.foam.w), front = fan.ring.z > 1.5 ? many : (many * 11 + 19) / 20;
  float c1 = chance(which, seed, 1), c2 = chance(which, seed, 2), c3 = chance(which, seed, 3),
        c4 = chance(which, seed, 4);
  bool hangs = which < front;
  float a, v, grown = 1, lean = 0, reaches = 1;
  if (hangs) {
    // They stand closest where the crest runs out in its beak, and there they are largest.
    float along = (which + 0.35 + 0.5 * (c1 - 0.5)) / front;
    a = clamp(pow(along, 1.45), 0.015, 0.97);
    v = 0.992;
    grown = mix(1.25, 0.52, sqrt(a)) * (which % 2 == 1 ? 0.72 : 1.0);
    lean = 0.55 * (c2 - 0.4);
    // The first ones reach far out, like tendrils.
    reaches = 1 + 0.55 * (1 - smoothstep(0.02, 0.22, a)) * (0.4 + 0.6 * c3);
    if (fan.ring.z > 1.5) {
      // Along a wall they stand in uneven groups, and few of them are large.
      a = clamp(
          (which + 0.5) / front + 0.055 * noise(float2(which * 0.9, 1.5), seed) + 0.6 * (c1 - 0.5) / front, 0.01, 0.99);
      float group = 0.5 + 0.5 * noise(float2(a * 6.5, 4.5), seed + 1);
      grown = mix(0.30, 1.45, group * group) * mix(0.75, 1.2, c4);
      lean = 1.1 * (c2 - 0.5);
    }
  } else {
    // Those on the back wander with the foam to the front and grow on the way.
    int behind = many - front;
    float from = (which - front + 0.6 * c1) / behind;
    float way = clamp(from + fan.water.x * 0.00042 - floor(from + flow * 0.00042), 0.0, 1.0);
    v = mix(fan.foam.x - 0.34, 0.97, way);
    a = 0.012;
    grown = mix(0.42, 0.72, c4) * smoothstep(0.0, 0.35, way) * (1 - 0.55 * smoothstep(0.8, 1.0, way)) *
            smoothstep(1.0, 0.97, way);
    lean = mix(0.80, 0.35, way);
  }
  // While a wave is small only its beak has claws. The others come as it grows.
  if (hangs && fan.ring.z < 1.5) {
    grown *= smoothstep(a - 0.12, a + 0.08, fan.foam.y / 0.6 * 1.1);
  }
  float3 root = pointAt(grid, own, a, v).xyz, early = pointAt(grid, own, a, v - 0.05).xyz;
  float3 inside = pointAt(grid, own, min(a + 0.12, 1.0), v).xyz;
  float2 at = pixelOf(scene, root), along = at - pixelOf(scene, early);
  float2 way = length(along) > 1e-3 ? normalize(along) : float2(0, 1);
  // The way in which the crest rolls is that in which its claws bend.
  float2 before = pixelOf(scene, early) - pixelOf(scene, pointAt(grid, own, a, v - 0.12).xyz);
  float bend = before.x * along.y - before.y * along.x;
  float side = abs(bend) > 1e-3 ? sign(bend) : 1.0;
  if (hangs) {
    way = turned(way, -side * lean);
  } else {
    float2 out_ = at - pixelOf(scene, inside);
    out_ -= way * dot(out_, way);
    if (length(out_) > 1e-3) {
      out_ = normalize(out_);
      way = normalize(way * cos(lean) + out_ * sin(lean));
      side = (way.x * along.y - way.y * along.x) > 0 ? 1.0 : -1.0;
    }
  }
  float size = fan.foam.z * scene.scale * (0.70 + 0.62 * c3 * c3) * grown;
  float long_ = size * reaches * (1 + 0.07 * sin(time * 2.3 + which * 1.7));
  float thick = size * (0.100 + 0.045 * c4);
  // A claw goes with the strand on which it hangs.
  if (begins(fan, a, min(v, 0.93)) < 0.5) {
    grown = 0;
  }
  float curls = (hangs ? (1.45 + 1.0 * c4) / sqrt(reaches) : 1.9 + 0.6 * c2) + 0.12 * sin(time * 2.9 + which * 2.1);
  float step = long_ / (BEADS - 1);
  at -= way * thick * 1.4;
  for (int m = 0; m < BEADS; m++) {
    float q = float(m) / (BEADS - 1);
    float radius = thick * mix(1.5, 0.24, pow(q, 0.66)) * (1 + 0.6 * smoothstep(0.86, 1.0, q));
    float2 goes = turned(way, side * curls * pow(q, 1.35));
    out[m] = float4(at, grown > 0.02 ? max(radius, 0.0) : 0.0, nearness(root) + 3 + (hangs ? 6 : 0));
    ways[m] = float3(goes, side);
    at += goes * step;
  }
}

/// One of the round heads of foam, which are carried over the crest.
static float4 head(
    device const float4* grid, constant Fan& fan, constant Scene& scene, int own, int which, float flow,
    thread float& light, thread float2& goes) {
  uint seed = uint(fan.water.y) * 47 + 3;
  float from = chance(which, seed, 1), pace = 0.00062 + 0.00025 * chance(which, seed, 2),
        round = floor(from + flow * pace);
  uint life = seed + uint(int(round) + 64) * 389;
  float way = clamp(from + fan.water.x * pace - round, 0.0, 1.0);
  float r = chance(which, life, 3), a = chance(which, life, 4);
  // They ride on the back of the crest and look out from behind it.
  float v = mix(fan.foam.x - 0.02, 1.0, way);
  // On a wall they ride along all of its rim.
  bool wall = fan.ring.z > 1.5;
  float strand = wall ? a : 0.012 * a;
  v = wall ? mix(0.84, 1.0, way) : v;
  float3 at = pointAt(grid, own, strand, v).xyz;
  float there = step(0.5, begins(fan, max(strand, 0.01), min(v, 0.93)));
  float radius = there * fan.foam.z * scene.scale * mix(0.07, 0.25, r * r) * pow(sin(PI * clamp(way, 0.02, 0.98)), 0.6);
  light = chance(which, life, 5);
  float2 along = pixelOf(scene, pointAt(grid, own, strand, min(v + 0.02, 1.0)).xyz) -
                 pixelOf(scene, pointAt(grid, own, strand, v - 0.02).xyz);
  goes = length(along) > 1e-3 ? normalize(along) : float2(1, 0);
  return float4(pixelOf(scene, at), radius, nearness(at) - 6 - 1.2 * radius / scene.scale);
}

kernel void beads(
    device Bead* out [[buffer(0)]], device const float4* grid [[buffer(1)]], device const float4* before [[buffer(2)]],
    device const float4* after [[buffer(3)]], constant Fan* fans [[buffer(4)]], constant Fan* last [[buffer(5)]],
    constant Fan* next [[buffer(6)]], constant Scene& scene [[buffer(7)]], uint2 id [[thread_position_in_grid]]) {
  int own = id.y, which = id.x;
  constant Fan& fan = fans[own];
  float flow = fan.water.x, half_ = 0.5 / scene.pace;
  device Bead* mine = out + own * GRAINS;
  if (which < CLAWS) {
    float4 was[BEADS], now[BEADS], soon[BEADS];
    float3 ways[BEADS], ignored[BEADS];
    bool there = which < int(fan.foam.w);
    if (there) {
      claw(before, last[own], scene, own, which, scene.time - half_, flow, was, ignored);
      claw(after, next[own], scene, own, which, scene.time + half_, flow, soon, ignored);
      claw(grid, fan, scene, own, which, scene.time, flow, now, ways);
    }
    for (int m = 0; m < BEADS; m++) {
      float2 goes = there ? soon[m].xy - was[m].xy : float2(0);
      mine[which * BEADS + m] = {
          there ? now[m] : float4(0), float4(goes, 0.5, which + 2),
          float4(ways[m].xy, float(m) / (BEADS - 1), ways[m].z)};
    }
  } else if (which < CLAWS + HEADS) {
    float light, ignored;
    float2 way, other;
    float4 was = head(before, last[own], scene, own, which, flow, ignored, other),
           soon = head(after, next[own], scene, own, which, flow, ignored, other),
           now = head(grid, fan, scene, own, which, flow, light, way);
    float2 goes = soon.xy - was.xy;
    if (float(which - CLAWS) >= fan.foam.y * HEADS) {
      now.z = 0;
    }
    mine[CLAWS * BEADS + which - CLAWS] = {now, float4(goes, light, which + 2), float4(way, 0.5, 0)};
  }
}

/// A drop on its way.
struct Drop {
  float4 now;  // where it is, east, north and up, and its radius
  float4 way;  // how far it flies in a second, and a number of its own
};

constant int PEARLS = 9;

/// A drop is drawn out along its way: a round head and a tail that thins.
kernel void drops(
    device Bead* out [[buffer(0)]], constant Drop* drops [[buffer(1)]], constant Scene& scene [[buffer(2)]],
    uint id [[thread_position_in_grid]]) {
  constant Drop& drop = drops[id / PEARLS];
  float q = float(id % PEARLS) / (PEARLS - 1);
  float2 at = pixelOf(scene, drop.now.xyz), way = pixelOf(scene, drop.now.xyz + drop.way.xyz) - at;
  float2 goes = way / scene.pace;
  float fast = length(way) / scene.scale;
  way = fast > 1 ? normalize(way) : float2(0, 1);
  float radius = drop.now.w * scene.scale, long_ = radius * (1.2 + min(fast / 130, 3.4));
  // No two are bent alike.
  float2 back = turned(-way, 1.5 * (fract(drop.way.w * 0.37) - 0.5) * q);
  out[id] = {
      float4(at + back * long_ * q, radius * mix(1.0, 0.16, pow(q, 0.7)), nearness(drop.now.xyz)),
      float4(goes, 0.6, float(id / PEARLS) + 2), float4(way, 1 - q, 1)};
}

struct Grain {
  float4 position [[position]];
  float2 at;
  float4 facts [[flat]];
  float2 size [[flat]];  // how wide it is in pixels, and how near
  float4 brush [[flat]];
};

vertex Grain bead_vertex(
    uint id [[vertex_id]], uint which [[instance_id]], device const Bead* beads [[buffer(0)]],
    constant Scene& scene [[buffer(1)]]) {
  Bead bead = beads[which];
  float2 corner = float2(id & 1, id >> 1) * 2 - 1;
  Grain out;
  out.position = clipOf(scene, bead.place.xy + corner * bead.place.z, bead.place.w);
  out.at = corner;
  out.facts = bead.facts;
  out.size = bead.place.zw;
  out.brush = bead.brush;
  return out;
}

struct Foam {
  /// Which way it looks, whether it is there, and to what it belongs.
  float4 form [[color(0)]];
  /// How far it goes in the time of a picture, how light it is, how near.
  float4 facts [[color(1)]];
  float depth [[depth(any)]];
};

fragment Foam bead_fragment(Grain in [[stage_in]], constant Scene& scene [[buffer(0)]]) {
  float off = dot(in.at, in.at);
  if (off > 1) {
    discard_fragment();
  }
  float high = sqrt(1 - off);
  float near = in.size.y + high * in.size.x / scene.scale;
  // The hairs of the brush run along the claw. Within its bend it lies in the shade.
  float2 off_ = in.at * in.size.x;
  float across = in.at.x * -in.brush.y + in.at.y * in.brush.x, along = dot(off_, in.brush.xy) / scene.scale;
  float q = in.brush.z * 60 + along;
  uint own = uint(in.facts.w) * 13;
  float hairs =
      noise(float2(across * 2.3 + own * 0.7, q / 34), own) * 0.6 + noise(float2(across * 5.5, q / 22), own + 1) * 0.4;
  float shade = in.brush.w == 0 ? smoothstep(-0.2, 0.9, in.at.y) : smoothstep(-0.1, 0.95, across * in.brush.w);
  float tone = 0.93 + 0.07 * in.facts.z - 0.17 * shade - 0.13 * smoothstep(0.05, 0.55, hairs);
  return {
      float4(in.at.x, -in.at.y, 1, in.facts.w), float4(in.facts.xy, tone, near), clamp(0.5 - near / 8000, 0.0, 1.0)};
}

fragment Foam
foam_sheet_fragment(Sheet in [[stage_in]], constant Fan& fan [[buffer(0)]], constant Scene& scene [[buffer(1)]]) {
  float3 normal = normalize(in.normal);
  if (dot(normal, VIEWER) < 0) {
    normal = -normal;
  }
  float there = capOf(fan, scene.time, in.at.x, in.at.y, in.runs) > 0 && fan.foam.y > 0 && fan.tint.z > 0.1 &&
                        begins(fan, in.at.x, in.at.y) > 0.5
                    ? 1.0
                    : 0.0;
  float2 looks = float2(normal.x, dot(normal, float3(0, TILT, RISE)));
  return {float4(looks * there, there, 1), float4(in.moves, 0.5, in.near), in.position.z};
}
