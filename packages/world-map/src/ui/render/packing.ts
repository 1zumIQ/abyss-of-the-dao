import type { Keeping } from '../art/index';

/** Pixels along a side of a block, which a graphics card reads as a whole. */
export const BLOCK = 4;
/** Every way of keeping a picture that takes less than all of its pixels. */
export type Packed = Exclude<Keeping, 'exact'>;
/** Ways to write a block, which `shaders/packing.ts` tells apart: the first two for desktops, the others for phones. */
export type Way = 'bc7' | 'bc4' | 'astc' | 'eac';
/** How such a picture lies on the graphics card: the bytes of a block, and how many of the channels stand side by side, each packed by itself. */
export type Packing = Readonly<{ way: Way; bytes: 8 | 16; channels: 1 | 3 }>;
type Family = Readonly<Record<Packed, Packing>>;

const familyOf = (colours: Way, channel: Way) => ({
  packed: { way: colours, bytes: 16, channels: 1 }, apart: { way: channel, bytes: 8, channels: 3 }, grey: { way: channel, bytes: 8, channels: 1 },
}) as const satisfies Family;
/** What desktops read, and phones. */
export const FAMILIES = { desktop: familyOf('bc7', 'bc4'), mobile: familyOf('astc', 'eac') } as const;

/** The map prepares every packing. A single-purpose worker asks only for the pictures it uses. */
export function packersFor<T>(table: Readonly<Record<Packed, T>>, only?: Packed) {
  return only ? [[only, table[only]] as const] : Object.entries<T>(table);
}

const bytesOf = ({ bytes, channels }: Packing) => (bytes * channels) / BLOCK ** 2;
/** Bytes that a pixel takes in each way of keeping it. Both families take as many. */
export const PACKED_BYTES: Readonly<Record<Keeping, number>> = { exact: 4, packed: bytesOf(FAMILIES.desktop.packed), apart: bytesOf(FAMILIES.desktop.apart), grey: bytesOf(FAMILIES.desktop.grey) };

/** Every channel must end on a whole block at every mip, including non-power-of-two sheets. */
export function channelLevels(width: number) {
  let count = 1;
  for (let pixels = width / 2; pixels >= BLOCK && pixels % BLOCK === 0; pixels /= 2) count++;
  return count;
}

/** The blocks of each level of a picture that has so many: how many lie in a row, over all channels, and how many rows there are. */
export function blocksIn({ width, height }: Readonly<{ width: number; height: number }>, levels: number, { channels }: Packing) {
  return Array.from({ length: channels > 1 ? channelLevels(width) : levels }, (_, level) => {
    const [own, up] = [width, height].map((side) => Math.ceil(Math.max(side >> level, 1) / BLOCK));
    return { level, across: own * channels, up };
  });
}
