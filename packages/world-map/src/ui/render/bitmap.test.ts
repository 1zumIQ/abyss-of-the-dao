import { afterEach, expect, it, vi } from 'vitest';
import { Bitmap } from '../../../testing/map';

afterEach(() => { vi.unstubAllGlobals(); });

it.each([
  ['Safari on a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15', true],
  ['Chrome on an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0.7827.55 Mobile/15E148 Safari/604.1', true],
  ['Edge on Android', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36 EdgA/149.0.0.0', false],
  ['Firefox', 'Mozilla/5.0 (X11; Linux x86_64; rv:152.0) Gecko/20100101 Firefox/152.0', false],
])('gives a bitmap away from %s, and only WebKit pays for a copy', async (_, userAgent, copied) => {
  vi.stubGlobal('navigator', { userAgent });
  vi.resetModules();
  const { sendBitmap } = await import('./bitmap');
  const sheet = new Bitmap(8);
  const close = vi.spyOn(sheet, 'close');
  let moved: Transferable[] | undefined;
  sendBitmap({ postMessage(_message, { transfer }) { moved = transfer; } }, { sheet }, sheet);
  expect(moved).toEqual(copied ? [] : [sheet]);
  expect(close).toHaveBeenCalled();
});
