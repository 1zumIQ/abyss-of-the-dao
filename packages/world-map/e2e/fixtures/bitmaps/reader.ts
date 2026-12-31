import { colourOf } from './colour';

/** Takes sheets as the map does and says when it has each. What they show it tells once it is asked: looking at one before would keep it as it is. */
const sheets: ImageBitmap[] = [];
globalThis.addEventListener('message', ({ data }: MessageEvent<ImageBitmap | 'read'>) => {
  globalThis.postMessage(data === 'read' ? sheets.map(colourOf) : sheets.push(data));
});
