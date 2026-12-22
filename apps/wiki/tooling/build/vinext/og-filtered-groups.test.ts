// @vitest-environment node

import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';

type Rendered = Readonly<{ width: number; height: number; pixels: Uint8Array; free(): void }>;
type Resvg = new (svg: string) => Readonly<{ render(): Rendered; free(): void }>;
type OgRenderer = Readonly<{
  resvg: Readonly<{ Resvg: Resvg }>;
  isolate(svg: string, resvg: Readonly<{ Resvg: Resvg }>): string;
}>;

/** Loads the installed renderer's own resvg and its patched step, which it does not export. */
async function loadOgRenderer(): Promise<OgRenderer> {
  const vinext = createRequire(realpathSync(resolve(import.meta.dirname, '../../../node_modules/vinext/package.json')));
  const directory = dirname(vinext.resolve('@vercel/og/package.json'));
  const source = readFileSync(resolve(directory, 'dist/index.edge.js'), 'utf8');
  const start = source.indexOf('// node_modules/.pnpm/@resvg+resvg-wasm');
  // The Worker module imports follow it; Node reads the wasm itself.
  const end = source.lastIndexOf('\n', source.indexOf('./yoga.wasm?module'));
  const step = source.slice(source.indexOf('// DaoYuan patch:'), source.indexOf('async function render(satori'));
  // The bundle's own export helper, which its resvg section calls.
  const helpers = 'var __export = (target, all) => { for (const name in all) Object.defineProperty(target, name, { get: all[name], enumerable: true }); };';
  const bundle = await build({
    stdin: {
      contents: `${helpers}\n${source.slice(start, end)}\n${step}\nexport { resvg_wasm_exports as resvg, isolateFilteredGroups as isolate, initWasm };`,
      loader: 'js',
    },
    bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  const renderer = await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0]!.contents).toString('base64')}`
  ) as OgRenderer & { initWasm(wasm: Uint8Array): Promise<void> };
  await renderer.initWasm(readFileSync(resolve(directory, 'dist/resvg.wasm')));
  return renderer;
}

const shadow = (id: string, deviation: number) => `<defs><filter id="${id}" x="-30%" y="-40%" width="160%" height="180%"><feGaussianBlur stdDeviation="${deviation}" result="b"/><feFlood flood-color="rgba(0, 0, 0, 0.4)" in="SourceGraphic" result="f"/><feComposite in="f" in2="b" operator="in"/></filter></defs>`;
const textShadow = (id: string) => `<defs><filter id="${id}" x="-2.29%" y="-3.44%" width="114.58%" height="123.75%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="rgba(0, 0, 0, 0.35)" flood-opacity="1"/></filter></defs>`;
const box = (id: string, x: number, y: number, width: number, height: number) => `<mask id="m-${id}" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="400" height="200" fill="#fff"/><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#000" stroke-width="0"/></mask>${shadow(`s-${id}`, 5)}<g mask="url(#m-${id})" filter="url(#s-${id})" opacity="1"><rect x="${x}" y="${y + 3}" width="${width}" height="${height}" fill="#fff" stroke="#fff" stroke-width="0"/></g><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#1e1f22"/>`;
const card = (body: string) => `<svg width="400" height="200" viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="400" height="200" fill="#2b2d31"/><clipPath id="c"><rect x="0" y="0" width="400" height="200"/></clipPath>${body}</svg>`;
const glyphs = 'M60.5 80.25L90 60.75Q110.3 71 95.5 90.5C80 100.5 70.25 95 60.5 80.25Z';

describe('patched OG rasterization', () => {
  let renderer: OgRenderer;
  beforeAll(async () => { renderer = await loadOgRenderer(); });

  const pixels = (svg: string) => {
    const document = new renderer.resvg.Resvg(svg);
    const rendered = document.render();
    const copy = Buffer.from(rendered.pixels);
    rendered.free();
    document.free();
    return copy;
  };

  it.each([
    ['a box shadow over a flat background', card(box('a', 60, 50, 120, 40))],
    ['shadows that overlap each other', card(box('a', 60, 50, 120, 40) + box('b', 170, 70, 90, 60))],
    ['a shadow cut by the canvas edge', card(box('a', 340, 170, 80, 40))],
    ['a clipped text shadow', card(`${textShadow('t')}<g filter="url(#t)"><g clip-path="url(#c)"><path fill="hsl(207,96%,69%)" d="${glyphs}"/></g></g>`)],
  ])('draws %s with the same pixels', (_name, svg) => {
    const isolated = renderer.isolate(svg, renderer.resvg);

    expect(isolated).toContain('<image x="');
    expect(isolated).not.toContain(' filter="url(');
    expect(pixels(isolated).equals(pixels(svg))).toBe(true);
  });

  it('leaves a group it cannot bound to resvg', () => {
    const relative = card(`${textShadow('t')}<g filter="url(#t)"><path fill="#fff" d="m10,10 h20 v20 z"/></g>`);
    const transformed = card(`${textShadow('t')}<g filter="url(#t)"><path transform="scale(2)" fill="#fff" d="${glyphs}"/></g>`);

    expect(renderer.isolate(relative, renderer.resvg)).toBe(relative);
    expect(renderer.isolate(transformed, renderer.resvg)).toBe(transformed);
  });
});
