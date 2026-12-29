import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Writes the installed `@vercel/og` edge build as a module Wrangler can
 * bundle. The package expects a framework's loader for its HarfBuzz glue,
 * which picks a browser or Node host at run time, fetches `hb.wasm` by URL
 * and compiles a small WASM module for every callback. Workers have no such
 * files and forbid compiling WASM, so this step imports each binary instead.
 *
 * Every edit names one exact place in the pinned build and fails when the
 * place is missing or repeated, so an upgrade stops the build, not an image.
 */

const VALUE_TYPES = { i: 0x7f, j: 0x7e, f: 0x7d, d: 0x7c } as const;
const LETTERS = new Map(Object.entries(VALUE_TYPES).map(([letter, code]) => [code as number, letter]));
const TYPE_SECTION = 1;

/** The function types a WASM binary declares, as Emscripten signatures: the result or `v`, then the parameters. */
export function wasmSignatures(wasm: Uint8Array): string[] {
  let offset = 8;
  const readU32 = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = wasm[offset++]!;
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value >>> 0;
    }
  };
  const readTypes = (): string => (
    Array.from({ length: readU32() }, () => LETTERS.get(wasm[offset++]!) ?? '?').join('')
  );
  const signatures = new Set<string>();
  while (offset < wasm.length) {
    const section = wasm[offset++];
    const end = readU32() + offset;
    if (section === TYPE_SECTION) {
      for (let count = readU32(); count > 0; count -= 1) {
        offset += 1; // The form byte of a function type.
        const parameters = readTypes();
        const results = readTypes();
        if (results.length <= 1 && !`${results}${parameters}`.includes('?')) signatures.add(`${results || 'v'}${parameters}`);
      }
    }
    offset = end;
  }
  return [...signatures];
}

/** The module Emscripten compiles to pass a JavaScript function as a callback: imported as `e.f`, exported as `f`. */
export function callbackModule(signature: string): Uint8Array<ArrayBuffer> {
  const [result, ...parameters] = Array.from(signature, (letter) => VALUE_TYPES[letter as keyof typeof VALUE_TYPES]);
  const type = [0x60, parameters.length, ...parameters, ...(result === undefined ? [0] : [1, result])] as number[];
  return Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    TYPE_SECTION, type.length + 1, 1, ...type,
    2, 7, 1, 1, 0x65, 1, 0x66, 0, 0,
    7, 5, 1, 1, 0x66, 0, 0,
  ]);
}

function replaceOnce(source: string, from: string, to: string): string {
  const parts = source.split(from);
  if (parts.length !== 2) throw new Error(`Expected one "${from}" in @vercel/og, found ${parts.length - 1}`);
  return parts.join(to);
}

/** The edge build with its hosts, binaries and fallback font resolved at build time. */
export function patchEdgeBuild(source: string, signatures: readonly string[]): string {
  const edits: readonly (readonly [string, string])[] = [
    ['var ENVIRONMENT_IS_WEB = typeof window == "object";', 'var ENVIRONMENT_IS_WEB = false;'],
    ['var ENVIRONMENT_IS_WORKER = typeof WorkerGlobalScope != "undefined";', 'var ENVIRONMENT_IS_WORKER = false;'],
    [
      'var ENVIRONMENT_IS_NODE = typeof process == "object" && process.versions?.node && process.type != "renderer";',
      'var ENVIRONMENT_IS_NODE = false;',
    ],
    ['if (Module["instantiateWasm"]) {', 'return receiveInstance(new WebAssembly.Instance(harfbuzzWasm, info));\n          if (false) {'],
    ['var module2 = new WebAssembly.Module(bytes);', 'var module2 = harfbuzzCallbacks[sig.replace(/p/g, "i")];'],
    // Every card brings its own fonts, and a Worker may not fetch while it starts.
    ['fetch(\n  new URL("./Geist-Regular.ttf", import.meta.url)\n).then((res) => res.arrayBuffer())', 'Promise.resolve()'],
    // The provider can answer 200 with HTML containing an SVG icon. Expect its
    // complete SVG root (optionally after an XML declaration) before caching.
    // A missing emoji leaves this card drawable, with neither asset nor PNG stored.
    ['var loadDynamicAsset = ({ emoji }) => {', 'var loadDynamicAsset = ({ emoji, onEmojiUnavailable }) => {'],
    ['loadDynamicAsset({\n      emoji: options.emoji\n    })', 'loadDynamicAsset(options)'],
    [
      'return `data:image/svg+xml;base64,` + btoa(await (await loadEmoji(getIconCode(text), emoji)).text());',
      String.raw`const response = await loadEmoji(getIconCode(text), emoji);
      const svg = await response.text();
      if (!response.ok || !/^\s*(?:<\?xml\s[^?]*\?>\s*)?<svg(?:\s[^<>]*)?>.*<\/svg>\s*$/su.test(svg)) {
        onEmojiUnavailable?.();
        return;
      }
      return "data:image/svg+xml;base64," + btoa(svg);`,
    ],
    ['assetCache.set(key, asset);', 'if (asset) assetCache.set(key, asset);'],
  ];
  const imports = [
    'import harfbuzzWasm from "./hb.wasm";',
    ...signatures.map((signature) => `import callback_${signature} from "./callback-${signature}.wasm";`),
    `const harfbuzzCallbacks = { ${signatures.map((signature) => `${signature}: callback_${signature}`).join(', ')} };`,
  ];
  const patched = edits.reduce((text, [from, to]) => replaceOnce(text, from, to), source);
  return `${imports.join('\n')}\n${patched}`;
}

/** Writes the renderer module and its binaries into `directory`. */
export function prepareRenderer(directory: string): void {
  const og = fileURLToPath(import.meta.resolve('@vercel/og/package.json'));
  const satori = createRequire(createRequire(og).resolve('satori'));
  const harfbuzz = readFileSync(satori.resolve('harfbuzzjs/hb.wasm'));
  const signatures = wasmSignatures(harfbuzz);
  const dist = join(dirname(og), 'dist');

  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'index.js'), patchEdgeBuild(readFileSync(join(dist, 'index.edge.js'), 'utf8'), signatures));
  writeFileSync(join(directory, 'hb.wasm'), harfbuzz);
  for (const name of ['yoga.wasm', 'resvg.wasm']) writeFileSync(join(directory, name), readFileSync(join(dist, name)));
  for (const signature of signatures) writeFileSync(join(directory, `callback-${signature}.wasm`), callbackModule(signature));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareRenderer(resolve(import.meta.dirname, '../../.renderer'));
}
