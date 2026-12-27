/** Films for tests: a file as `reelOf` reads it, and a browser that decodes just as far as a test lets it. */
const words = (...values: readonly number[]) => values.flatMap((value) => [value >>> 24, value >>> 16, value >>> 8, value].map((byte) => byte & 255));
const letters = (name: string) => Array.from(name, (letter) => letter.charCodeAt(0));
/** A box of an MP4 file, and one of those that begin with a version. */
const box = (name: string, ...content: readonly (readonly number[])[]) => { const all = content.flat(); return [...words(all.length + 8), ...letters(name), ...all]; };
const full = (name: string, ...content: readonly (readonly number[])[]) => box(name, words(0), ...content);

/** What such a file tells its decoder. */
export const SAYS = [1, 2, 3, 4];
/** How many bytes a picture has, by its place among those that are decoded. */
export const lengthAt = (index: number) => 10 + (index % 23);
/**
 * An MP4 file with so many pictures in two chunks, each of which is filled with its place in the order in which they are decoded. Every second one shows before the one that is decoded ahead of it, as in films
 * that look both ways. `lasts` is for how many ticks of its clock each of them shows. `pictures` is where they begin: all before that has to be there for a decoder to begin.
 */
export function filmed({ count = 17, entry = 'av01', says = 'av1C', without = '', ticks = 15360, lasts = (_index: number): number => 512 } = {}): Readonly<{ file: Uint8Array<ArrayBuffer>; pictures: number }> {
  const half = Math.floor(count / 2);
  const lengths = Array.from({ length: count }, (_, index) => lengthAt(index));
  /** When each shows and when it is decoded, one picture later at the least. */
  const begins = Array.from({ length: count + 2 }, (_, index) => Array.from({ length: index }, (__, before) => lasts(before)).reduce((sum, ticksOf) => sum + ticksOf, 0));
  const later = lengths.map((_, index) => begins[index + (index === 0 || index === count - 1 && count % 2 === 0 ? 1 : index % 2 === 1 ? 2 : 0)] - begins[index]);
  const sum = (some: readonly number[]) => some.reduce((all, length) => all + length, 0);
  const file = (chunks: readonly number[]) => {
    const tables = {
      stsd: full('stsd', words(1), box(entry, Array.from({ length: 78 }, () => 0), box(says, SAYS))), stts: full('stts', words(count, ...lengths.flatMap((_, index) => [1, lasts(index)]))), ctts: full('ctts', words(count, ...later.flatMap((shift) => [1, shift]))),
      stss: full('stss', words(1, 1)), stsc: full('stsc', words(2, 1, half, 1, 2, count - half, 1)), stsz: full('stsz', words(0, count, ...lengths)), stco: full('stco', words(chunks.length, ...chunks)),
    };
    const table = box('stbl', ...Object.entries(tables).filter(([name]) => name !== without).map(([, bytes]) => bytes));
    return [...box('ftyp', letters('isom')), ...box('moov', full('mvhd', words(0)), box('trak', box('mdia', full('mdhd', words(0, 0, ticks, 0, 0)), box('minf', table)))), ...box('mdat', lengths.flatMap((length, index) => Array.from({ length }, () => index)))];
  };
  const pictures = file([0, 0]).length - sum(lengths);
  return { file: Uint8Array.from(file([pictures, pictures + sum(lengths.slice(0, half))])), pictures };
}

/** The decoders of a browser that knows the codecs which begin like one of `knows`. They hand out pictures in the order in which they show, as many as they are let. Each `keeps` so many to itself until it gets more, or hears that none will come. */
export function createDecoders(knows: readonly string[], keeps = 0) {
  const decoders: Decoder[] = [];
  class Decoder {
    static isConfigSupported({ codec }: VideoDecoderConfig) { return Promise.resolve({ supported: knows.some((begins) => codec.startsWith(begins)), config: { codec } }); }
    state = 'unconfigured';
    /** The pictures that it was given and has not decoded, those that wait for one before them, the next one to hand out, and those that nobody has given back. */
    readonly asked: number[] = [];
    readonly done = new Set<number>();
    next = 0;
    readonly open = new Set<number>();
    /** Whether it decodes whatever it is given at once. */
    keepsUp = false;
    config: VideoDecoderConfig | undefined;
    #kept = keeps;
    readonly #output: (frame: VideoFrame) => void;
    readonly #error: (error: DOMException) => void;
    constructor({ output, error }: VideoDecoderInit) {
      [this.#output, this.#error] = [output, error];
      decoders.push(this);
    }
    configure(config: VideoDecoderConfig) { [this.state, this.config] = ['configured', config]; }
    decode({ timestamp }: EncodedVideoChunk) {
      this.asked.push(timestamp);
      if (this.keepsUp) this.let(Infinity);
    }
    /** Lets it decode so many pictures. */
    let(count: number) {
      for (const timestamp of this.asked.splice(0, count)) this.done.add(timestamp);
      for (; this.done.has(this.next) && this.done.size - this.next > this.#kept; this.next += 1) {
        const timestamp = this.next;
        this.open.add(timestamp);
        this.#output({ timestamp, close: () => { this.open.delete(timestamp); } } as VideoFrame);
      }
    }
    flush() {
      this.#kept = 0;
      this.let(0);
      return Promise.resolve();
    }
    close() { this.state = 'closed'; }
    /** The browser ends it, for a reason of its own. */
    fails(reason: string) {
      this.close();
      this.#error(new DOMException('', reason));
    }
  }
  return { VideoDecoder: Decoder, EncodedVideoChunk: class { constructor(init: EncodedVideoChunkInit) { Object.assign(this, init); } }, decoders };
}
