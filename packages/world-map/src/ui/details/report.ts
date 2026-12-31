import type { Result, Snapshot } from './contract';
import { side, tiles } from './inputs';

export type State = 'idle' | 'working' | 'stopped' | 'done';
export type Runtime = Snapshot | 'pending' | 'unavailable';

export function environment() {
  return {
    browser: navigator.userAgent, secure: window.isSecureContext,
    viewport: [window.innerWidth, window.innerHeight], pixelRatio: window.devicePixelRatio,
    capabilities: {
      WebGPU: 'gpu' in navigator, WebGL2: typeof WebGL2RenderingContext !== 'undefined',
      Worker: typeof Worker !== 'undefined', OffscreenCanvas: 'transferControlToOffscreen' in HTMLCanvasElement.prototype,
      createImageBitmap: typeof createImageBitmap === 'function', VideoDecoder: typeof VideoDecoder !== 'undefined',
      VideoFrame: typeof VideoFrame !== 'undefined', Clipboard: typeof navigator.clipboard?.writeText === 'function',
    },
  };
}

// A broken mip can retain many colors in a small patch. Flag a loss of at least
// three quarters of the nonblack coverage relative to the matching uncompressed read.
export const blank = (sample: Extract<Result, { kind: 'sample' }>) =>
  sample.levels.some(({ colors, nonblack, referenceNonblack }) =>
    colors <= 1 || nonblack === 0 || (referenceNonblack !== undefined && nonblack * 4 <= referenceNonblack));

export function verdict(results: readonly Result[]) {
  const samples = results.filter((item) => item.kind === 'sample');
  if (results.some((item) => item.kind === 'failure' || (item.kind === 'blocks' && item.different > 0))) return 'failure';
  if (results.some((item) => item.kind === 'blocks' && item.empty === item.total)) return 'dark';
  if (samples.some(blank)) return 'dark';
  const final = samples.filter((sample) => sample.stage === 'sampled');
  if (!tiles.every((tile) => final.some((sample) => sample.tile === tile))) return 'failure';
  return final.some((sample) => sample.repeated) ? 'repeated' : 'passed';
}

export function reportFor(page: ReturnType<typeof environment>, runtime: Runtime, status: State | ReturnType<typeof verdict>, results: readonly Result[]) {
  return JSON.stringify({
    source: 'world-map', ...page, runtime, check: status, sampleSize: side, results,
  }, null, 2);
}
