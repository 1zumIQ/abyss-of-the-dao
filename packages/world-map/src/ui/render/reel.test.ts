import { expect, it } from 'vitest';
import { dropsOf, openReel } from './reel';

/** An element of the file: its name, its length in two bytes, and what is in it. */
const element = (name: readonly number[], ...content: readonly number[]) => [...name, 0x40 | (content.length >> 8), content.length & 0xff, ...content];
const [SEGMENT, TRACKS, TRACK, CLUSTER, GROUP] = [[0x18, 0x53, 0x80, 0x67], [0x16, 0x54, 0xae, 0x6b], [0xae], [0x1f, 0x43, 0xb6, 0x75], [0xa0]];
const [HEADER, TIME, SETUP, SIMPLE_BLOCK, BLOCK] = [[0x1a, 0x45, 0xdf, 0xa3], [0xe7], [0x63, 0xa2], [0xa3], [0xa1]];
const [ATTACHMENTS, ATTACHED, NAME, BYTES] = [[0x19, 0x41, 0xa4, 0x69], [0x61, 0xa7], [0x46, 0x6e], [0x46, 0x5c]];
/** Track 1, a time of two bytes, flags, then the frame. */
const block = (time: number, flags: number, ...frame: readonly number[]) => [0x81, (time >> 8) & 0xff, time & 0xff, flags, ...frame];

it('finds the frames of a film in their order, what its decoder has to know first and what is attached', () => {
  const long = Array.from({ length: 300 }, (_, index) => index % 251);
  const { frames, description, attached } = openReel(Uint8Array.from([
    ...element(HEADER, 1, 2, 3),
    ...element(SEGMENT,
      ...element(TRACKS, ...element(TRACK, ...element(SETUP, 7, 8, 9))),
      ...element(CLUSTER, ...element(TIME, 0), ...element(SIMPLE_BLOCK, ...block(0, 0x80, ...long)), ...element(SIMPLE_BLOCK, ...block(300, 0, 5))),
      ...element(CLUSTER, ...element(TIME, 1, 9), ...element(GROUP, ...element(BLOCK, ...block(-3, 0, 6, 6))))),
    ...element(ATTACHMENTS, ...element(ATTACHED, ...element(NAME, 65), ...element(BYTES, 4, 5))),
  ]));
  expect(frames.map(({ whole, time, data }) => [whole, time, [...data]])).toEqual([[true, 0, long], [false, 300, [5]], [false, 262, [6, 6]]]);
  expect([...description ?? []]).toEqual([7, 8, 9]);
  expect([...attached ?? []]).toEqual([4, 5]);
});

it('reads where each drop is from, how it flies and when', () => {
  const row = Int16Array.of(-6000, 24000, 60, -60, 0, -3000, 2048, -4096, 1800, 3600, 0);
  // The bytes may begin anywhere in the file.
  const file = new Uint8Array(row.byteLength + 1);
  file.set(new Uint8Array(row.buffer), 1);
  expect([...dropsOf(file.subarray(1))]).toEqual([-1000, 4000, 10, -10, 0, -500, 0.5, -1, 1, 2, 0]);
});
