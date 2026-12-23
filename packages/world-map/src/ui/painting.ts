import { createLifetime, type Lifetime } from '@daoyuan/effect-kit/lifetime';
import { liveRunner } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { effectsUrl, FINEST_LEVEL, ORIGIN, TILE_PIXELS, TILE_UNITS, tileUrl, wandererUrl } from './art/index';
import { SITES, wandererAt } from './art/sites';
import { EFFECTS, PLACE_MOTES, weatherAt, type Motes } from './atmosphere';
import type { View } from './camera';
import { BEACON, MOTE, MOTES, RECTANGLE, SCENE, TILE } from './shaders';

type Tile = Readonly<{ key: string; level: number; west: number; north: number; units: number; url: string }>;
type Loaded = { texture: WebGLTexture; since: number; used: number };

const LOADING = 10;
const UPLOADS_PER_FRAME = 2;
const RETRY_MS = 5000;
/** Tiles kept beyond those on screen, at 6 MB of graphics memory each. */
const SPARE_TILES = 14;
const SEEDS = 260;
/** A level fades in over half a doubling, before the coarser one under it looks soft. */
const FADE_FROM = 0.74;
const smooth = (value: number) => { const t = Math.min(1, Math.max(0, value)); return t * t * (3 - 2 * t); };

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

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const linked = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL refused a shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`World map shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(linked, shader);
  }
  gl.bindAttribLocation(linked, 0, vertex === MOTES ? 'seed' : 'corner');
  gl.linkProgram(linked);
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => { gl.useProgram(linked); },
    at(name: string) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(linked, name));
      return places.get(name) ?? null;
    },
  };
}

type Frame = Readonly<{
  now: number;
  /** Since the last frame. */
  seconds: number;
  /** The scene's own clock, which every effect and 天机阁 follow. */
  clock: number;
  /** The reader asked for less motion: nothing moves by itself. */
  still: boolean;
  /** The place the camera is at. */
  near: string | null;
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
  const [tileProgram, sceneProgram, moteProgram, beaconProgram] = [program(gl, RECTANGLE, TILE), program(gl, RECTANGLE, SCENE), program(gl, MOTES, MOTE), program(gl, BEACON, MOTE)];

  const buffer = (size: number, data: Float32Array) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, size, gl.FLOAT, false, 0, 0);
    return array;
  };
  const corners = buffer(2, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
  const seeds = buffer(4, Float32Array.from({ length: SEEDS * 4 }, () => Math.random()));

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

  const scene = texture(gl.CLAMP_TO_EDGE, gl.LINEAR_MIPMAP_LINEAR);
  const target = gl.createFramebuffer();
  let [width, height, ratio] = [1, 1, 1];

  const loaded = new Map<string, Loaded>();
  const loading = new Map<string, Lifetime>();
  const arrived: { key: string; bitmap: ImageBitmap }[] = [];
  /** When a tile failed to load; it is asked for again later. */
  const failed = new Map<string, number>();
  let prepared: readonly Tile[] = [];

  /** The tiles a view shows, coarse to fine. */
  function tilesOf({ east, north, scale }: View): Tile[] {
    const finest = Math.min(FINEST_LEVEL, Math.max(0, Math.floor(Math.log2((scale * ratio) / 0.08) + FADE_FROM)));
    const [halfWidth, halfHeight] = [width / 2 / ratio / scale, height / 2 / ratio / scale];
    const tiles: Tile[] = [];
    for (let level = 0; level <= finest; level += 1) {
      const units = TILE_UNITS / 2 ** level;
      const column = (value: number) => Math.floor((value - ORIGIN.west) / units);
      const row = (value: number) => Math.floor((ORIGIN.north - value) / units);
      for (let j = row(north + halfHeight); j <= row(north - halfHeight); j += 1) {
        for (let i = column(east - halfWidth); i <= column(east + halfWidth); i += 1) {
          const url = tileUrl(level, i, j);
          if (url) tiles.push({ key: `${level}/${i}/${j}`, level, west: ORIGIN.west + i * units, north: ORIGIN.north - j * units, units, url });
        }
      }
    }
    return tiles;
  }

  function load(wanted: readonly Tile[], now: number) {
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
      gl.texStorage2D(gl.TEXTURE_2D, Math.log2(TILE_PIXELS) + 1, gl.RGBA8, TILE_PIXELS, TILE_PIXELS);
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

  const quad = (x: number, y: number, w: number, h: number) => {
    gl.uniform4f(tileProgram.at('area'), (x / width) * 2 - 1, (y / height) * 2 - 1, (w / width) * 2, (h / height) * 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  function drawMotes(motes: Motes, amount: number, around: readonly [x: number, y: number, radius: number], pan: readonly [x: number, y: number]) {
    gl.uniform3f(moteProgram.at('hue'), ...motes.hue);
    gl.uniform1f(moteProgram.at('solid'), motes.solid ?? 0);
    gl.uniform1f(moteProgram.at('slender'), motes.slender ?? 0);
    gl.uniform1f(moteProgram.at('size'), motes.size);
    gl.uniform1f(moteProgram.at('sway'), motes.sway ?? 0);
    gl.uniform1f(moteProgram.at('spin'), motes.spin ?? 0);
    gl.uniform1f(moteProgram.at('amount'), amount);
    gl.uniform2f(moteProgram.at('speed'), ...motes.speed);
    gl.uniform2f(moteProgram.at('pan'), pan[0] * ratio, -pan[1] * ratio);
    gl.uniform3f(moteProgram.at('around'), ...around);
    gl.drawArrays(gl.POINTS, 0, motes.count);
  }

  let rush = 0;
  let lastScale = 0;
  let air: { motes: Motes; amount: number } | null = null;
  let company: { id: string; amount: number } | null = null;

  return {
    resize(cssWidth, cssHeight, nextRatio) {
      ratio = nextRatio;
      [width, height] = [Math.max(1, Math.round(cssWidth * ratio)), Math.max(1, Math.round(cssHeight * ratio))];
      canvas.width = width;
      canvas.height = height;
      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
    },
    prepare(view) { prepared = tilesOf(view); },
    draw(view, { now, seconds, clock, still, near, pan }) {
      if (gl.isContextLost()) return false;
      const tiles = tilesOf(view);
      // A prepared tile is asked for once; after that it stays only as long as others do.
      prepared = prepared.filter(({ key }) => !loaded.has(key) && !failed.has(key));
      load([...tiles, ...prepared], now);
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
      for (const tile of tiles) {
        const paint = loaded.get(tile.key);
        if (!paint) continue;
        paint.used = now;
        const opacity = smooth((now - paint.since) / 280) * (tile.level === 0 ? 1 : smooth((level - tile.level + FADE_FROM) / 0.5));
        if (opacity <= 0) continue;
        gl.bindTexture(gl.TEXTURE_2D, paint.texture);
        gl.uniform1f(tileProgram.at('opacity'), opacity);
        // Rows run south and textures run down, so the tile is drawn from its north edge.
        quad(x(tile.west), y(tile.north), tile.units * pixelScale, -tile.units * pixelScale);
      }
      const [east, north] = wandererAt(clock);
      // Its picture carries the cloud it stands in, wide enough to be found from afar.
      const span = Math.max(104 * ratio, Math.min(560 * pixelScale, 900 * ratio));
      gl.bindTexture(gl.TEXTURE_2D, wanderer);
      gl.uniform1f(tileProgram.at('opacity'), 0.93 + 0.05 * Math.sin(clock * 0.7));
      quad(x(east) - span / 2, y(north) + span * 0.46 + Math.sin(clock * 0.5) * span * 0.012, span, -span * 0.875);

      gl.bindTexture(gl.TEXTURE_2D, scene);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.BLEND);
      sceneProgram.use();
      gl.uniform4f(sceneProgram.at('area'), -1, -1, 2, 2);
      for (const [unit, [name, bound]] of ([['scene', scene], ['where', where], ['grainMap', grain]] as const).entries()) {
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
      const shown = EFFECTS.map((effect) => ({ effect, px: x(effect.at[0]), py: y(effect.at[1]), radius: effect.radius * pixelScale }))
        .filter(({ px, py, radius }) => radius > 9 * ratio && px > -radius && py > -radius && px < width + radius && py < height + radius)
        .sort((a, b) => b.radius - a.radius).slice(0, 8);
      const [placed, tints] = [new Float32Array(32), new Float32Array(32)];
      for (const [index, { effect, px, py, radius }] of shown.entries()) {
        placed.set([px, py, radius, effect.kind], index * 4);
        tints.set([...effect.hue, effect.strength], index * 4);
      }
      gl.uniform4fv(sceneProgram.at('place'), placed);
      gl.uniform4fv(sceneProgram.at('tint'), tints);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.enable(gl.BLEND);
      const beacon = 1 - smooth((level - 2.4) / 1.7);
      if (beacon > 0) {
        beaconProgram.use();
        gl.uniform2f(beaconProgram.at('pixels'), width, height);
        gl.uniform1f(beaconProgram.at('size'), 46 * ratio);
        gl.uniform1f(beaconProgram.at('solid'), 0);
        gl.uniform1f(beaconProgram.at('slender'), 0);
        for (const [index, [id, { anchor }]] of Object.entries(SITES).entries()) {
          const [e, n] = anchor ?? SITES[id].view;
          gl.uniform3f(beaconProgram.at('hue'), ...PLACE_MOTES[id].hue);
          gl.uniform1f(beaconProgram.at('amount'), beacon * (0.34 + 0.12 * Math.sin(clock * 0.9 + index * 2.4)));
          gl.uniform2f(beaconProgram.at('spot'), x(e), y(n));
          gl.drawArrays(gl.POINTS, 0, 1);
        }
      }
      if (!still) {
        const step = Math.min(1, seconds * 1.6);
        const weather = weatherAt(view.east, view.north);
        if (air?.motes === weather) air = weather && { motes: weather, amount: air.amount + (smooth((level - 2.2) / 1.8) * 0.85 - air.amount) * step };
        else air = air && air.amount > 0.03 ? { ...air, amount: air.amount * (1 - step) } : weather && { motes: weather, amount: 0 };
        if (company?.id === near) company = near === null ? null : { id: near, amount: company.amount + (1 - company.amount) * step };
        else company = company && company.amount > 0.03 ? { ...company, amount: company.amount * (1 - step) } : near === null ? null : { id: near, amount: 0 };
        gl.bindVertexArray(seeds);
        moteProgram.use();
        gl.uniform2f(moteProgram.at('pixels'), width, height);
        gl.uniform1f(moteProgram.at('time'), clock);
        gl.uniform1f(moteProgram.at('ratio'), ratio);
        if (air && air.amount > 0.01) drawMotes(air.motes, air.amount, [0, 0, 0], pan);
        const motes = company && PLACE_MOTES[company.id];
        if (company && motes) {
          const [e, n, half] = SITES[company.id].view;
          drawMotes(motes, company.amount, [x(e), y(n), half * pixelScale], pan);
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
