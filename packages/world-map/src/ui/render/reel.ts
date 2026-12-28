/** One picture of a film as it is written down: where in the file, whether it stands by itself, and the how manieth it is of those that show. */
type Shot = Readonly<{ from: number; to: number; whole: boolean; number: number }>;
/** A film as a decoder wants it: what that has to know of all of it, and picture after picture in the order in which they are decoded. */
export type Reel = Readonly<{ description: Uint8Array; shots: readonly Shot[] }>;

/** How many bytes of a file have to be there for all of its pictures. */
export const lengthOf = ({ shots }: Reel) => Math.max(...shots.map(({ to }) => to));

/** Where the content of a box lies in the file. */
type Room = Readonly<{ from: number; to: number }>;
/** The length and the name with which a box begins, the version and the flags that many have after that, and what the entry of a film says of its pictures before the boxes in it begin. */
const [HEAD, VERSION, ENTRY] = [8, 4, 78];
/** The box that tells a decoder how a film is written, by its kind. */
const SETUP: Readonly<Record<string, string>> = { av01: 'av1C', hvc1: 'hvcC' };

/** Reads an MP4 file that holds one film and no sound. What it says of that stands before the pictures, so they can be decoded while the rest of the file is on its way. Gives nothing while that has not come. */
export function reelOf(file: Uint8Array, come = file.length): Reel | undefined {
  const data = new DataView(file.buffer, file.byteOffset, come);
  const number = (at: number) => data.getUint32(at);
  /** The boxes in a room that have come as a whole. */
  const within = ({ from, to }: Room) => {
    const boxes = new Map<string, Room>();
    for (let at = from; at + HEAD <= Math.min(to, come);) {
      const end = at + number(at);
      if (end < at + HEAD || end > come) break;
      boxes.set(String.fromCharCode(...file.subarray(at + 4, at + HEAD)), { from: at + HEAD, to: end });
      at = end;
    }
    return boxes;
  };
  const inside = (room: Room, ...path: readonly string[]) => path.reduce((outer, name) => {
    const box = within(outer).get(name);
    if (!box) throw new Error(`The film has no ${path.join('/')}`);
    return box;
  }, room);

  const film = within({ from: 0, to: come }).get('moov');
  if (!film) return undefined;
  const table = inside(film, 'trak', 'mdia', 'minf', 'stbl');
  const tables = within(table);
  /** The rows of a table, each of so many numbers. */
  const rows = (name: string, wide: number, skips = 0) => {
    const box = tables.get(name);
    if (!box) return [];
    const from = box.from + VERSION + skips;
    return Array.from({ length: number(from) }, (_, row) => Array.from({ length: wide }, (__, column) => number(from + 4 + (row * wide + column) * 4)));
  };
  /** What a table says of each picture, where each of its rows holds for as many as it begins with. */
  const each = (name: string) => rows(name, 2).flatMap(([times, value]) => Array.from({ length: times }, () => value | 0));

  const list = inside(table, 'stsd');
  const [[kind, entry]] = within({ from: list.from + VERSION + 4, to: list.to });
  const setup = inside({ from: entry.from + ENTRY, to: entry.to }, SETUP[kind] ?? kind);
  const sizes = rows('stsz', 1, 4).map(([size]) => size);
  const [chunks, packs] = [rows('stco', 1), rows('stsc', 3)];
  const byThemselves = new Set(rows('stss', 1).map(([at]) => at - 1));
  const later = each('ctts');
  const lasting = each('stts');

  let decoded = 0;
  const shots: { from: number; to: number; whole: boolean; at: number }[] = [];
  for (const [index, [chunk]] of chunks.entries()) {
    let from = chunk;
    const pack = packs.filter(([first]) => first <= index + 1).at(-1)?.[1] ?? 0;
    for (let count = 0; count < pack; count += 1) {
      const shot = shots.length;
      const to = from + sizes[shot];
      shots.push({ from, to, whole: byThemselves.has(shot), at: decoded + (later[shot] ?? 0) });
      from = to;
      decoded += lasting[shot];
    }
  }
  // They are counted and not timed: a file may tell a thirtieth of a second only roughly.
  const order = shots.map(({ at }) => at).sort((a, b) => a - b);
  return {
    description: file.slice(setup.from, setup.to),
    shots: shots.map(({ at, ...shot }) => ({ ...shot, number: order.indexOf(at) })),
  };
}
