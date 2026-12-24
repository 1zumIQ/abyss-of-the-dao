import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { bareAround, effectsUrl, FINEST_LEVEL, FRONTS, MOTION_WINDOWS, ORIGIN, seaUrl, SHEETS, squaresOver, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, tileUrl, unhidden, wandererUrl } from './art/index';
import { wandererAt } from './art/sites';
import { BEACONS, EFFECTS, LAYERS } from './atmosphere';
import type { View } from './camera';
import { createCutouts } from './cutouts';
import { program, type Program } from './graphics';
import { chance, smooth, wander } from './living';
import { createLivingLayers } from './living-layers';
import { HAZE, SCENE } from './shaders/scene';
import { BEACON, GLOW, MAPS, PICTURE, RECTANGLE, TILE, WINDOW } from './shaders/tiles';
import { flashesAt } from './storm';

/** A picture to load. A grey one takes a quarter of the memory. */
type Wanted = Readonly<{ key: string; url: string; grey?: boolean }>;
type Tile = Wanted & Readonly<{ level: number; west: number; north: number; units: number; bare: number }>;
/** `since` and `used` are times of the page, `clock` is what the scene's own clock showed when it came. */
type Loaded = { texture: WebGLTexture; since: number; clock: number; used: number };

const LOADING = 10;
const UPLOADS_PER_FRAME = 2;
const RETRY_MS = 5000;
/** Tiles kept beyond those on screen, at 6 MB of graphics memory each. */
const SPARE_TILES = 14;
/** Width in CSS pixels from which the maps of a window and what was cut out of it are worth loading. */
const MOVING_FROM = 170;
/** What one frame can hold of each: places whose light plays, flashes, and boats that lie still. */
const [MOST_EFFECTS, MOST_FLASHES, MOST_RESTING] = [16, 4, 12];
/** Boats that lie still or give but a little with the water, by their middle and half their length: rings run out from them. */
const RESTING = SHEETS.flatMap(({ pieces }) => pieces).filter(({ kind, course: [from, to] = [[0, 0], [0, 0]] }) => kind === 'boat' && Math.hypot(to[0] - from[0], to[1] - from[1]) < 2.5)
  .map(({ hinge, end }) => ({ at: hinge, half: Math.hypot(end[0] - hinge[0], end[1] - hinge[1]) }));
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
const FADE_FROM = 0.74;

const decode = (url: string) => Effect.tryPromise({
  try: async (signal) => createImageBitmap(await (await fetch(url, { signal })).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }),
  catch: (cause) => cause,
});

/** Four fields of soft tileable noise, one per channel. */
function noise(side: number): Uint8Array {
  const pixels = new Uint8Array(side * side * 4);
  const lattice = Array.from({ length: 4 }, (_, channel) => Float32Array.from({ length: 65_536 }, (__, index) => chance(channel, index)));
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let [sum, weight] = [0, 0];
        for (let cells = 4, share = 1; cells <= 64; cells *= 2, share *= 0.52) {
          const [u, v] = [(x / side) * cells, (y / side) * cells];
          const [i, j] = [Math.floor(u), Math.floor(v)];
          const at = (a: number, b: number) => lattice[channel][((b % cells) * cells + (a % cells) + cells * 97) % 65_536];
          const [s, t] = [smooth(u - i), smooth(v - j)];
          sum += share * ((at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t);
          weight += share;
        }
        pixels[(y * side + x) * 4 + channel] = Math.round(255 * smooth((sum / weight - 0.18) / 0.64));
      }
    }
  }
  return pixels;
}

type Frame = Readonly<{
  now: number;
  /** Since the last frame. */
  seconds: number;
  /** The scene's own clock, which every effect and 天机阁 follow. */
  clock: number;
  /** The reader asked for less motion: nothing moves by itself. */
  still: boolean;
  /** How far the reader has dragged the scene, in CSS pixels. */
  pan: readonly [x: number, y: number];
}>;

export type Painting = Readonly<{
  resize(width: number, height: number, ratio: number): void;
  /** Loads what a view will need before the camera arrives there. */
  prepare(view: View): void;
  /** Paints one frame. Reports whether there is anything to show yet. */
  draw(view: View, frame: Frame): boolean;
  /** Stops every load. The canvas and its context stay the caller's. */
  close(): void;
}>;

/** The painting on a canvas, or null where WebGL 2 is missing. */
export function createPainting(canvas: HTMLCanvasElement): Painting | null {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!context) return null;
  const gl = context;
  const life = createLifetime(liveRunner);
  const [tileProgram, windowProgram, hazeProgram, sceneProgram, pictureProgram, beaconProgram] = [program(gl, RECTANGLE, TILE), program(gl, RECTANGLE, WINDOW), program(gl, RECTANGLE, HAZE), program(gl, RECTANGLE, SCENE), program(gl, RECTANGLE, PICTURE), program(gl, BEACON, GLOW)];
  for (const needed of [tileProgram, windowProgram, hazeProgram, sceneProgram, pictureProgram, beaconProgram]) needed.ready(true);

  const corners = gl.createVertexArray();
  gl.bindVertexArray(corners);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = (wrap: number, filter: number) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    return made;
  };
  const grain = texture(gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise(256));
  gl.generateMipmap(gl.TEXTURE_2D);
  const picture = (url: string) => {
    const made = texture(gl.CLAMP_TO_EDGE, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    life.await(decode(url), (outcome) => {
      if (outcome.kind === 'failed') return;
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, outcome.value);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      outcome.value.close();
    });
    return made;
  };
  const [where, sea, wanderer] = [picture(effectsUrl), picture(seaUrl), picture(wandererUrl)];
  const cutouts = createCutouts({ gl, grain });

  const [scene, target] = [texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR), gl.createFramebuffer()];
  // The maps are soft at their edges, so half the pixels show them as well.
  const [maps, mapsTarget] = [MAPS.map((name) => ({ name, bound: texture(gl.CLAMP_TO_EDGE, gl.LINEAR) })), gl.createFramebuffer()];
  // What stands before water and mist is outlined to the pixel.
  const [front, frontTarget] = [texture(gl.CLAMP_TO_EDGE, gl.LINEAR), gl.createFramebuffer()];
  // Mist is softer than all of them, and so is the way it heaves. Its thinnest traces keep their hue only in finer steps than eight bits have.
  const fine = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  const [haze, heaves, hazeTarget] = [texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR), texture(gl.CLAMP_TO_EDGE, gl.LINEAR), gl.createFramebuffer()];
  const living = createLivingLayers({ gl, grain, painting: scene, air: maps[MAPS.indexOf('air')].bound, front, living: LAYERS });
  let [width, height, ratio] = [1, 1, 1];

  const loaded = new Map<string, Loaded>();
  const loading = new Map<string, Lifetime>();
  const arrived: { key: string; bitmap: ImageBitmap; grey: boolean }[] = [];
  /** When a tile failed to load; it is asked for again later. */
  const failed = new Map<string, number>();
  let prepared: readonly Wanted[] = [];

  /** The ground a view shows. */
  const groundOf = ({ east, north, scale }: View) => {
    const [halfWidth, halfHeight] = [width / 2 / ratio / scale, height / 2 / ratio / scale];
    return [east - halfWidth, north - halfHeight, east + halfWidth, north + halfHeight] as const;
  };

  /** The tiles a view shows, coarse to fine and each level from the north-west on, the order in which they hand over to each other. */
  function tilesOf(view: View): Tile[] {
    const finest = Math.min(FINEST_LEVEL, Math.max(0, Math.floor(Math.log2((view.scale * ratio) / 0.08) + FADE_FROM)));
    const tiles: Tile[] = [];
    for (let level = 0; level <= finest; level += 1) {
      const units = TILE_UNITS / 2 ** level;
      const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
      for (const { key, column, row } of squaresOver(level, groundOf(view))) {
        const url = tileUrl(level, column, row);
        if (url) tiles.push({ key, level, west: ORIGIN.west + column * units - beyond, north: ORIGIN.north - row * units + beyond, units: units + 2 * beyond, bare: bareAround(level, column, row), url });
      }
    }
    return tiles;
  }

  /** Those of the windows that a view shows large enough for anything to move in them. */
  const windowsOf = <Window extends Readonly<{ at: readonly [east: number, north: number, half: number] }>>(all: readonly Window[], { east, north, scale }: View) => all.filter(({ at: [e, n, half] }) => (
    half * 2 * scale > MOVING_FROM && Math.abs(e - east) < half + width / 2 / ratio / scale && Math.abs(n - north) < half + height / 2 / ratio / scale
  ));

  function load(wanted: readonly Wanted[], now: number) {
    const keys = new Set(wanted.map(({ key }) => key));
    for (const [key, request] of loading) {
      if (keys.has(key)) continue;
      request.close();
      loading.delete(key);
    }
    for (const { key, url, grey = false } of wanted) {
      if (loading.size >= LOADING) return;
      if (loaded.has(key) || loading.has(key) || arrived.some((tile) => tile.key === key) || now - (failed.get(key) ?? -RETRY_MS) < RETRY_MS) continue;
      const request = life.child();
      loading.set(key, request);
      request.await(decode(url), (outcome) => {
        loading.delete(key);
        // A tile that cannot load leaves the coarser one in view.
        if (outcome.kind === 'failed') failed.set(key, now);
        else arrived.push({ key, bitmap: outcome.value, grey });
        request.close();
      });
    }
  }

  function upload(now: number, clock: number) {
    for (const { key, bitmap, grey } of arrived.splice(0, UPLOADS_PER_FRAME)) {
      const made = texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(bitmap.width)) + 1, grey ? gl.R8 : gl.RGBA8, bitmap.width, bitmap.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, grey ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      bitmap.close();
      loaded.set(key, { texture: made, since: now, clock, used: now });
    }
    const kept = Math.ceil((width * height) / TILE_PIXELS ** 2) * 8 + SPARE_TILES;
    if (loaded.size <= kept) return;
    const oldest = [...loaded].filter(([, { used }]) => used < now - 400).sort(([, a], [, b]) => a.used - b.used);
    for (const [key, tile] of oldest.slice(0, loaded.size - kept)) {
      gl.deleteTexture(tile.texture);
      loaded.delete(key);
    }
  }

  /** The maps of the closest loaded window that a sheet was cut out of. */
  function homeOf({ at: [east, north] }: (typeof SHEETS)[number], windows: typeof MOTION_WINDOWS, now: number) {
    return windows.flatMap(({ key, at }) => {
      const shown = loaded.get(key);
      return shown && Math.max(Math.abs(at[0] - east), Math.abs(at[1] - north)) < at[2] ? [{ picture: shown.texture, at, opacity: smooth((now - shown.since) / 900) }] : [];
    }).at(-1);
  }

  const quad = (used: Program, x: number, y: number, w: number, h: number) => {
    gl.uniform4f(used.at('area'), (x / width) * 2 - 1, (y / height) * 2 - 1, (w / width) * 2, (h / height) * 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  /** Lights the scene by the strikes that burn at this moment. */
  function flash(view: View, clock: number, still: boolean) {
    const scale = view.scale * ratio;
    const [spots, hues] = [new Float32Array(MOST_FLASHES * 4), new Float32Array(MOST_FLASHES * 3)];
    const flashes = still ? [] : flashesAt(clock, { at: [view.east, view.north], radius: Math.hypot(width, height) / 2 / scale });
    for (const [index, { at, radius, brightness, hue }] of flashes.entries()) {
      spots.set([(at[0] - view.east) * scale + width / 2, (at[1] - view.north) * scale + height / 2, radius * scale, brightness], index * 4);
      hues.set(hue, index * 3);
    }
    gl.uniform4fv(sceneProgram.at('flash[0]'), spots);
    gl.uniform3fv(sceneProgram.at('flashHue[0]'), hues);
  }

  let rush = 0;
  let lastScale = 0;

  return {
    resize(cssWidth, cssHeight, nextRatio) {
      ratio = nextRatio;
      [width, height] = [Math.max(1, Math.round(cssWidth * ratio)), Math.max(1, Math.round(cssHeight * ratio))];
      canvas.width = width;
      canvas.height = height;
      const attach = (picture: WebGLTexture, frame: WebGLFramebuffer, index: number, w: number, h: number, format: 'colour' | 'grey' | 'fine' = 'colour') => {
        gl.bindTexture(gl.TEXTURE_2D, picture);
        gl.texImage2D(gl.TEXTURE_2D, 0, format === 'grey' ? gl.R8 : format === 'fine' && fine ? gl.RGBA16F : gl.RGBA8, w, h, 0, format === 'grey' ? gl.RED : gl.RGBA, format === 'fine' && fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, picture, 0);
      };
      attach(scene, target, 0, width, height);
      attach(front, frontTarget, 0, width, height, 'grey');
      for (const [index, picture] of [haze, heaves].entries()) attach(picture, hazeTarget, index, Math.ceil(width / 4), Math.ceil(height / 4), 'fine');
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      for (const [index, { bound }] of maps.entries()) attach(bound, mapsTarget, index, Math.ceil(width / 2), Math.ceil(height / 2));
      gl.drawBuffers(maps.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
    },
    prepare(view) { prepared = [...tilesOf(view), ...windowsOf(MOTION_WINDOWS, view), ...windowsOf(FRONTS, view), ...windowsOf(SHEETS, view)]; },
    draw(view, { now, seconds, clock, still, pan }) {
      if (gl.isContextLost()) return false;
      const [tiles, windows, fronts, sheets] = [tilesOf(view), still ? [] : windowsOf(MOTION_WINDOWS, view), still ? [] : windowsOf(FRONTS, view), still ? [] : windowsOf(SHEETS, view)];
      // A prepared tile is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter(({ key }) => !loaded.has(key) && !failed.has(key));
      load([...tiles, ...windows, ...fronts, ...sheets, ...prepared], now);
      upload(now, clock);

      const pixelScale = view.scale * ratio;
      const level = Math.log2(pixelScale / 0.08);
      const x = (east: number) => (east - view.east) * pixelScale + width / 2;
      const y = (north: number) => (north - view.north) * pixelScale + height / 2;

      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clearColor(0.026, 0.045, 0.078, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(corners);
      tileProgram.use();
      gl.uniform1i(tileProgram.at('picture'), 0);
      gl.uniform1f(tileProgram.at('overlap'), TILE_OVERLAP / TILE_PIXELS);
      const present = tiles.flatMap((tile) => {
        const paint = loaded.get(tile.key);
        if (!paint) return [];
        paint.used = now;
        const opacity = smooth((now - paint.since) / 280) * (tile.level === 0 ? 1 : smooth((level - tile.level + FADE_FROM) / 0.5));
        return opacity > 0 ? [{ ...tile, texture: paint.texture, opacity }] : [];
      });
      for (const tile of unhidden(present, groundOf(view), ({ opacity, bare }) => opacity === 1 && bare === 0)) {
        gl.bindTexture(gl.TEXTURE_2D, tile.texture);
        gl.uniform1f(tileProgram.at('opacity'), tile.opacity);
        gl.uniform1i(tileProgram.at('bare'), tile.bare);
        // Rows run south and textures run down, so the tile is drawn from its north edge.
        quad(tileProgram, x(tile.west), y(tile.north), tile.units * pixelScale, -tile.units * pixelScale);
      }

      const shot = { view, width, height, ratio, clock };
      const laid = sheets.flatMap((sheet) => {
        const shown = loaded.get(sheet.key);
        if (!shown) return [];
        shown.used = now;
        // It comes in as it was painted and only then begins to move, and it is back in its painted place before it is too small to be shown.
        const [since, near] = [now - shown.since, (sheet.at[2] * 2 * view.scale) / MOVING_FROM - 1];
        return [cutouts.lay(sheet, {
          picture: shown.texture, home: homeOf(sheet, windows, now), age: clock - shown.clock,
          opacity: smooth(since / 280) * smooth(near / 0.25), settled: smooth(since / 1600) * smooth((near - 0.25) / 0.55),
        }, shot)];
      });
      cutouts.paint(laid, shot);

      gl.bindFramebuffer(gl.FRAMEBUFFER, mapsTarget);
      gl.viewport(0, 0, Math.ceil(width / 2), Math.ceil(height / 2));
      // In the first map every channel at its middle means that nothing moves; in the others nothing does where they are empty.
      for (const index of maps.keys()) gl.clearBufferfv(gl.COLOR, index, index === 0 ? [128 / 255, 128 / 255, 0.5, 0] : [0, 0, 0, 0]);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(corners);
      windowProgram.use();
      gl.uniform1i(windowProgram.at('picture'), 0);
      for (const { key, at: [east, north, half] } of windows) {
        const shown = loaded.get(key);
        if (!shown) continue;
        shown.used = now;
        gl.bindTexture(gl.TEXTURE_2D, shown.texture);
        // It comes in with time, and with the zoom as well, so that nothing stops at once when the camera draws back.
        gl.uniform1f(windowProgram.at('opacity'), smooth((now - shown.since) / 900) * smooth((half * 2 * view.scale - MOVING_FROM) / 110));
        quad(windowProgram, x(east - half), y(north + half), half * 2 * pixelScale, -half * 2 * pixelScale);
      }
      cutouts.hold(laid, shot);

      gl.bindFramebuffer(gl.FRAMEBUFFER, frontTarget);
      gl.viewport(0, 0, width, height);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      // Where two outlines meet the plainer one counts.
      gl.blendEquation(gl.MAX);
      gl.bindVertexArray(corners);
      pictureProgram.use();
      gl.uniform1i(pictureProgram.at('picture'), 0);
      for (const { key, at: [east, north, half] } of fronts) {
        const shown = loaded.get(key);
        if (!shown) continue;
        shown.used = now;
        gl.bindTexture(gl.TEXTURE_2D, shown.texture);
        gl.uniform1f(pictureProgram.at('opacity'), smooth((now - shown.since) / 900));
        quad(pictureProgram, x(east - half), y(north + half), half * 2 * pixelScale, -half * 2 * pixelScale);
      }
      cutouts.stand(laid, shot);
      gl.blendEquation(gl.FUNC_ADD);
      gl.bindVertexArray(corners);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.disable(gl.BLEND);
      /** Lets a program look at the whole painted scene. */
      const look = (used: Program) => {
        used.use();
        gl.uniform4f(used.at('area'), -1, -1, 2, 2);
        for (const [unit, [name, bound]] of ([['scene', scene], ['where', where], ['sea', sea], ['grainMap', grain], ['front', front], ...maps.map(({ name, bound }) => [name, bound] as const), ['heaves', heaves], ['haze', haze]] as const).entries()) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, bound);
          gl.uniform1i(used.at(name), unit);
        }
        gl.uniform2f(used.at('pixels'), width, height);
        gl.uniform3f(used.at('camera'), view.east, view.north, 1 / pixelScale);
        gl.uniform1f(used.at('level'), level);
        gl.uniform1f(used.at('time'), clock);
        gl.uniform1f(used.at('ratio'), ratio);
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, hazeTarget);
      gl.viewport(0, 0, Math.ceil(width / 4), Math.ceil(height / 4));
      look(hazeProgram);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // The mist was bound last.
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      look(sceneProgram);
      const speed = lastScale > 0 && seconds > 0 ? Math.abs(Math.log2(view.scale / lastScale)) / seconds : 0;
      lastScale = view.scale;
      rush += (Math.min(1, speed / 3) - rush) * Math.min(1, seconds * 5);
      gl.uniform1f(sceneProgram.at('rush'), still ? 0 : rush);
      gl.uniform1f(sceneProgram.at('alive'), still ? 0 : 1);
      const shown = EFFECTS.map((effect) => ({ effect, px: x(effect.at[0]), py: y(effect.at[1]), radius: effect.radius * pixelScale }))
        .filter(({ px, py, radius }) => radius > 9 * ratio && px > -radius && py > -radius && px < width + radius && py < height + radius)
        .sort((a, b) => b.radius - a.radius).slice(0, MOST_EFFECTS);
      const [placed, tints] = [new Float32Array(MOST_EFFECTS * 4), new Float32Array(MOST_EFFECTS * 4)];
      for (const [index, { effect, px, py, radius }] of shown.entries()) {
        placed.set([px, py, radius, effect.kind], index * 4);
        tints.set([...effect.hue, effect.strength], index * 4);
      }
      gl.uniform4fv(sceneProgram.at('place'), placed);
      gl.uniform4fv(sceneProgram.at('tint'), tints);
      const boats = new Float32Array(MOST_RESTING * 4);
      const seen = still ? [] : RESTING.filter(({ at }) => Math.abs(x(at[0]) - width / 2) < width * 0.55 && Math.abs(y(at[1]) - height / 2) < height * 0.55).slice(0, MOST_RESTING);
      for (const [index, { at, half }] of seen.entries()) boats.set([x(at[0]), y(at[1]), half * pixelScale, chance(Math.round(at[0] * 8), Math.round(at[1] * 8))], index * 4);
      gl.uniform4fv(sceneProgram.at('resting'), boats);
      flash(view, clock, still);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      living.draw({ view, width, height, ratio, clock, still, pan }, () => {
        const [east, north] = wandererAt(clock);
        // Its picture carries the cloud it stands in, wide enough to be found from afar.
        const span = Math.max(104 * ratio, Math.min(560 * pixelScale, 900 * ratio));
        pictureProgram.use();
        gl.bindVertexArray(corners);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, wanderer);
        gl.uniform1i(pictureProgram.at('picture'), 0);
        gl.uniform1f(pictureProgram.at('opacity'), 0.93 + 0.05 * Math.sin(clock * 0.7));
        quad(pictureProgram, x(east) - span / 2, y(north) + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875);
      });
      gl.bindVertexArray(corners);
      const beacon = 1 - smooth((level - 2.4) / 1.7);
      if (beacon > 0) {
        beaconProgram.use();
        gl.uniform2f(beaconProgram.at('pixels'), width, height);
        gl.uniform1f(beaconProgram.at('ratio'), ratio);
        for (const [index, { at: [e, n], hue }] of BEACONS.entries()) {
          gl.uniform3f(beaconProgram.at('hue'), ...hue);
          // Seen from farther away the places stand closer together, and their stars are smaller.
          gl.uniform1f(beaconProgram.at('size'), (34 + 10 * chance(index, 81)) * (1 + 0.9 * smooth(level / 3)) * ratio);
          gl.uniform1f(beaconProgram.at('breath'), wander(clock / (2.4 + 2.2 * chance(index, 82)), index));
          gl.uniform1f(beaconProgram.at('amount'), beacon);
          gl.uniform2f(beaconProgram.at('spot'), x(e), y(n));
          gl.drawArrays(gl.POINTS, 0, 1);
        }
      }
      return loaded.has('0/0/0') || failed.has('0/0/0');
    },
    close() {
      life.close();
      for (const { bitmap } of arrived) bitmap.close();
    },
  };
}
