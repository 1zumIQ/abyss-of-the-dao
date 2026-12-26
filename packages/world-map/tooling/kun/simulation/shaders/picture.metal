// The picture, seen as the map is seen: from the south, 30.7 degrees above the water, without perspective. What lies
// before the Kun and what lies behind it are two pictures.

/** Towards the viewer. Depths are counted along it from the plane through the Kun that faces the viewer. */
constant float3 VIEW = float3(0., TILT, RISE);

/** `View` in Layout.swift has the same fields in the same order. */
struct View {
  /** Pixels, and how many times each side of one is sampled. */
  int2 size;
  int samples;
  /** Pixels a map unit, and map units a cell. */
  float scale;
  /** What lies in the middle of the picture, to the east and up, in map units from the middle of the tank. */
  float2 middle;
  float cell;
  /** Seconds after the press, and seconds after which a particle notes anew where it is. */
  float time;
  float renewal;
  /** Seconds for which a picture is exposed. */
  float shutter;
  /** How torn the water is, from 0 to 1, and how full the cells around a lump are when it is more than a few drops. */
  float torn;
  float lump;
  /** Beside the Kun even low water hides the map, from 0 to 1. */
  float hides;
  /** Where the burst has opened the sea: its middle in map units from the middle of the tank, east and towards the
   * viewer, how far it has come, how soft its edge is, and how much of it is left. */
  float burstReach;
  float2 burst;
  float burstEdge;
  float burstLeft;
  /** Waves die away between these two distances from the burst. On the far side they do so this many times sooner. */
  float ringFrom;
  float ringTo;
  float ringBeyond;
};

/** How the water looks. `Look` in Layout.swift has the same fields in the same order. */
struct Look {
  float3 light;
  float3 deep;
  float3 middle;
  float3 glow;
  float3 shade;
  float3 foam;
  float3 sky;
  float3 calm;
  float murk;
  float glowDepth;
  float mist;
  float drops;
  float swarm;
  float shine;
  float dim;
  float lit;
  float tornLight;
  float crestFades;
  float veilShadow;
  float waterShadow;
  float veilDensity;
  float veilEven;
  float veilApart;
  float veilBundles;
  float veilLines;
  float veilContrast;
};

inline float meanOf(float3 v) {
  return (v.x + v.y + v.z) / 3.;
}
constant float3 LUMA = float3(.30, .59, .11);

// ---- What the water carries, and how foam lies on it

struct Matter {
  /** Where the water came from, by both anchors, in map units. */
  float3 originA;
  float3 originB;
  float air;
};

/** Foam as threads that hang together like lace: few and thin where there is little of it, closed where there is much.
 */
inline float laceAt(float3 origin, float much, texture3d<float> cells, texture3d<float> clouds) {
  float3 wide = clouds.sample(tiled, origin / 640.).xyz - .5, fine = clouds.sample(tiled, origin / 190. + .31).xyz - .5;
  float3 p = origin + wide * 120. + fine * 34.;
  float patches = clouds.sample(tiled, origin / 420. + .63).w;
  float c = much * (.45 + 1.1 * patches), denser = c * sqrt(c);
  float a = cells.sample(tiled, p / (12. * 96.)).y, b = cells.sample(tiled, p / (12. * 38.) + .37).y;
  float d = cells.sample(tiled, (p + fine * 10.) / (12. * 15.) + .71).y;
  // Wide meshes first. As there is more of it finer ones fill them, and at last all is closed.
  float wideMesh = 1. - smoothstep(0., .035 + .62 * denser, a), mesh = 1. - smoothstep(0., .03 + .66 * denser, b);
  float fineMesh = 1. - smoothstep(0., .04 + .80 * denser, d);
  float foam =
      max(wideMesh * smoothstep(.015, .10, c),
          max(mesh * smoothstep(.07, .34, c) * .85, fineMesh * smoothstep(.20, .70, c) * .74));
  foam *= .58 + .60 * fineMesh * smoothstep(.08, .5, c) + .30 * smoothstep(.45, 1., c);
  return clamp(mix(foam, 1., smoothstep(.80, 1.40, c) * .92), 0., 1.);
}
/** Torn water as threads: soft bundles, and fine bright lines in them. */
inline float2 strandsAt(float3 origin, float much, texture3d<float> clouds) {
  float3 a = clouds.sample(tiled, origin / 260.).xyz, b = clouds.sample(tiled, origin / 92. + .3).xyz;
  float3 c = clouds.sample(tiled, origin / 36. + .6).xyz, d = clouds.sample(tiled, origin / 15. + .1).xyz;
  float bundle = smoothstep(.40, .66, .46 * a.x + .32 * b.y + .22 * c.z + .10 * min(much, 1.));
  float line =
      max(1. - smoothstep(0., .040, abs(b.x + .20 * (d.x - .5) - .5)),
          max(.85 * (1. - smoothstep(0., .045, abs(c.y + .18 * (d.y - .5) - .5))),
              .55 * (1. - smoothstep(0., .06, abs(d.z - .5)))));
  return float2(bundle, line * (.25 + .75 * bundle));
}

// ---- The fields, each read at a spot of the tank

struct Fields {
  texture3d<float> level, matterA, matterB, cells, clouds, mist, light, ground, veil, motion;
  texture2d<float> lively;
  float3 size;
  float rest;
  float cell;
  /** How much of the first anchor shows. It is none at the moment at which that is renewed. */
  float shareA;

  float levelAt(float3 p) const { return level.sample(smoothly, p / size).x; }
  float groundAt(float3 p) const { return ground.sample(smoothly, p / size).x; }
  /** From the sun or moon straight, from it through mist, and from the whole sky. */
  float3 lightAt(float3 p) const { return light.sample(smoothly, p / size).xyz; }
  /** The way out of the water, as far as the level tells it over so many cells. */
  float3 slopeAt(float3 p, float over) const {
    float3 slope;
    for (int a = 0; a < 3; a++) slope[a] = levelAt(p + over * float3(AXES[a])) - levelAt(p - over * float3(AXES[a]));
    return normalize(slope + 1e-5);
  }
  /** Above 0 on a crest, below it in a hollow. */
  float bulgeAt(float3 p, float over) const {
    float sum = -6. * levelAt(p);
    for (int a = 0; a < 3; a++) sum += levelAt(p + over * float3(AXES[a])) + levelAt(p - over * float3(AXES[a]));
    return sum / (over * over);
  }
  Matter matterAt(float3 p) const {
    float4 a = matterA.sample(smoothly, p / size), b = matterB.sample(smoothly, p / size);
    float weight = max(b.w, 1e-3);
    return {a.xyz / weight * cell, b.xyz / weight * cell, a.w / weight};
  }
  float laceOn(Matter m, float much) const {
    return mix(laceAt(m.originB, much, cells, clouds), laceAt(m.originA, much, cells, clouds), shareA);
  }
  float2 strandsOn(Matter m, float much) const {
    return mix(strandsAt(m.originB, much, clouds), strandsAt(m.originA, much, clouds), shareA);
  }
  float3 roughnessOn(Matter m) const {
    auto cloud = [&](float wide, float from) {
      float3 a = clouds.sample(tiled, m.originA / wide + from).xyz,
             b = clouds.sample(tiled, m.originB / wide + from).xyz;
      return mix(b, a, shareA) - .5;
    };
    return cloud(170., 0.) + .7 * cloud(58., .4);
  }
  /** Where a line of sight to something below the surface enters the sea. */
  float2 mouthOf(float3 p) const { return p.xz + float2(0., max(0., rest - p.y) * RISE / TILT); }
  float toWall(float2 spot) const {
    float2 distance = min(spot, size.xz - spot) * cell;
    return min(distance.x, distance.y);
  }
};

/** How much is left of the waves at a distance from the burst: in a ring, and not at the walls of the tank. On the far
 * side less, for there the sea that sank after the splash ends in a step. */
inline float ringedAt(float2 spot, thread const Fields& fields, constant View& view) {
  float2 from = (spot - .5 * fields.size.xz) * view.cell - view.burst;
  if (from.y < 0.) from.y *= view.ringBeyond;
  return 1. - smoothstep(view.ringFrom, view.ringTo, length(from));
}

/** How far the light is kept off a spot by what stands before it, and how much of it comes through the water there. */
struct Shine {
  float shadow;
  float glow;
};
inline Shine shineAt(float3 p, float3 normal, float jitter, thread const Fields& fields, constant Look& look) {
  auto inside = [&](float3 q) { return all(q >= 0.) && all(q <= fields.size); };
  float shadow = 1., far = 1.1 * jitter;
  for (int k = 0; k < 15; k++, far *= 1.30) {
    float3 q = p + normal * .6 + look.light * far;
    if (!inside(q)) break;
    shadow = min(shadow, .5 + .5 * fields.levelAt(q) / (.12 * far + .4));
  }
  float thick = 0., stride = .7;
  far = .5 * jitter;
  for (int k = 0; k < 16; k++, stride *= 1.16) {
    float3 q = p - normal * .7 + look.light * far;
    if (!inside(q)) break;
    thick += stride * smoothstep(.25, -.35, fields.levelAt(q));
    far += stride;
  }
  return {clamp(shadow, 0., 1.), exp(-thick * fields.cell / look.glowDepth)};
}

/** How much light comes to each part of the air: from the light through all that stands before it, the same through
 * mist alone, and from above. On a grid of half as many cells. */
kernel void findLight(
    constant Tank& tank, constant View& view, constant Look& look, texture3d<float> level, texture3d<float> mist,
    texture3d<float> veil, texture3d<float, access::write> out, uint3 g [[thread_position_in_grid]]) {
  float3 size = float3(tank.cells), p = (float3(g) + .5) * 2.;
  auto densityAt = [&](float3 q) {
    if (any(q < 0.) || any(q > size)) return 0.f;
    q /= size;
    return mist.sample(smoothly, q).x * look.mist * .0028f + veil.sample(smoothly, q).x * look.veilShadow +
           smoothstep(.3f, -.5f, level.sample(smoothly, q).x) * look.waterShadow;
  };
  float toLight = 0., toSky = 0., far = 1., stride = 1.5;
  for (int k = 0; k < 20; k++, stride *= 1.17) {
    toLight += densityAt(p + look.light * far) * stride * view.cell;
    toSky += densityAt(p + float3(0., far, 0.)) * stride * view.cell;
    far += stride;
  }
  out.write(float4(exp(-toLight), exp(-toLight * .3), exp(-toSky * .6), 1.), g);
}

// ---- A line of sight

/** What a line of sight has seen on one side of the Kun. */
struct Layer {
  float3 colour = 0.;
  /** How much still comes through from behind. */
  float3 through = 1.;
  float cover = 0.;
  /** What had been seen before the first water. */
  float4 beforeWater = 0.;
  float4 painted() const { return float4(colour, cover); }
  /** Something that shines and lets only so much through, seen by a share. Gives how much it covers. */
  float lay(float3 shines, float3 lets, float share) {
    float was = meanOf(through);
    colour += share * through * shines;
    through *= lets;
    float covers = share * (was - meanOf(through));
    cover += covers;
    return covers;
  }
};

/** Low water is no more than its difference to the calm sea of the map, for the map has mist over it at some zooms and
 * none at others: of what it covers the calm sea is taken away again, and the rest is added. `calm` says for how much
 * of it that holds. What is darker than the calm sea still covers it, and so does all that lies over ice. */
inline float4 lessCalmSea(float4 painted, float4 before, float calm, float ice, constant Look& look) {
  float4 water = painted - before;
  float3 differs = water.xyz - water.w * look.calm * calm;
  float covers = water.w * (1. - calm * (1. - ice));
  float darker = clamp(dot(max(-differs, 0.), LUMA) / dot(look.calm, LUMA), 0., .85);
  return before + float4(max(differs, 0.), covers + (1. - covers) * darker);
}

kernel void paintSea(
    device float4* front, device float4* back, device float4* moves, device float* stops, device const float* body,
    device const float* coast, device const float* ice, constant Tank& tank, constant View& view, constant Look& look,
    texture3d<float> level, texture3d<float> matterA, texture3d<float> matterB, texture3d<float> cells,
    texture3d<float> clouds, texture3d<float> mist, texture3d<float> light, texture3d<float> ground,
    texture2d<float> lively, texture3d<float> veil, texture3d<float> motion, uint2 g [[thread_position_in_grid]]) {
  int pixel = int(g.x) + view.size.x * int(g.y);
  float3 size = float3(tank.cells);
  float turn = fract(view.time / view.renewal);
  Fields fields = {level,  matterA, matterB,   cells,     clouds,
                   mist,   light,   ground,    veil,      motion,
                   lively, size,    tank.rest, view.cell, 1.f - abs(2.f * turn - 1.f)};
  float land = coast[pixel], fish = body[pixel];
  bool dry = !isNothing(land), hasFish = !isNothing(fish);
  float hides = hasFish ? view.hides : 0.;

  // For how much of what is seen here the map's own calm sea counts: for low water, but not where the burst has torn
  // it.
  auto calmAt = [&](float3 p) {
    if (dry) return 0.f;
    float from = length((fields.mouthOf(p) - .5 * size.xz) * view.cell - view.burst);
    float torn = smoothstep(0., view.burstEdge, view.burstReach - from) * view.burstLeft;
    return (1. - torn) * (1. - smoothstep(10., 95., (p.y - tank.rest) * view.cell));
  };

  float4 frontSum = 0., backSum = 0.;
  float3 frontMoves = 0., backMoves = 0.;
  // Where something stands in the way of the drops that are painted later, and how much comes through behind it.
  float4 stopDepth = NOTHING, stopLets = 1.;
  int samples = view.samples * view.samples;
  for (int s = 0; s < samples; s++) {
    uint seed = hash(pixel * 13 + s * 7919);
    float2 within = (float2(s % view.samples, s / view.samples) + float2(random(seed), random(seed))) / view.samples;
    float2 spot =
        (view.middle + float2(1., -1.) * (float2(g) + within - .5 * float2(view.size)) / view.scale) / view.cell;
    float3 foot = float3(spot.x + .5 * size.x, spot.y * RISE + tank.rest, tank.middle - spot.y * TILT);
    if (foot.x < .5 || foot.x > size.x - .5) continue;
    auto at = [&](float depth) { return foot + depth * VIEW; };
    float depth = min((min(float(tank.rows) + 1., size.y) - foot.y) / TILT, (size.z - 1. - foot.z) / RISE);
    float end = max(max((1. - foot.y) / TILT, (1. - foot.z) / RISE), land);
    // The line may begin in the water behind the near wall. That is no surface.
    for (int k = 0; k < 14 && fields.levelAt(at(depth)) < 0.; k++) depth -= .7;
    if (fields.levelAt(at(depth)) < 0.) continue;

    float plane = hasFish ? fish : (tank.middle - foot.z) / RISE;
    Layer layer, near;
    bool passed = false, stranded = false;
    float live = 1., calm = -1., lastLevel = 2., patternDepth = 1e9;
    float2 pattern = 0.;
    int stopCount = 0;
    auto passPlane = [&]() {
      passed = true;
      near = layer;
      if (calm < 0.) near.beforeWater = near.painted();
      layer = Layer();
    };
    auto meetWater = [&](float3 p) {
      if (calm >= 0.) return;
      calm = calmAt(p);
      layer.beforeWater = layer.painted();
    };
    auto noteMotion = [&](float3 p, float weight) {
      float4 m = motion.sample(smoothly, p / size);
      float3 v = m.xyz / max(m.w, .02) * view.cell;
      float3 way = float3(float2(v.x, v.y * RISE - v.z * TILT) * weight, weight);
      if (passed) backMoves += way;
      else frontMoves += way;
    };
    auto noteStop = [&](float where, float lets) {
      if (s > 0 || stopCount == 4) return;
      stopDepth[stopCount] = where;
      stopLets[stopCount++] = lets * (passed ? meanOf(near.through) : 1.);
    };
    // A bubble near the surface has a roof of water and ends soon. As an opening it would look like a ball of glass.
    // Gives how far it is through it, or nothing where the way is open.
    auto bubbleAt = [&](float where) {
      float3 p = at(where - .8);
      if (p.y > tank.rest + 14.) return 0.f;
      bool roof = false;
      for (float up = .4; up <= 10. && !roof; up += .4) roof = fields.levelAt(p + float3(0., up, 0.)) < .12;
      if (!roof) return 0.f;
      for (float far = 1.; far <= 11.; far += 1.)
        if (fields.levelAt(at(where - far)) < 0.) return far;
      return 0.f;
    };

    for (int i = 0; i < 900 && depth > end; i++) {
      float3 p = at(depth);
      float here = fields.levelAt(p);
      // Under the surface where the tank has land: an inlet too narrow for the grid. The map shows its own water there.
      if (p.y < tank.rest + .6 && fields.groundAt(p) < .35) {
        stranded = true;
        break;
      }
      if (!passed && depth <= plane) passPlane();

      if (here < 0.) {
        // Into the water: the very place of the surface, and how it lies.
        float outside = depth + clamp(lastLevel * .9, .35, 1.6);
        for (int k = 0; k < 5; k++) {
          float half_ = .5 * (outside + depth);
          if (fields.levelAt(at(half_)) < 0.) depth = half_;
          else outside = half_;
        }
        p = at(depth);
        float high = (p.y - tank.rest) * view.cell, wall = fields.groundAt(p);
        if (high > 12. && wall < 1.8) {
          // The land in the tank is a cliff without end, to which water clings in a film. It is none if a little
          // farther from the cliff there is air again.
          float3 e = float3(1., 0., 0.);
          float3 off = float3(
              fields.groundAt(p + e.xyy) - fields.groundAt(p - e.xyy), 0.,
              fields.groundAt(p + e.yyx) - fields.groundAt(p - e.yyx));
          if (fields.levelAt(p + normalize(off + 1e-5) * 2.5) > 0.) {
            depth -= 1.;
            lastLevel = 1.;
            continue;
          }
        }
        float3 normal = fields.slopeAt(p, .8), broadNormal = fields.slopeAt(p, 3.4);
        float crest = smoothstep(.09, .40, fields.bulgeAt(p, 3.4));
        Matter matter = fields.matterAt(p - normal * .4);

        // How much of it is painted: the calm sea is no picture at all, for the map has its own.
        float2 mouth = fields.mouthOf(p);
        float swell = max(lively.sample(smoothly, p.xz / size.xz).x, lively.sample(smoothly, mouth / size.xz).x);
        float lives = max(smoothstep(.10, .62, swell), smoothstep(26., 70., high));
        lives = max(lives, smoothstep(.2, .7, matter.air));
        float2 edge = mix(min(p.xz, size.xz - p.xz), min(mouth, size.xz - mouth), smoothstep(90., 170., -high));
        float toWall = min(edge.x, edge.y) * view.cell;
        lives *= smoothstep(20., mix(480., 220., smoothstep(40., 120., abs(high))), toWall);
        lives *= mix(ringedAt(mouth, fields, view), 1., smoothstep(50., 130., high));
        // Beside an inlet that the tank leaves out low water fades away, or its foam would end as if cut off.
        lives *= mix(smoothstep(.35, 2.6, wall), 1., smoothstep(10., 60., high));

        // Through it to the other side, or so deep that nothing comes back.
        float far = depth - .3;
        bool sunk = true;
        for (int k = 0; k < 60; k++) {
          float there = fields.levelAt(at(far));
          if (there > 0.) {
            float bubble = bubbleAt(far);
            sunk = bubble > 0.;
            if (!sunk) break;
            far -= bubble;
            continue;
          }
          if (depth - far > 34. || far < end) break;
          far -= clamp(-there * .9, .35, 1.4);
        }
        float length_ = (far < end ? 40. : depth - far) * view.cell, thin = sunk ? 0. : exp(-length_ / 24.);

        // Foam: what air the water carries, a few threads wherever it is stirred, and more on crests and torn rims. It
        // does not cover the Kun.
        float rich = matter.air * .8 + lives * (.030 + .115 * smoothstep(.03, .5, 1. - broadNormal.y)) +
                     .28 * crest * lives * (1. - look.crestFades * view.torn) + .30 * thin;
        if (hasFish) rich *= 1. - .80 * (1. - smoothstep(30., 120., abs(depth - fish) * view.cell));
        float foam = fields.laceOn(matter, rich), cover = foam * smoothstep(.02, .16, rich);

        float3 rough = normalize(normal + fields.roughnessOn(matter) * .30 * lives);
        Shine shine = shineAt(p, normal, .75 + .5 * random(seed), fields, look);
        float3 lit = fields.lightAt(p);
        float sun = shine.shadow * (.6 * lit.x + .4 * lit.y), facing = dot(rough, look.light);
        float3 mirrored = reflect(-VIEW, rough);
        float mirrors = min(.40, .02 + .98 * pow(1. - max(0., dot(rough, VIEW)), 5.));
        float3 sky = look.sky * (.20 + smoothstep(-.1, .9, mirrored.y)) +
                     float3(.05, .06, .13) * smoothstep(.1, .8, -mirrored.z);
        float glint = max(0., dot(mirrored, look.light));
        glint = pow(glint, 60.) * .8 + pow(glint, 10.) * .10;
        float3 wet = sky * mirrors * 1.7 * (.35 + .65 * shine.shadow) +
                     float3(.72, .88, .98) * glint * look.shine * (.2 + .8 * sun);
        float brightness = look.dim + look.tornLight * view.torn + .14 * rough.y + look.lit * max(0., facing) * sun +
                           .36 * shine.glow * (.25 + .75 * lit.y) + .20 * max(0., -facing) * shine.glow;
        float3 white = mix(look.shade, look.foam, clamp(brightness + (foam - .55) * .22, 0., 1.));

        meetWater(p);
        live *= lives;
        noteMotion(p - normal * .4, live * meanOf(layer.through));
        layer.lay(wet * (1. - cover) + white * cover, (1. - cover) * (1. - clamp(mirrors * .7, 0., .8)), live);

        // Thin water glows, deep water is dark. A line may pass the Kun inside it.
        float glow = shine.glow * (.35 + .65 * lit.y);
        float thinness = clamp(glow * mix(.10, 1., exp(-length_ / 150.)) + .25 * crest * glow, 0., 1.);
        float3 colour =
            mix(look.deep, mix(look.middle, look.glow, thinness),
                clamp(thinness * 1.1 + .10 * exp(-length_ / 260.), 0., 1.));
        auto wade = [&](float from, float to, bool bottomless) {
          if (from <= to) return;
          float3 lets = exp(-look.murk * (from - to) * view.cell * float3(1.5, .82, .62) * .01);
          if (bottomless) lets = 0.;
          layer.lay((1. - lets) * colour, lets, live);
        };
        if (!passed) wade(depth, max(far, plane), sunk && plane <= far + .01);
        if (min(depth, plane) > far) {
          if (!passed) passPlane();
          wade(min(depth, plane), far, sunk);
        }
        if (!sunk) {
          // What foam there is on the far side shows through.
          Matter behind = fields.matterAt(at(far));
          float seen = laceAt(behind.originA, behind.air + .10 + .4 * thin, cells, clouds) * .5;
          layer.lay(seen * mix(look.shade, look.foam, clamp(.18 + .5 * glow, 0., 1.)), 1. - seen, live);
        }
        noteStop(sunk ? depth - 1. : far, sunk ? 0. : meanOf(layer.through));
        depth = far - .2;
        lastLevel = 1.;
        if (sunk || max(layer.through.x, max(layer.through.y, layer.through.z)) < .02) break;
        continue;
      }

      float stride = clamp(here * .9, .35, 1.7);
      float torn = veil.sample(smoothly, p / size).x;
      torn *= smoothstep(.015, .11, torn);
      if (torn > .008) torn *= smoothstep(1.4, 2.9, fields.groundAt(p));
      if (torn > .008) {
        // One clear pattern for each layer of a veil. Read at every depth it would come to a fog.
        if (patternDepth - depth > look.veilApart / view.cell) {
          patternDepth = depth;
          pattern = fields.strandsOn(fields.matterAt(p), torn);
        }
        stride = min(stride, .8);
        float density = look.veilEven + look.veilBundles * pattern.x + look.veilLines * pattern.y;
        float lets = exp(-torn * look.veilDensity * view.cell * density * stride);
        float3 lit = fields.lightAt(p);
        float white = clamp(
            look.dim * .4 + dot(lit, float3(.80, .24, .12)) + .26 * (pattern.y - .25) + .22 * (pattern.x - .45), 0.,
            1.);
        white = mix(white, white * white * (3. - 2. * white), look.veilContrast);
        float3 dark = mix(look.shade, look.glow * .62, .4 * (1. - pattern.x)) * (1. - .45 * look.veilContrast);
        noteMotion(p, layer.lay((1. - lets) * mix(dark, look.foam, white), lets, live));
        float left = meanOf(layer.through);
        if (s == 0 && stopCount < 4 && (stopCount > 0 ? stopLets[stopCount - 1] : 1.) - left > .25)
          noteStop(depth, left);
        if (left < .02) break;
      }
      float haze = mist.sample(smoothly, p / size).x;
      if (haze > .002) {
        float lets = exp(-haze * stride * look.mist * view.cell / 8. * .022);
        float bright = clamp(.04 + dot(fields.lightAt(p), float3(.66, .20, .10)), 0., 1.);
        layer.lay((1. - lets) * mix(look.shade * .55, look.foam * .90, bright), lets, live);
      }
      lastLevel = here;
      depth -= stride;
    }

    if (!stranded && depth <= end && end > land && at(end).y < tank.rest - 1.) {
      // Down to the end of the tank without meeting water: the sea is open to its ground.
      meetWater(at(end));
      float2 mouth = at((tank.rest - foot.y) / TILT).xz;
      live *= smoothstep(20., 260., fields.toWall(mouth)) * ringedAt(mouth, fields, view);
      layer.lay(mix(look.deep * .8, look.calm, calm), 0., live);
    }

    float4 seen = layer.painted();
    if (!passed) {
      frontSum += calm > 0. ? lessCalmSea(seen, layer.beforeWater, calm, ice[pixel], look) : seen;
      continue;
    }
    float4 seenNear = near.painted();
    if (calm > 0.) {
      // Of water that lies partly before and partly behind the Kun the far part counts for as much as the near part
      // lets through, the same as before the calm sea was taken away.
      float covers = clamp(near.cover - near.beforeWater.w, 0., 1.);
      float kept = hides > 0. ? 1. : (1. - covers) / max(1. - covers * (1. - calm), 1e-3);
      seenNear = lessCalmSea(seenNear, near.beforeWater, calm * (1. - hides), ice[pixel], look);
      seen = mix(layer.beforeWater, lessCalmSea(seen, layer.beforeWater, calm, ice[pixel], look), kept);
    }
    frontSum += seenNear;
    backSum += seen;
  }
  front[pixel] = frontSum / samples;
  back[pixel] = backSum / samples;
  moves[2 * pixel] = float4(frontMoves / samples, 0.);
  moves[2 * pixel + 1] = float4(backMoves / samples, 0.);
  for (int k = 0; k < 4; k++) {
    stops[pixel * 8 + k] = stopDepth[k];
    stops[pixel * 8 + 4 + k] = stopLets[k];
  }
}

// ---- Lumps of a few particles, each painted as a small swarm of drops that is drawn out while the shutter is open

kernel void sumDrops(
    device const packed_float3* position, device const packed_float3* velocity, device const uint* count,
    device const uchar* deep, device atomic_float* sum, device const float* stops, device const float* body,
    device const float* coast, constant Tank& tank, constant View& view, constant Look& look, texture3d<float> light,
    texture3d<float> fullness, uint i [[thread_position_in_grid]]) {
  float3 p = position[i], v = velocity[i], size = float3(tank.cells);
  if (gone(p) || deep[indexOf(cellOf(p, tank), tank)]) return;
  float lone = 1. - wholenessAt(p, .5, view.lump, view.lump * 2.2, fullness, tank);
  if (lone <= .01) return;
  uint seed = hash(i * 29 + 1);
  constexpr int SWARM = 6, STRETCH = 5;
  for (int drop = 0; drop < SWARM; drop++) {
    float3 off = float3(random(seed) + random(seed), random(seed) + random(seed), random(seed) + random(seed)) - 1.;
    float large = random(seed);
    large = large * large;
    large = large * large;
    float weight = (.06 + 2.6 * large * large) * view.cell / 12. * look.drops * view.scale * view.scale * lone;
    float3 from = p + off * look.swarm;
    float bright = .06 + dot(light.sample(smoothly, from / size).xyz, float3(.72, .24, .10));
    for (int k = 0; k < STRETCH; k++) {
      float3 q = from + v * view.shutter * ((k + random(seed)) / STRETCH - .5);
      float up = q.y - tank.rest, toViewer = q.z - tank.middle, depth = up * TILT + toViewer * RISE;
      float2 spot = float2(q.x - .5 * size.x, up * RISE - toViewer * TILT) * view.cell;
      float2 onPicture = float2(1., -1.) * (spot - view.middle) * view.scale + .5 * float2(view.size);
      int2 pixel = int2(floor(onPicture));
      if (any(pixel < 0) || any(pixel >= view.size)) continue;
      int j = pixel.x + view.size.x * pixel.y;
      if (depth < coast[j] - 1.) continue;
      float lets = 1.;
      for (int stop = 0; stop < 4; stop++)
        if (depth < stops[j * 8 + stop] - .4) lets = stops[j * 8 + 4 + stop];
      if (lets < .02) continue;
      float plane = isNothing(body[j]) ? spot.y / view.cell * TILT / RISE : body[j];
      float much = weight * lets / STRETCH;
      float2 way = float2(v.x, v.y * RISE - v.z * TILT) * view.cell;
      float4 carried = float4(1., bright, way);
      int layer = depth > plane ? 0 : 4;
      float2 corner = onPicture - .5, low = floor(corner), part = corner - low;
      for (int c = 0; c < 4; c++) {
        int2 o = int2(c & 1, c >> 1), at = int2(low) + o;
        if (any(at < 0) || any(at >= view.size)) continue;
        float2 share = select(1. - part, part, o == 1);
        int first = 8 * (at.x + view.size.x * at.y) + layer;
        for (int a = 0; a < 4; a++) add(sum[first + a], share.x * share.y * much * carried[a]);
      }
    }
  }
}
/** Lays them over both pictures. */
kernel void layDrops(
    device float4* front, device float4* back, device float4* moves, device const float* sum, constant Look& look,
    uint i [[thread_position_in_grid]]) {
  for (int layer = 0; layer < 2; layer++) {
    device const float* s = sum + 8 * i + 4 * layer;
    if (s[0] <= 0.) continue;
    device float4& picture = layer == 0 ? front[i] : back[i];
    float lets = exp(-s[0]);
    float3 colour = mix(look.shade * .9, look.foam * 1.04, clamp(s[1] / s[0], 0., 1.));
    picture = float4(colour, 1.) * (1. - lets) + picture * lets;
    moves[2 * i + layer] = moves[2 * i + layer] * lets + float4(s[2] / s[0], s[3] / s[0], 1., 0.) * (1. - lets);
  }
}
