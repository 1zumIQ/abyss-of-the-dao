// The body of the waves: the sheets themselves and the brush strokes that run along their strands.

/// How light the water is at a spot of a sheet. `normal` looks towards the viewer.
static float toneOf(constant Fan& fan, float3 normal, bool back, float a, float v) {
  float lit = dot(normal, normalize(float3(-0.46, -0.28, 0.84)));
  a = clamp(a, 0.0, 1.0);
  float tone = mix(0.180, 0.310, smoothstep(0.0, 0.62, v)) + 0.13 * lit;
  // Its outer strands lie in the light, and below them it is hollow, darkest where the crest hangs over it.
  float ridge = fan.looks.y, wide = fan.tint.y;
  tone += ridge * 0.17 * (1 - smoothstep(0.07 * wide, wide, a)) * smoothstep(0.03, 0.40, v);
  tone += ridge * 0.09 * smoothstep(0.55, 0.86, v) * (1 - smoothstep(0.15, 0.5, a));
  tone -= fan.tint.x * (1 - smoothstep(0.0, 0.62, v));
  tone -= ridge * smoothstep(0.24, 0.80, a) * mix(0.06, 0.15, smoothstep(0.35, 0.85, v));
  return tone - (back ? 0.05 : 0.0) + fan.water.w;
}

/// Light paint that thins out over the dark sea would turn grey. So what goes gets blue as it does.
static float going(constant Fan& fan, float tone) {
  float gone = 1 - fan.tint.z * smoothstep(0.0, 0.3, fan.tint.w);
  return tone - 0.62 * gone * max(0.0, tone - 0.34);
}

/// Where a sheet comes out of the sea: each of its strands begins somewhere else, as brush strokes do.
static float begins(constant Fan& fan, float a, float v) {
  uint own = uint(fan.water.y) + 401;
  float late = 0.55 + 0.45 * noise(float2(a * 11, 0.3), own) + 0.25 * noise(float2(a * 37, 4.3), own + 1);
  float beside = fan.narrows.y * (1 - smoothstep(0.0, 0.42, a)) + fan.narrows.z * smoothstep(0.58, 1.0, a);
  float there = smoothstep(0.0, 0.07 + 0.25 * beside, v - (fan.looks.z + beside) * max(0.0, late));
  // The hollow behind a crest is lost in the dark under it.
  if (fan.looks.y == 0 && fan.rolls.y > 0.1 && fan.ring.z < 1.5) {
    return there * (1 - smoothstep(0.50, 0.94, v));
  }
  // What does not roll over runs out in the same way.
  float early = 0.55 + 0.45 * noise(float2(a * 9, 7.3), own + 2) + 0.25 * noise(float2(a * 31, 9.3), own + 3);
  return fan.ring.w < 0.5 ? there : there * smoothstep(0.0, 0.07, 1 - v - fan.looks.z * max(0.0, early));
}

/// Where the water is `s` map units along a strand.
static float3 carried(device const float4* grid, uint own, float strand, float s) {
  return pointAt(grid, own, strand, clamp(s / pointAt(grid, own, clamp(strand, 0.0, 1.0), 0).w, 0.0, 1.0)).xyz;
}

struct Sheet {
  float4 position [[position]];
  float3 normal;
  float2 at;
  float runs;
  float reach;
  float2 moves;
  float near;
};

vertex Sheet sheet_vertex(
    uint id [[vertex_id]], uint own [[instance_id]], device const float4* grid [[buffer(0)]],
    device const float4* before [[buffer(1)]], device const float4* after [[buffer(2)]],
    constant Fan* fans [[buffer(3)]], constant Fan* last [[buffer(4)]], constant Fan* next [[buffer(5)]],
    constant Scene& scene [[buffer(6)]]) {
  int i = id / ALONG, j = id % ALONG;
  float4 here = grid[own * ACROSS * ALONG + id];
  float2 at = float2(float(i) / (ACROSS - 1), float(j) / (ALONG - 1));
  float s = at.y * here.w;
  float2 pixel = pixelOf(scene, here.xyz);
  Sheet out;
  out.position = clipOf(scene, pixel, nearness(here.xyz));
  out.normal = facing(grid, own, i, j);
  out.at = at;
  out.runs = s - fans[own].water.x;
  out.reach = here.w;
  out.moves = pixelOf(scene, carried(after, own, at.x, s + next[own].water.x - fans[own].water.x)) -
              pixelOf(scene, carried(before, own, at.x, s + last[own].water.x - fans[own].water.x));
  out.near = nearness(here.xyz);
  return out;
}

struct Painted {
  float4 colour [[color(0)]];
  /// How far it goes in the time of a picture, in pixels, and how much its edge is lit.
  float4 facts [[color(1)]];
};

constant float3 VIEWER = float3(0, -RISE, TILT);

/// Veils of water that lie one over the other. Each has one bright, clear edge and from there grows darker until the
/// next one lies over it. `field` counts them, and `strong` is how light such an edge is.
static float veils(float field, uint seed, float fine, float line, float strong) {
  // In pixels, so that an edge is a brush line wherever the sheet is narrow or wide.
  float steep = max(1e-4, length(float2(dfdx(field), dfdy(field))));
  float which = floor(field), in = field - which;
  float own = chance(uint(int(which) + 512), seed), other = chance(uint(int(which) + 512), seed, 3);
  float before = chance(uint(int(which) + 511), seed);
  float from = in / steep, to = (1 - in) / steep;
  float glow = exp(-in * mix(2.2, 5.5, other)) * mix(0.35, 1.0, own) - 0.30;
  // The last pixel before the edge already belongs half to the next veil.
  float next = exp(0.0) * mix(0.35, 1.0, before) - 0.30;
  float smooth_ = clamp(0.5 - to * 0.7, 0.0, 0.5) + clamp(0.5 - from * 0.7, 0.0, 0.5);
  float body = mix(glow, (glow + next) / 2, smooth_ * 0.6);
  float edge = (1 - smoothstep(line * 0.4, line * 1.3, abs(from - line * 0.4))) * mix(0.1, 1.0, other * other) * strong;
  float shadow = exp(-to / (fine * 2.2)) * 0.28 * own;
  // Where they are too narrow to be seen they melt into one.
  return (body + edge - shadow) * (1 - smoothstep(0.10, 0.36, steep));
}

/// The brushwork on a sheet at a spot of its water: how much lighter or darker than the sheet itself.
static float brushwork(constant Fan& fan, constant Scene& scene, float a, float v, float runs) {
  uint own = uint(fan.water.y) * 23;
  float time = scene.time * 0.35, y = runs / 430;
  // Large veils cross the strands at a slant and end in points. Their edges have small barbs.
  float wander =
      1.10 * noise(float3(a * 2.0, y * 0.7, time), own) + 0.38 * noise(float3(a * 4.5, y * 1.6, time * 1.3), own + 1);
  float barbs = noise(float3(a * 9, runs / 64, time), own + 4);
  a += 0.06 * noise(float2(runs / 330, a * 2.2), own + 21) * smoothstep(0.0, 0.25, a);
  float large = 2.7 * a + wander + 0.03 * barbs, middle = 6.0 * a + 2.2 * wander + 0.05 * barbs;
  float px = scene.scale;
  float crest = smoothstep(0.30, 0.85, v);
  float tone = 0.210 * veils(large, own + 11, 6 * px, 2.0 * px, 0.35 + 0.5 * crest);
  tone += 0.080 * veils(middle, own + 12, 4 * px, 1.4 * px, 0.4 + 0.5 * crest);
  return tone * smoothstep(0.0, 0.10, v);
}

/// Where a sheet is all foam: above 0 in the cap of its crest. Strokes of foam give it its edge.
static float capOf(constant Fan& fan, float time, float a, float v, float runs) {
  uint own = uint(fan.water.y) + 77;
  float loose = 0.07 * noise(float3(a * 5, runs / 170, time * 0.5), own) +
                0.03 * noise(float3(a * 14, runs / 90, time * 0.7), own + 1);
  // On the back of the wave, along its outermost strands, it reaches farther down.
  float back = 0.16 * (1 - smoothstep(0.0, 0.14, a)) - 0.12 * smoothstep(0.2, 0.7, a);
  return v + loose + back - fan.foam.x;
}

fragment Painted sheet_fragment(
    Sheet in [[stage_in]], bool front [[front_facing]], constant Fan& fan [[buffer(0)]],
    constant Scene& scene [[buffer(1)]]) {
  float3 normal = normalize(in.normal);
  bool back = dot(normal, VIEWER) < 0;
  if (back) {
    normal = -normal;
  }
  uint own = uint(fan.water.y);
  float a = in.at.x, v = in.at.y;
  float broad = clouds(float2(a * 4 + 0.001 * in.runs, in.runs / 360), own + 31);
  float work = brushwork(fan, scene, a, v, in.runs);
  float tone = toneOf(fan, normal, back, a, v) + 0.045 * broad + work;
  float hue = fan.looks.x + 0.9 * broad;

  float inside = capOf(fan, scene.time, a, v, in.runs);
  float steep = max(1e-5, length(float2(dfdx(inside), dfdy(inside))));
  float foam = clamp(inside / steep / (3 * scene.scale) + 0.5, 0.0, 1.0) * step(0.001, fan.foam.y);
  tone =
      mix(tone, 0.68 - 0.18 * smoothstep(0.1, 0.8, a) + 0.75 * work + 0.05 * dot(normal, float3(-0.5, 0, 0.86)), foam);
  hue = mix(hue, -0.2, foam);

  float solid = begins(fan, a, v) * fan.water.z * fan.tint.z;
  float3 colour = colourOf(clamp(going(fan, tone), 0.05, 0.97), hue);
  // How bright the rim of the sheet is here.
  float rim = fan.ring.z > 1.5 ? smoothstep(0.55, 0.95, v)
                               : smoothstep(0.30, 0.8, v) * step(0.02, fan.rolls.y) * fan.looks.y * mix(1.0, 0.25, a);
  return {float4(colour, 1) * solid, float4(in.moves, rim, 1) * solid};
}

/// One kind of stroke. Each is a leaf that runs along the strands, clear on the side of the light and lost on the
/// other.
struct Brush {
  float2 lengths;  // least and most, in map units
  float2 widths;
  float2 tones;  // how much lighter or darker than the water below, or how light by itself if it is foam
  float2 strengths;
  float2 spans;  // between which parts of a strand they lie
  float2 sides;  // and on which strands: 0 is the outermost, 1 the innermost
  float split;   // how much the hairs of the brush show
  float lost;    // how soon it is lost on its far side: 0 not at all, 1 at once
  float stray;   // how far it may stray beyond the edge of the sheet, below 0
  float line;    // how light the line is that runs along its clear edge
  float wavy;    // how unsteady its edges are
  uint kind;
  uint foam;
};

struct Stroke {
  float4 position [[position]];
  float2 at;  // along it from 0 to 1, across it from -1 to 1
  float tone;
  float hue;
  float strength;
  float width;  // in pixels
  float2 moves;
  float2 salt;
  float rim;
};

constant int BENDS = 40;
constant float ROUND = 1700;

/// Where a stroke is `s` map units along its strand, from which it strays a little.
static float4 onStroke(
    device const float4* grid, constant Fan& fan, constant Brush& brush, int own, uint which, uint life, float a,
    float middle, float s, thread float& v, thread float& strand) {
  float slant =
      0.00042 * noise(float2(a * 3.0, middle / 260), life % 13 + 90) + 0.00022 * (chance(which, life, 13) * 2 - 1);
  // Neighbours meander together, or the water would look combed.
  uint own_ = uint(fan.water.y) * 7 + 911;
  float runs = s - fan.water.x * 0.55;
  float meanders =
      0.085 * noise(float2(runs / 330, a * 2.2), own_) + 0.040 * noise(float2(runs / 150, a * 4.5), own_ + 1);
  // On a wide wall that is not as large a share of it.
  float broad = distance(pointAt(grid, own, 0.1, 0.35).xyz, pointAt(grid, own, 0.9, 0.35).xyz) / 0.8;
  float shares = min(1.0, 520 / max(broad, 1.0));
  strand = a + shares * (slant * (s - middle) + 0.025 * noise(float2(s / 210, which * 0.37), life) +
                         meanders * smoothstep(0.0, 0.25, a) * smoothstep(0.0, 0.25, 1 - a));
  v = clamp(s / pointAt(grid, own, clamp(strand, 0.0, 1.0), 0).w, 0.0, 1.0);
  // Beyond the crest none strays.
  float stray = mix(brush.stray, 0.004, smoothstep(0.45, 0.70, v));
  strand = clamp(strand, stray, 1 - stray);
  return pointAt(grid, own, strand, v);
}

/// One end of a stroke across its way, in pixels.
struct Edge {
  float2 place;
  float across;  // where that is, from -1 at its clear edge to 1 at the other. It is less where there is a dark gap
  float half_;   // half the width of the stroke, never less than about a pixel
  float weaker;  // how much weaker it is instead, if it is thinner
  float near;
};

/// A ribbon lies on the sheet: its edges are strands too, so it bends with the water and gets narrow towards the crest.
/// `share` is half its width as a share of the strands, and `side` below 0 for its clear edge.
static Edge ribbonAt(
    device const float4* grid, constant Scene& scene, constant Brush& brush, int own, uint which, uint life,
    float strand, float v, float q, float length_, float share, float side) {
  float2 swings;
  for (int k = 0; k < 2; k++) {
    swings[k] = noise(float2(q * length_ / 150 + which * 3.1, k * 7.3), life) +
                0.5 * noise(float2(q * length_ / 60 + which * 1.7, k * 7.3), life + 1);
  }
  float2 edges = clamp(strand + float2(-1, 1) * share * (1 + brush.wavy * swings), 0.0, 1.0);
  float3 clear = pointAt(grid, own, edges.x, v).xyz, lost = pointAt(grid, own, edges.y, v).xyz;
  float2 one = pixelOf(scene, clear), other = pixelOf(scene, lost), way = one - other;
  float wide = length(way), half_ = max(wide / 2, 0.55), weaker = min(1.0, wide / 2 / 0.55);
  way = wide > 1e-3 ? way / wide : float2(0);
  // Beyond its clear edge there is room for the dark gap.
  float gap = 3.0 * scene.scale;
  return side < 0 ? Edge{one + way * gap, -1 - gap / half_, half_, weaker, nearness(clear)}
                  : Edge{other, 1.0, half_, weaker, nearness(lost)};
}

/// A thin line lies flat in the picture. What is seen from the side is narrower.
static Edge lineAt(
    device const float4* grid, constant Scene& scene, int own, float4 here, float2 along, float strand, float v,
    float wide, float side) {
  float2 pixel = pixelOf(scene, here.xyz), across = float2(-along.y, along.x);
  float3 beside = pointAt(grid, own, strand + 0.02, v).xyz - pointAt(grid, own, strand - 0.02, v).xyz;
  float2 flat = pixelOf(scene, here.xyz + beside) - pixel;
  float shows = clamp(abs(dot(flat, across)) / max(1e-3, length(beside) * scene.scale), 0.22, 1.0);
  float half_ = wide / 2 * scene.scale * shows, weaker = min(1.0, half_ / 0.55);
  half_ = max(half_, 0.55);
  return {pixel + across * side * half_, dot(flat, across) > 0 ? side : -side, half_, weaker, nearness(here.xyz)};
}

vertex Stroke stroke_vertex(
    uint id [[vertex_id]], uint which [[instance_id]], device const float4* grid [[buffer(0)]],
    device const float4* before [[buffer(1)]], device const float4* after [[buffer(2)]],
    constant Fan* fans [[buffer(3)]], constant Fan* last [[buffer(4)]], constant Fan* next [[buffer(5)]],
    constant Scene& scene [[buffer(6)]], constant Brush& brush [[buffer(7)]], constant uint& own [[buffer(8)]]) {
  constant Fan& fan = fans[own];
  uint seed = uint(fan.water.y) * 131 + brush.kind * 17 + 7;
  // The strokes are carried round and round: one that has run off the crest begins anew at the foot as another one.
  float speed = 0.86 + 0.28 * chance(which, seed, 1);
  float way = chance(which, seed, 2) + fan.water.x * speed / ROUND;
  uint life = seed + uint(int(floor(way)) + 64) * 977;
  float middle = fract(way) * ROUND - 200;
  float a = mix(brush.sides.x, brush.sides.y, chance(which, life, 3)), r = chance(which, life, 4),
        w = chance(which, life, 5);
  // On a wall, which is seen from farther away, they are narrower.
  float length_ = mix(brush.lengths.x, brush.lengths.y, r),
        width = mix(brush.widths.x, brush.widths.y, w * w) * (fan.ring.z > 1.5 ? 0.62 : 1.0);
  float q = float(id / 2) / BENDS, side = (id & 1) ? 1 : -1;

  float v, strand, v0, a0, v1, a1;
  float4 here = onStroke(grid, fan, brush, own, which, life, a, middle, middle + (q - 0.5) * length_, v, strand);
  float4 behind =
      onStroke(grid, fan, brush, own, which, life, a, middle, middle + (q - 0.6 / BENDS - 0.5) * length_, v0, a0);
  float4 ahead =
      onStroke(grid, fan, brush, own, which, life, a, middle, middle + (q + 0.6 / BENDS - 0.5) * length_, v1, a1);
  float2 along = pixelOf(scene, ahead.xyz) - pixelOf(scene, behind.xyz);
  float runs = length(along);
  along = runs > 1e-3 ? along / runs : float2(1, 0);

  // When there are to be fewer strokes, one after the other grows thin.
  float left = smoothstep(0.0, 0.22, fan.tint.w * 1.22 - chance(which, life, 14));
  // Short strands take small strokes only, or these would lie there like shards.
  float fits = min(1.0, pointAt(grid, own, clamp(strand, 0.0, 1.0), 0).w / 460);
  Edge edge;
  if (brush.line > 0) {
    float taper = pow(clamp(sin(PI * pow(q, 0.8)), 0.0, 1.0), 0.8);
    float broad = max(80.0, distance(pointAt(grid, own, 0.1, 0.35).xyz, pointAt(grid, own, 0.9, 0.35).xyz) / 0.8);
    // On a narrow swell they are narrow too, or it would be a board.
    width = min(width, 0.30 * broad);
    edge = ribbonAt(
        grid, scene, brush, own, which, life, strand, v, q, length_, width / 2 * taper * left * fits * fits / broad,
        side);
  } else {
    float taper = pow(clamp(sin(PI * pow(q, 0.72)), 0.0, 1.0), 1.15) *
                  (1 + 0.22 * noise(float2(q * 5 + which * 3.1, side), life));
    edge = lineAt(grid, scene, own, here, along, strand, v, width * taper * left * fits * fits, side);
  }

  int i = clamp(int(strand * (ACROSS - 1) + 0.5), 0, ACROSS - 1), j = clamp(int(v * (ALONG - 1) + 0.5), 0, ALONG - 1);
  float3 normal = facing(grid, own, i, j);
  bool back = dot(normal, VIEWER) < 0;
  if (back) {
    normal = -normal;
  }

  Stroke out;
  float t = chance(which, life, 6), k = chance(which, life, 7);
  out.at = float2(q, edge.across);
  out.position = clipOf(scene, edge.place, edge.near + 7 + 2 * chance(which, life, 9));
  // Light and dark ribbons lie together in bands, or none of them would tell.
  float bands = noise(float2(strand * 4.2, (v * here.w - fan.water.x) / 620), uint(fan.water.y) + 611);
  float base = brush.foam ? 0.0 : toneOf(fan, normal, back, strand, v) + 0.10 * bands;
  out.tone = going(
      fan, base + mix(brush.tones.x, brush.tones.y, t) - (brush.foam ? 0.20 * smoothstep(0.08, 0.7, strand) : 0.0));
  out.hue = fan.looks.x + (chance(which, life, 8) * 2 - 1) * 1.1;
  float there = smoothstep(brush.spans.x - 0.08, brush.spans.x + 0.10, v) *
                (1 - smoothstep(brush.spans.y - 0.05, brush.spans.y, v));
  // At its very ends a strand gives none of them.
  there *= begins(fan, strand, v) * step(v, 0.9995);
  // Foam is thickest at the crest and along the outermost strands.
  if (brush.foam) {
    float thin = v - fan.foam.x + 0.10 + 0.22 * (1 - smoothstep(0.0, 0.3, strand)) -
                 0.12 * smoothstep(0.2, 0.7, strand) - 0.30 * chance(which, life, 12);
    there *= step(0.001, fan.foam.y) * smoothstep(-0.02, 0.05, thin);
  }
  // What is left of a ribbon that thins out is not its line alone.
  out.strength = mix(brush.strengths.x, brush.strengths.y, k) * there * edge.weaker * step(0.001, left) * fan.water.z *
                 (brush.line > 0 ? smoothstep(0.0, 0.6, left) : 1.0) * smoothstep(0.0, 0.30, fan.tint.w);
  out.width = edge.half_ * 2;
  float s = v * here.w;
  out.moves = pixelOf(scene, carried(after, own, strand, s + (next[own].water.x - fan.water.x) * speed)) -
              pixelOf(scene, carried(before, own, strand, s + (last[own].water.x - fan.water.x) * speed));
  out.salt = float2(chance(which, life, 10), chance(which, life, 11)) * 60;
  out.rim = smoothstep(0.30, 0.8, v) * step(0.02, fan.rolls.y) * fan.looks.y * mix(1.0, 0.25, clamp(strand, 0.0, 1.0));
  return out;
}

fragment Painted
stroke_fragment(Stroke in [[stage_in]], constant Brush& brush [[buffer(0)]], constant Scene& scene [[buffer(1)]]) {
  float x = in.at.y, q = in.at.x;
  float soft = 1.1 / max(1.1, in.width / 2);
  float edge = 1 - smoothstep(1 - soft, 1.0, abs(x));
  // From its clear side, at -1, it is lost towards the other.
  float lost = mix(1.0, 1 - smoothstep(1 - 1.9 * brush.lost, 1.0, x), step(0.01, brush.lost));
  // The hairs of the brush part where the stroke runs out.
  float hairs = noise(float2(x * in.width * 0.14 + in.salt.x, q * 2.4 + in.salt.y), 5);
  float dry = smoothstep(-0.25, 0.35, hairs + 1.25 - brush.split * (0.30 + 1.6 * q));
  float body = in.strength * edge * lost * dry;
  float rim = 1 - smoothstep(0.0, 3.2, (x + 1) * in.width / 2);
  float tone = in.tone - 0.030 * x + 0.012 * hairs + 0.05 * rim * step(0.01, brush.lost);
  if (brush.line > 0) {
    // Pixels from its clear edge: a light line of unlike strength, and beyond it a dark gap.
    float off = (x + 1) * in.width / 2, scale = scene.scale;
    float press = 0.55 + 0.45 * noise(float2(q * 6 + in.salt.x, in.salt.y), 9);
    float ends = smoothstep(0.0, 0.12, q) * smoothstep(1.0, 0.86, q);
    float line = (1 - smoothstep(0.9 * scale, 2.3 * scale, abs(off - 1.0 * scale))) * ends * press;
    tone += brush.line * line * (0.16 + 0.26 * in.rim);
    body = max(body, in.strength * line * smoothstep(-0.6, 0.6, off));
    if (off < 0) {
      tone = in.tone - 0.17;
      body = 0.5 * in.strength * exp(off / (1.1 * scale)) * ends * press;
    }
  }
  float hue = brush.foam ? in.hue * 0.3 - 0.2 : in.hue;
  return {float4(colourOf(clamp(tone, 0.05, 0.97), hue), 1) * body, float4(in.moves, in.rim, 1) * body};
}
