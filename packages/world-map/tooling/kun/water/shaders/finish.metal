// Lays wave over wave, and in the end makes the picture.

/// Softens in one direction. What is not foam counts as nothing.
kernel void soften(
    texture2d<float, access::read> from [[texture(0)]], texture2d<float, access::write> to [[texture(1)]],
    constant float2& way [[buffer(0)]], constant float& sigma [[buffer(1)]], constant uint2& corner [[buffer(2)]],
    uint2 id [[thread_position_in_grid]], uint2 size [[threads_per_grid]]) {
  int2 at = int2(id + corner), least = int2(corner), most = int2(corner + size) - 1;
  int reach = int(ceil(sigma * 2.6));
  float4 sum = 0;
  float weights = 0;
  for (int k = -reach; k <= reach; k++) {
    float weight = exp(-0.5 * float(k * k) / (sigma * sigma));
    float4 value = from.read(uint2(clamp(at + int2(way) * k, least, most)));
    sum += weight * float4(value.xyz, 1);
    weights += weight;
  }
  to.write(sum / weights, uint2(at));
}

/// Lays a wave with its foam over what is already in the picture.
kernel void lay(
    texture2d<float, access::read_write> picture [[texture(0)]],
    texture2d<float, access::read_write> facts [[texture(1)]], texture2d<float, access::read> sheet [[texture(2)]],
    texture2d<float, access::read> moves [[texture(3)]], texture2d<float, access::read> foam [[texture(4)]],
    texture2d<float, access::read> foamFacts [[texture(5)]], texture2d<float, access::read> fine [[texture(6)]],
    texture2d<float, access::read> broad [[texture(7)]], texture2d<float, access::read> shade [[texture(8)]],
    depth2d<float, access::read> depth [[texture(9)]], texture2d<float, access::read> coast [[texture(10)]],
    constant Fan& fan [[buffer(0)]], constant Scene& scene [[buffer(1)]], constant uint2& corner [[buffer(2)]],
    constant float& near [[buffer(3)]], constant float& reach [[buffer(4)]], uint2 id [[thread_position_in_grid]]) {
  uint2 at = id + corner;
  float4 under = picture.read(at), known = facts.read(at);

  // A dark breath of ink sets a wave off from what is behind it. It is blue, or light water would look dirty in it.
  float around = shade.read(at).z;
  under.rgb = mix(under.rgb, colourOf(0.115, 0) * under.a, 0.46 * smoothstep(0.02, 0.75, around));

  float4 body = sheet.read(at), way = moves.read(at);
  // Beyond the edge of a sheet its strokes are as near as its strands are.
  float deep = depth.read(at), far_ = deep < 1 ? (0.5 - deep) * 8000 : reach;
  float open = seenBefore(coast, scene, at, far_);
  body *= open;
  way *= open;
  // The edges of a sheet catch the light, also where it is seen before itself.
  if (body.a > 0.02) {
    float here = deep, rim = 0;
    float reach = 1.5 * scene.scale;
    for (int k = 0; k < 12; k++) {
      float angle = k * PI / 6;
      for (int ring = 1; ring <= 2; ring++) {
        uint2 spot =
            uint2(clamp(float2(at) + float2(cos(angle), sin(angle)) * reach * ring / 1.5, float2(0), scene.size - 1));
        if (depth.read(spot) - here > 14.0 / 8000) {
          rim += ring == 1 ? 0.10 : 0.055;
        }
      }
    }
    float strong = way.z / max(way.w, 1e-3);
    float3 light = colourOf(0.86, fan.looks.x * 0.3);
    body.rgb = mix(body.rgb, light * body.a, min(1.0, rim * 1.25) * strong * 0.9);
  }
  under = body + under * (1 - body.a);
  known = float4(way.xy, near * way.w, way.w) + known * (1 - way.w);

  float4 soft = fine.read(at), wide = broad.read(at);
  float there = soft.z;
  if (there > 0.02) {
    float cover = smoothstep(0.40, 0.60, there);
    // Well within the sheet its own foam is seen.
    float4 mine = foam.read(at);
    bool isSheet = mine.z > 0.5 && mine.w < 1.5;
    float line = smoothstep(0.10, 0.42, there) * (1 - cover) * (1 - body.a) * open;
    under.rgb = mix(under.rgb, float3(0.030, 0.120, 0.215) * under.a, line * 0.30 * under.a);

    // Foam is cream, brightest at its rim. What the brush left within it was told with it.
    float4 told = foamFacts.read(at);
    float inner = smoothstep(0.62, 0.97, there), deep_ = smoothstep(0.55, 0.98, wide.z);
    float water = 0.67 + 1.1 * ((mine.z > 0.5 && !isSheet ? told.z : 0.84) - 0.84) + 0.07 * deep_;
    float tone = mix(0.95, water, inner);

    // A thin line parts one head of foam from the next.
    float4 own = foam.read(at);
    float parts = 0;
    if (own.z > 0.5) {
      for (int k = 0; k < 8; k++) {
        const int2 beside[8] = {int2(1, 0), int2(-1, 0), int2(0, 1),  int2(0, -1),
                                int2(1, 1), int2(-1, 1), int2(1, -1), int2(-1, -1)};
        uint2 spot = uint2(clamp(int2(at) + beside[k], int2(0), int2(scene.size) - 1));
        float4 other = foam.read(spot);
        if (other.z > 0.5 && abs(other.w - own.w) > 0.5 && foamFacts.read(spot).w > foamFacts.read(at).w + 1.5) {
          parts += k < 4 ? 0.22 : 0.10;
        }
      }
    }
    tone += 0.24 * min(1.0, parts);
    float3 colour = colourOf(tone, fan.looks.x * 0.4 - 0.1);
    if (isSheet) {
      cover = 0;
    } else if (mine.z < 0.5) {
      cover *= 1 - body.a;
    }
    cover *= seenBefore(coast, scene, at, mine.z > 0.5 ? told.w : reach);
    under = float4(mix(under.rgb, colour, cover), max(under.a, cover));
    float4 goes = foamFacts.read(at);
    if (own.z > 0.5) {
      known = mix(known, float4(goes.xy, near, 1), cover);
    } else {
      known = mix(known, float4(known.xy, near, 1), cover);
    }
  }
  picture.write(under, at);
  facts.write(known, at);
}

/// All of a wave, for its shadow.
kernel void outline(
    texture2d<float, access::read> sheet [[texture(0)]], texture2d<float, access::read> foam [[texture(1)]],
    texture2d<float, access::write> out [[texture(2)]], constant uint2& corner [[buffer(0)]],
    uint2 id [[thread_position_in_grid]]) {
  uint2 at = id + corner;
  out.write(float4(0, 0, max(sheet.read(at).a, foam.read(at).z), 1), at);
}

/// Puts the picture on the plain sea, on as many pixels as are wanted.
kernel void show(
    texture2d<float, access::read> picture [[texture(0)]], texture2d<float, access::read> facts [[texture(1)]],
    device float4* colours [[buffer(0)]], device float4* told [[buffer(1)]], constant uint2& size [[buffer(2)]],
    constant uint& finer [[buffer(3)]], uint2 id [[thread_position_in_grid]]) {
  float4 sum = 0, known = 0;
  for (uint y = 0; y < finer; y++) {
    for (uint x = 0; x < finer; x++) {
      uint2 at = id * finer + uint2(x, y);
      sum += picture.read(at);
      known += facts.read(at);
    }
  }
  float many = finer * finer;
  colours[id.y * size.x + id.x] = sum / many;
  told[id.y * size.x + id.x] = known / many;
}
