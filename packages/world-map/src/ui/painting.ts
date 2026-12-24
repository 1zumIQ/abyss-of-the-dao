import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { bareAround, effectsUrl, FINEST_LEVEL, MOTION_WINDOWS, ORIGIN, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, tileUrl, wandererUrl } from './art/index';
import { SITES, wandererAt } from './art/sites';
import { EFFECTS, FLOATS, LAYERS, PLACE_MOTES } from './atmosphere';
import type { View } from './camera';
import { program, type Program } from './graphics';
import { smooth, type Point } from './living';
import { createLivingLayers } from './living-layers';
import { driftOf } from './movement';
import { BEACON, FLOW, GLOW, PICTURE, RECTANGLE, SCENE, TILE } from './shaders';
import { flashesAt } from './storm';

/** A picture to load. */
type Wanted = Readonly<{ key: string; url: string }>;
type Tile = Wanted & Readonly<{ level: number; west: number; north: number; units: number; bare: number }>;
type Loaded = { texture: WebGLTexture; since: number; used: number };

const LOADING = 10;
const UPLOADS_PER_FRAME = 2;
const RETRY_MS = 5000;
/** Tiles kept beyond those on screen, at 6 MB of graphics memory each. */
const SPARE_TILES = 14;
/** Width in CSS pixels from which a window of the motion map is worth loading. */
const MOVING_FROM = 170;
/** What one frame can hold of each: places whose light plays, painted things that float and flashes. */
const [MOST_EFFECTS, MOST_FLOATS, MOST_FLASHES] = [8, 16, 4];
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
const FADE_FROM = 0.74;

const decode = (url: string) => Effect.tryPromise({
  try: async (signal) => createImageBitmap(await (await fetch(url, { signal })).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' }),
  catch: (cause) => cause,
});

/** Four fields of soft tileable noise, one per channel. */
function noise(side: number): Uint8Array {
  const pixels = new Uint8Array(side * side * 4);
  const lattice = Array.from({ length: 4 }, () => Float32Array.from({ length: 65_536 }, () => Math.random()));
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
  const [tileProgram, flowProgram, sceneProgram, pictureProgram, beaconProgram] = [program(gl, RECTANGLE, TILE), program(gl, RECTANGLE, FLOW), program(gl, RECTANGLE, SCENE), program(gl, RECTANGLE, PICTURE), program(gl, BEACON, GLOW)];
  for (const needed of [tileProgram, flowProgram, sceneProgram, pictureProgram, beaconProgram]) needed.ready(true);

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
  const [where, wanderer] = [picture(effectsUrl), picture(wandererUrl)];
  const living = createLivingLayers({ gl, grain, living: LAYERS });

  const [scene, target] = [texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR), gl.createFramebuffer()];
  // Streams are soft at their edges, so half the pixels show them as well.
  const [motion, motionTarget] = [texture(gl.CLAMP_TO_EDGE, gl.LINEAR), gl.createFramebuffer()];
  let [width, height, ratio] = [1, 1, 1];

  const loaded = new Map<string, Loaded>();
  const loading = new Map<string, Lifetime>();
  const arrived: { key: string; bitmap: ImageBitmap }[] = [];
  /** When a tile failed to load; it is asked for again later. */
  const failed = new Map<string, number>();
  let prepared: readonly Wanted[] = [];

  /** The tiles a view shows, coarse to fine and each level from the north-west on, the order in which they hand over to each other. */
  function tilesOf({ east, north, scale }: View): Tile[] {
    const finest = Math.min(FINEST_LEVEL, Math.max(0, Math.floor(Math.log2((scale * ratio) / 0.08) + FADE_FROM)));
    const [halfWidth, halfHeight] = [width / 2 / ratio / scale, height / 2 / ratio / scale];
    const tiles: Tile[] = [];
    for (let level = 0; level <= finest; level += 1) {
      const units = TILE_UNITS / 2 ** level;
      const beyond = (units * TILE_OVERLAP) / TILE_PIXELS;
      const column = (value: number) => Math.floor((value - ORIGIN.west) / units);
      const row = (value: number) => Math.floor((ORIGIN.north - value) / units);
      for (let j = row(north + halfHeight + beyond); j <= row(north - halfHeight - beyond); j += 1) {
        for (let i = column(east - halfWidth - beyond); i <= column(east + halfWidth + beyond); i += 1) {
          const url = tileUrl(level, i, j);
          if (url) tiles.push({ key: `${level}/${i}/${j}`, level, west: ORIGIN.west + i * units - beyond, north: ORIGIN.north - j * units + beyond, units: units + 2 * beyond, bare: bareAround(level, i, j), url });
        }
      }
    }
    return tiles;
  }

  /** The windows of the motion map a view shows, coarse to fine. */
  const flowsOf = ({ east, north, scale }: View) => MOTION_WINDOWS.filter(({ at: [e, n, half] }) => (
    half * 2 * scale > MOVING_FROM && Math.abs(e - east) < half + width / 2 / ratio / scale && Math.abs(n - north) < half + height / 2 / ratio / scale
  ));

  function load(wanted: readonly Wanted[], now: number) {
    const keys = new Set(wanted.map(({ key }) => key));
    for (const [key, request] of loading) {
      if (keys.has(key)) continue;
      request.close();
      loading.delete(key);
    }
    for (const { key, url } of wanted) {
      if (loading.size >= LOADING) return;
      if (loaded.has(key) || loading.has(key) || arrived.some((tile) => tile.key === key) || now - (failed.get(key) ?? -RETRY_MS) < RETRY_MS) continue;
      const request = life.child();
      loading.set(key, request);
      request.await(decode(url), (outcome) => {
        loading.delete(key);
        // A tile that cannot load leaves the coarser one in view.
        if (outcome.kind === 'failed') failed.set(key, now);
        else arrived.push({ key, bitmap: outcome.value });
        request.close();
      });
    }
  }

  function upload(now: number) {
    for (const { key, bitmap } of arrived.splice(0, UPLOADS_PER_FRAME)) {
      const made = texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(bitmap.width)) + 1, gl.RGBA8, bitmap.width, bitmap.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      gl.generateMipmap(gl.TEXTURE_2D);
      bitmap.close();
      loaded.set(key, { texture: made, since: now, used: now });
    }
    const kept = Math.ceil((width * height) / TILE_PIXELS ** 2) * 8 + SPARE_TILES;
    if (loaded.size <= kept) return;
    const oldest = [...loaded].filter(([, { used }]) => used < now - 400).sort(([, a], [, b]) => a.used - b.used);
    for (const [key, tile] of oldest.slice(0, loaded.size - kept)) {
      gl.deleteTexture(tile.texture);
      loaded.delete(key);
    }
  }

  const quad = (used: Program, x: number, y: number, w: number, h: number) => {
    gl.uniform4f(used.at('area'), (x / width) * 2 - 1, (y / height) * 2 - 1, (w / width) * 2, (h / height) * 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  /** Whether something shows in a view and is more than so many pixels wide there. */
  const shows = ({ east, north, scale }: View, [e, n]: Point, half: number, least: number) => (
    half * scale * ratio > least && Math.abs(e - east) < half + width / 2 / ratio / scale && Math.abs(n - north) < half + height / 2 / ratio / scale
  );

  /** Tells the scene where the painted things are that float. */
  function carry(view: View, clock: number, still: boolean) {
    const scale = view.scale * ratio;
    const [floats, drifts, leans] = [new Float32Array(MOST_FLOATS * 4), new Float32Array(MOST_FLOATS * 4), new Float32Array(MOST_FLOATS * 2)];
    if (!still) {
      const afloat = FLOATS.filter(({ at, half, rise }) => rise * scale > 0.6 && shows(view, at, Math.max(...half) * 1.6, 4)).sort((a, b) => b.half[0] - a.half[0]).slice(0, MOST_FLOATS);
      for (const [index, float] of afloat.entries()) {
        const { half, tilt = 0, air, below = air } = float;
        floats.set([(float.at[0] - view.east) * scale + width / 2, (float.at[1] - view.north) * scale + height / 2, half[0] * scale, half[1] * scale], index * 4);
        drifts.set([...driftOf(float, clock), air, below].map((value) => value * scale), index * 4);
        leans.set([Math.cos(tilt), Math.sin(tilt)], index * 2);
      }
    }
    gl.uniform4fv(sceneProgram.at('afloat[0]'), floats);
    gl.uniform4fv(sceneProgram.at('moved[0]'), drifts);
    gl.uniform2fv(sceneProgram.at('leaning[0]'), leans);
  }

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
      for (const [picture, frame, w, h] of [[scene, target, width, height], [motion, motionTarget, Math.ceil(width / 2), Math.ceil(height / 2)]] as const) {
        gl.bindTexture(gl.TEXTURE_2D, picture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
      }
    },
    prepare(view) { prepared = [...tilesOf(view), ...flowsOf(view)]; },
    draw(view, { now, seconds, clock, still, pan }) {
      if (gl.isContextLost()) return false;
      const [tiles, flows] = [tilesOf(view), still ? [] : flowsOf(view)];
      // A prepared tile is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter(({ key }) => !loaded.has(key) && !failed.has(key));
      load([...tiles, ...flows, ...prepared], now);
      upload(now);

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
      for (const tile of tiles) {
        const paint = loaded.get(tile.key);
        if (!paint) continue;
        paint.used = now;
        const opacity = smooth((now - paint.since) / 280) * (tile.level === 0 ? 1 : smooth((level - tile.level + FADE_FROM) / 0.5));
        if (opacity <= 0) continue;
        gl.bindTexture(gl.TEXTURE_2D, paint.texture);
        gl.uniform1f(tileProgram.at('opacity'), opacity);
        gl.uniform1i(tileProgram.at('bare'), tile.bare);
        // Rows run south and textures run down, so the tile is drawn from its north edge.
        quad(tileProgram, x(tile.west), y(tile.north), tile.units * pixelScale, -tile.units * pixelScale);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, motionTarget);
      gl.viewport(0, 0, Math.ceil(width / 2), Math.ceil(height / 2));
      // Every channel at its middle means that nothing moves.
      gl.clearColor(128 / 255, 128 / 255, 0.5, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      flowProgram.use();
      gl.uniform1i(flowProgram.at('picture'), 0);
      for (const { key, at: [east, north, half] } of flows) {
        const flow = loaded.get(key);
        if (!flow) continue;
        flow.used = now;
        gl.bindTexture(gl.TEXTURE_2D, flow.texture);
        gl.uniform1f(flowProgram.at('opacity'), smooth((now - flow.since) / 900));
        quad(flowProgram, x(east - half), y(north + half), half * 2 * pixelScale, -half * 2 * pixelScale);
      }
      gl.viewport(0, 0, width, height);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.BLEND);
      sceneProgram.use();
      gl.uniform4f(sceneProgram.at('area'), -1, -1, 2, 2);
      for (const [unit, [name, bound]] of ([['scene', scene], ['where', where], ['grainMap', grain], ['motion', motion]] as const).entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, bound);
        gl.uniform1i(sceneProgram.at(name), unit);
      }
      const speed = lastScale > 0 && seconds > 0 ? Math.abs(Math.log2(view.scale / lastScale)) / seconds : 0;
      lastScale = view.scale;
      rush += (Math.min(1, speed / 3) - rush) * Math.min(1, seconds * 5);
      gl.uniform2f(sceneProgram.at('pixels'), width, height);
      gl.uniform3f(sceneProgram.at('camera'), view.east, view.north, 1 / pixelScale);
      gl.uniform1f(sceneProgram.at('level'), level);
      gl.uniform1f(sceneProgram.at('time'), clock);
      gl.uniform1f(sceneProgram.at('ratio'), ratio);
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
      carry(view, clock, still);
      flash(view, clock, still);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      const [east, north] = wandererAt(clock);
      // Its picture carries the cloud it stands in, wide enough to be found from afar.
      const span = Math.max(104 * ratio, Math.min(560 * pixelScale, 900 * ratio));
      pictureProgram.use();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wanderer);
      gl.uniform1i(pictureProgram.at('picture'), 0);
      gl.uniform1f(pictureProgram.at('opacity'), 0.93 + 0.05 * Math.sin(clock * 0.7));
      quad(pictureProgram, x(east) - span / 2, y(north) + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875);
      living.draw({ view, width, height, ratio, clock, still, pan });
      gl.bindVertexArray(corners);
      const beacon = 1 - smooth((level - 2.4) / 1.7);
      if (beacon > 0) {
        beaconProgram.use();
        gl.uniform2f(beaconProgram.at('pixels'), width, height);
        gl.uniform1f(beaconProgram.at('size'), 46 * ratio);
        for (const [index, [id, { anchor }]] of Object.entries(SITES).entries()) {
          const [e, n] = anchor ?? SITES[id].view;
          gl.uniform3f(beaconProgram.at('hue'), ...PLACE_MOTES[id].hue);
          gl.uniform1f(beaconProgram.at('amount'), beacon * (0.34 + 0.12 * Math.sin(clock * 0.9 + index * 2.4)));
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
