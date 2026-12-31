/** Only the two public overview images are checked. No image data goes into a copied report. */
export const tiles = ['0-0-0', '0-0--1'] as const;
export const side = 128;
export const stages = ['decoded', 'uploaded', 'compressed', 'sampled'] as const;
export const renderers = ['WebGPU', 'WebGL 2'] as const;
