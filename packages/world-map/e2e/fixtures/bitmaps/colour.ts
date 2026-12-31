/** Pixels along a side of every picture. */
const SIDE = 512;
export type Colour = readonly number[];

/** A canvas of one colour, on the page as the map's sheets are. */
export function painted(colour: Colour) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [SIDE, SIDE];
  const context = canvas.getContext('2d')!;
  context.fillStyle = `rgb(${colour.join(' ')})`;
  context.fillRect(0, 0, SIDE, SIDE);
  return canvas;
}

export function colourOf(picture: ImageBitmap): Colour {
  const context = new OffscreenCanvas(1, 1).getContext('2d')!;
  context.drawImage(picture, 0, 0);
  return [...context.getImageData(0, 0, 1, 1).data.subarray(0, 3)];
}
