import { TILE_FADES } from '../../art/scroll';
import { MOST_COVERS, WINDOW_EDGE } from '../contract';
import { TARGETS, type Plane } from '../pipelines';
import { float, inMaps, MAPS } from './numbers';

/** A rectangle of the canvas that moves as a whole. */
export const RECTANGLE = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f) -> Between { return Between(clip(its.area.xy + corner * its.area.zw), corner); }
`;

/** As much of a rectangle as lies in an area of the canvas. Where that is nothing, or `hidden` from its south-west to its north-east corner, all corners fall together. */
const through = (hidden = '') => `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) area: vec4f) -> Between {
  let own = its.area; let first = min(own.xy, own.xy + own.zw); let last = max(own.xy, own.xy + own.zw);
  let from_ = clamp(area.xy * frame.pixels, first, last); var to_ = clamp(area.zw * frame.pixels, first, last);
  ${hidden}
  let spot = mix(from_, to_, corner);
  return Between(clip(spot), (spot - own.xy) / own.zw);
}
`;
export const THROUGH = through();
export const UNCOVERED = through(`for (var i = 0; i < ${MOST_COVERS}; i++) { if (all(from_ >= its.covers[i].xy) && all(to_ <= its.covers[i].zw)) { to_ = from_; } }`);

/** An area of the canvas, and what a target shows there while it is bare. */
export const AREA = `
@vertex fn vertex(@location(0) corner: vec2f, @location(1) area: vec4f) -> @builtin(position) vec4f { return clip(mix(area.xy, area.zw, corner) * frame.pixels); }
`;
export const bareOf = (on: 'ground' | 'maps' | 'fronts') => {
  const planes = Object.entries<Plane>(TARGETS[on].planes);
  return `
struct Bare { ${planes.map(([plane], index) => `@location(${index}) ${plane}: vec4f`).join(', ')} }
@fragment fn fragment() -> Bare { return Bare(${planes.map(([, { clear }]) => `vec4f(${clear.map(float).join(', ')})`).join(', ')}); }
`;
};

export const PICTURE = `
@fragment fn fragment(in: Between) -> @location(0) vec4f { return textureSample(picture, clamped, in.at) * its.opacity; }
`;

/** Adjacent drawings of a figure, or a single cell for an integer pose. */
export const POSES = `
fn pose(at: vec2f, index: f32, level: f32) -> vec4f {
  let row = floor(index / its.grid.x);
  return textureSampleLevel(picture, clamped, (vec2f(index - row * its.grid.x, row) + at) / its.grid, level);
}
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(picture)) / its.grid;
  let level = clamp(log2(size.x * frame.grain.x / its.area.z), 0., 3.);
  let first = floor(its.pose);
  let ink = mix(pose(in.at, first, level), pose(in.at, min(first + 1., its.grid.x * its.grid.y - 1.), level), fract(its.pose));
  return ink * its.opacity;
}`;

/**
 * A tile of the painting. Every tile is compressed on its own, so two of them never meet quite evenly:
 * where they overlap one hands over to the other, and towards ground that was not painted this closely
 * the tile fades into the coarser one below. No edge of a tile shows. `shares` may take away more of it.
 */
export const tileOf = (shares = '') => `
fn wayTo(row: vec3f, bits: u32) -> vec3f { return select(vec3f(1.), row, (vec3u(bits) & vec3u(1u, 2u, 4u)) != vec3u(0u)); }
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  let overlap = its.overlap; let spot = in.at * (1. + 2. * overlap) - overlap;
  // The square of the way to each of the nine squares around it, row by row, or 1 where the square has paint: tiles lie deep over each other, so nothing here may loop or branch.
  let beyond = max(max(-spot, spot - 1.), vec2f(0.)); let near = max(spot, vec2f(0.)); let far = max(1. - spot, vec2f(0.));
  let across = vec3f(near.x, beyond.x, far.x) * vec3f(near.x, beyond.x, far.x); let down = vec3f(near.y, beyond.y, far.y) * vec3f(near.y, beyond.y, far.y);
  let bits = vec3u(u32(its.bare)) >> vec3u(0u, 3u, 6u);
  let ways = min(min(wayTo(across + down.x, bits.x), wayTo(across + down.y, bits.y)), wayTo(across + down.z, bits.z));
  let shown = its.opacity * smoothstep(0., ${float(TILE_FADES)}, sqrt(min(ways.x, min(ways.y, ways.z))))${shares};
  // The shares of the neighbours. Those to the east and the south are drawn later and cover this one, so it gives way by that much less.
  let before = 1. - smoothstep(vec2f(-overlap), vec2f(overlap), spot); let after = smoothstep(vec2f(1. - overlap), vec2f(1. + overlap), spot); let own = 1. - before - after;
  let later = after.y + own.y * after.x;
  return textureSample(picture, clamped, in.at) * shown * own.x * own.y / max(1. - shown * later, .001);
}
`;
export const TILE = tileOf();

/** What a pass over the maps writes. */
export const WRITTEN = `struct Written { ${MAPS.map((map, index) => `@location(${index}) ${map}: vec4f`).join(', ')} }`;
/** Lays one window of the maps over the coarser ones under it, and in alpha how sure they are. */
export const WINDOW = `
${WRITTEN}
@fragment fn fragment(in: Between) -> Written {
  let edge = min(in.at, 1. - in.at);
  let sure = smoothstep(0., ${WINDOW_EDGE}, min(edge.x, edge.y)) * its.opacity;
  let level = log2(fwidth(in.at.y) * f32(textureDimensions(picture).y) / ${MAPS.length}.);
  return Written(${MAPS.map((_, index) => `vec4f(apart(picture, ${inMaps('in.at', index)}, level), sure)`).join(', ')});
}
`;

/** The light of a place seen from afar, before its painting is large enough to speak for itself. */
export const BEACON = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f, @location(1) @interpolate(flat) hue: vec3f, @location(2) @interpolate(flat) size: f32, @location(3) @interpolate(flat) breath: f32 }
@vertex fn vertex(@location(0) corner: vec2f, @location(1) star: vec4f, @location(2) hue: vec3f) -> Between {
  return Between(clip(star.xy + (corner - .5) * star.z), corner, hue, star.z, star.w);
}
`;

export const GLOW = `
@fragment fn fragment(in: Between) -> @location(0) vec4f {
  // Measure the whole light in shares of its width. Only its heart keeps a little room on screen.
  let q = abs(in.at - .5); let r = length(q); let full = .5 + .5 * in.breath;
  let core = .024 + .8 * frame.ratio / in.size;
  let heart = exp(-r * r / (core * core));
  let rays = exp(-q.x * q.x * 5. / (core * core) - q.y / (.19 * full)) + .8 * exp(-q.y * q.y * 5. / (core * core) - q.x / (.16 * full));
  let halo = .60 * full * exp(-r * r * 32.) + .12 * exp(-r / .13);
  let light = (1. - exp(-1.6 * heart - rays * full - halo)) * smoothstep(.5, .25, r);
  // Its almost white heart still lets a little of the painting through.
  let colour = mix(pow(in.hue, vec3f(1.8)), vec3f(1.), min(heart * .85 + rays * .7 * exp(-r * 4.), .9));
  return vec4f(colour, 1.) * light;
}
`;
