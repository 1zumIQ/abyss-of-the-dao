/** One picture of a film as it is written down: where in the file, whether it stands by itself, and when it shows, in microseconds. */
type Shot = Readonly<{ from: number; length: number; key: boolean; at: number }>;
/** A film as a decoder wants it: what that has to know of all of it, and picture after picture in the order in which they are decoded. */
export type Reel = Readonly<{ description: Uint8Array; shots: readonly Shot[] }>;

/** A box of an MP4 file: its name and where its content lies. */
type Box = Readonly<{ name: string; from: number; to: number }>;
/** Boxes that begin with a version and flags. */
const FULL = 4;
/** What the entry of a film says of its pictures before the boxes in it begin. */
const ENTRY = 78;
/** The box that tells a decoder how it is written, by the kind of film. */
const SAYS: Readonly<Record<string, string>> = { av01: 'av1C', hvc1: 'hvcC' };

/** Reads an MP4 file that holds one film and no sound. */
export function reelOf(file: ArrayBuffer): Reel {
  const data = new DataView(file);
  const nameAt = (at: number) => String.fromCharCode(...new Uint8Array(file, at, 4));
  const within = ({ from, to }: Pick<Box, 'from' | 'to'>): Box[] => {
    const boxes: Box[] = [];
    for (let at = from; at + 8 <= to;) {
      const short = data.getUint32(at);
      const [head, size] = short === 1 ? [16, Number(data.getBigUint64(at + 8))] : [8, short === 0 ? to - at : short];
      if (size < head) break;
      boxes.push({ name: nameAt(at + 4), from: at + head, to: at + size });
      at += size;
    }
    return boxes;
  };
  const find = (box: Pick<Box, 'from' | 'to'>, ...path: readonly string[]) => path.reduce<Pick<Box, 'from' | 'to'> | undefined>((inside, name) => inside && within(inside).find((each) => each.name === name), box);
  const need = (box: Pick<Box, 'from' | 'to'>, ...path: readonly string[]) => {
    const found = find(box, ...path);
    if (!found) throw new Error(`The film has no ${path.join('/')}`);
    return found;
  };
  /** The rows of a table, each of so many numbers. */
  const rows = (box: Pick<Box, 'from'> | undefined, wide: number, head = FULL) => (box ? Array.from({ length: data.getUint32(box.from + head) }, (_, row) => (
    Array.from({ length: wide }, (__, column) => data.getUint32(box.from + head + 4 + (row * wide + column) * 4))
  )) : []);
  /** What a table says of each picture, where each of its rows holds for as many as it begins with. */
  const each = (table: readonly (readonly number[])[]) => table.flatMap(([times, value]) => Array.from({ length: times }, () => value));

  const track = need({ from: 0, to: file.byteLength }, 'moov', 'trak', 'mdia');
  const table = need(track, 'minf', 'stbl');
  const [entry] = within({ from: need(table, 'stsd').from + FULL + 4, to: need(table, 'stsd').to });
  const { from: says, to: ends } = need({ from: entry.from + ENTRY, to: entry.to }, SAYS[entry.name] ?? entry.name);
  const clock = need(track, 'mdhd').from;
  const ticks = data.getUint32(clock + (data.getUint8(clock) === 1 ? 20 : 12));

  const sizes = (() => {
    const { from } = need(table, 'stsz');
    const alike = data.getUint32(from + FULL);
    return Array.from({ length: data.getUint32(from + FULL + 4) }, (_, index) => alike || data.getUint32(from + FULL + 8 + index * 4));
  })();
  const chunks = rows(need(table, 'stco'), 1).map(([at]) => at);
  const packs = rows(need(table, 'stsc'), 3);
  const keys = find(table, 'stss');
  const byThemselves = new Set(rows(keys, 1).map(([number]) => number - 1));
  const lasting = each(rows(need(table, 'stts'), 2));
  const later = each(rows(find(table, 'ctts'), 2)).map((ticksLater) => ticksLater | 0);

  let [shot, decoded] = [0, 0];
  const shots: Shot[] = [];
  for (const [index, chunk] of chunks.entries()) {
    let from = chunk;
    const pack = packs.filter(([first]) => first <= index + 1).at(-1)?.[1] ?? 0;
    for (let count = 0; count < pack; count += 1) {
      const length = sizes[shot];
      shots.push({ from, length, key: !keys || byThemselves.has(shot), at: decoded + (later[shot] ?? 0) });
      from += length;
      decoded += lasting[shot];
      shot += 1;
    }
  }
  const first = Math.min(...shots.map(({ at }) => at));
  return { description: new Uint8Array(file.slice(says, ends)), shots: shots.map(({ at, ...rest }) => ({ ...rest, at: Math.round(((at - first) * 1_000_000) / ticks) })) };
}
