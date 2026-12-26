/** The frames of a film in the order in which they are decoded, each with its time in milliseconds. One that is `whole` needs none before it. */
export type Frames = readonly Readonly<{ whole: boolean; time: number; data: Uint8Array }>[];

/** Elements of a Matroska file, of which WebM is one kind: those to look into, and those that are wanted. */
const [SEGMENT, TRACKS, TRACK, CLUSTER, GROUP] = [0x18538067, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0];
const [SETUP, TIME, SIMPLE_BLOCK, BLOCK] = [0x63a2, 0xe7, 0xa3, 0xa1];
/** What is attached to a film: a list of files, one of them, and its bytes. */
const [ATTACHMENTS, ATTACHED, BYTES] = [0x1941a469, 0x61a7, 0x465c];
/** Before a frame stand its track, its time from that of its cluster and its flags. */
const BLOCK_HEAD = 4;

/** Reads a file with one film in it. An element is its name, its length and so many bytes, which may hold more elements. */
export function openReel(file: Uint8Array): Readonly<{
  frames: Frames;
  /** What a decoder has to know before the first frame, where its format keeps that apart. */
  description?: Uint8Array;
  attached?: Uint8Array;
}> {
  const frames: { whole: boolean; time: number; data: Uint8Array }[] = [];
  let begins = 0;
  let description: Uint8Array | undefined;
  let attached: Uint8Array | undefined;
  let at = 0;
  /** A number that tells in its first byte how many follow. A name keeps that mark. */
  const number = (named: boolean) => {
    const first = file[at];
    const length = Math.clz32(first) - 23;
    let value = named ? first : first & (0xff >> length);
    for (let next = at + 1; next < at + length; next += 1) value = value * 256 + file[next];
    at += length;
    return value;
  };
  while (at < file.length) {
    const [name, length] = [number(true), number(false)];
    if ([SEGMENT, TRACKS, TRACK, CLUSTER, GROUP, ATTACHMENTS, ATTACHED].includes(name)) continue;
    const data = file.subarray(at, at + length);
    if (name === SETUP) description = data;
    if (name === BYTES) attached = data;
    if (name === TIME) begins = data.reduce((sum, byte) => sum * 256 + byte, 0);
    // Only a simple block tells whether it is whole. What stands in a group is not.
    if (name === SIMPLE_BLOCK || name === BLOCK) {
      const [, high, low, flags] = data;
      frames.push({ whole: name === SIMPLE_BLOCK && flags >= 0x80, time: begins + ((high << 24) >> 16 | low), data: data.subarray(BLOCK_HEAD) });
    }
    at += length;
  }
  return { frames, description, attached };
}

/** Of how many parts of its unit each number of a row of `drop` tells, as whole numbers of 16 bits. */
const DROP_STEPS = [6, 6, 6, 6, 6, 6, 4096, 4096, 1800, 1800, 32767];
/** The drops that go with a film. */
export function dropsOf(attached: Uint8Array): Float32Array {
  const numbers = new DataView(attached.buffer, attached.byteOffset, attached.byteLength);
  return Float32Array.from({ length: attached.byteLength / 2 }, (_, index) => numbers.getInt16(index * 2, true) / DROP_STEPS[index % DROP_STEPS.length]);
}
