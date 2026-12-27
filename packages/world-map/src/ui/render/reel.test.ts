import { expect, it } from 'vitest';
import { openReel } from './reel';

/** An element of the file: its name, its length in two bytes, and what is in it. */
const element = (name: readonly number[], ...content: readonly number[]) => [...name, 0x40 | (content.length >> 8), content.length & 0xff, ...content];
const [SEGMENT, TRACKS, TRACK, CLUSTER, GROUP] = [[0x18, 0x53, 0x80, 0x67], [0x16, 0x54, 0xae, 0x6b], [0xae], [0x1f, 0x43, 0xb6, 0x75], [0xa0]];
const [HEADER, TIME, SETUP, SIMPLE_BLOCK, BLOCK] = [[0x1a, 0x45, 0xdf, 0xa3], [0xe7], [0x63, 0xa2], [0xa3], [0xa1]];
/** Track 1, a time of two bytes, flags, then the frame. */
const block = (time: number, flags: number, ...frame: readonly number[]) => [0x81, (time >> 8) & 0xff, time & 0xff, flags, ...frame];

it('finds the frames of a film in their order, what its decoder has to know first', () => {
  const long = Array.from({ length: 300 }, (_, index) => index % 251);
  const { frames, description } = openReel(Uint8Array.from([
    ...element(HEADER, 1, 2, 3),
    ...element(SEGMENT,
      ...element(TRACKS, ...element(TRACK, ...element(SETUP, 7, 8, 9))),
      ...element(CLUSTER, ...element(TIME, 0), ...element(SIMPLE_BLOCK, ...block(0, 0x80, ...long)), ...element(SIMPLE_BLOCK, ...block(300, 0, 5))),
      ...element(CLUSTER, ...element(TIME, 1, 9), ...element(GROUP, ...element(BLOCK, ...block(-3, 0, 6, 6))))),
  ]));
  expect(frames.map(({ whole, time, data }) => [whole, time, [...data]])).toEqual([[true, 0, long], [false, 300, [5]], [false, 262, [6, 6]]]);
  expect([...description ?? []]).toEqual([7, 8, 9]);
});
