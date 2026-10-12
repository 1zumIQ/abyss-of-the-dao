import type { Locator } from '@playwright/test';

/** Measure rendered text on solid CSS backgrounds, including transparent layers. */
export async function readTextContrast(locator: Locator) {
  return locator.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
    const style = getComputedStyle(element);
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('Text contrast measurement requires a canvas context');
    type Color = [number, number, number, number];
    function color(value: string): Color {
      context!.clearRect(0, 0, 1, 1);
      context!.fillStyle = value;
      context!.fillRect(0, 0, 1, 1);
      const pixel = context!.getImageData(0, 0, 1, 1).data;
      return [pixel[0], pixel[1], pixel[2], pixel[3] / 255];
    }
    function over(front: Color, back: Color): Color {
      const alpha = front[3] + back[3] * (1 - front[3]);
      if (alpha === 0) return [0, 0, 0, 0];
      const channel = (index: number) => (front[index] * front[3]
        + back[index] * back[3] * (1 - front[3])) / alpha;
      return [channel(0), channel(1), channel(2), alpha];
    }
    let background: Color = [0, 0, 0, 0];
    for (let node: Element | null = element; node && background[3] < 1; node = node.parentElement) {
      const computed = getComputedStyle(node);
      if (computed.backgroundImage !== 'none') throw new Error('Text contrast fixture requires solid backgrounds');
      background = over(background, color(computed.backgroundColor));
    }
    background = over(background, [255, 255, 255, 1]);
    const foreground = over(color(style.color), background);
    function luminance(value: Color): number {
      const linear = value.slice(0, 3).map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
    }
    const light = luminance(foreground);
    const dark = luminance(background);
    return {
      color: style.color,
      backgroundColor: style.backgroundColor,
      ratio: (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05),
    };
  });
}
