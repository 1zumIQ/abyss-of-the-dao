import type { Device, Mesh, Texture } from './device';
import { lengthOf, PIPELINES, type Pipeline, type RowName, type TargetName } from './pipelines';
import type { Draw, DrawCall } from './recorder';

/** As many corners as the unit square has. */
const CORNERS = 4;
/** The page rests for no longer than so many milliseconds after a shader. A gap between two frames that is longer was no work of the driver: the page was out of sight. */
const MOST_REST = 500;

/**
 * Has the driver finish shaders before they are needed. Safari does that only as something is drawn with one for the first time, and holds the page up for about a fifth of a second. So each is
 * drawn with once beforehand, where all corners fall on one spot and nothing is to be seen of it. After each of them the page has as long to itself as the driver took.
 */
export function createWarmUp(device: Pick<Device, 'ready' | 'mesh'>, textures: Readonly<Partial<Record<string, Texture>>>, blank: Texture) {
  const warm = new Set<Pipeline>();
  /** Lists that are warm as a whole, in which nothing is looked up any more. */
  const done = new WeakSet<readonly Pipeline[]>();
  /** What is still cold of all that was asked for in this frame. What nobody asks for any longer holds up nothing. */
  let cold: Pipeline[] = [];
  const meshes = new Map<string, Mesh>();
  let next: Pipeline | undefined;
  let [drawnAt, restsUntil]: [number | undefined, number] = [undefined, 0];

  function meshOf(name: Pipeline): Mesh {
    const { vertices, instances }: { vertices: RowName; instances?: RowName } = PIPELINES[name];
    const key = `${vertices} ${instances ?? ''}`;
    const nothing = (row: RowName, count: number) => ({ row, data: new Float32Array(count * lengthOf(row)) });
    const made = meshes.get(key) ?? device.mesh(nothing(vertices, CORNERS), instances && nothing(instances, 1));
    meshes.set(key, made);
    return made;
  }

  return {
    /** Has the driver make what will be drawn with soon, the first of it first. It is told so in every frame until then. */
    ask(names: readonly Pipeline[]) {
      if (done.has(names)) return;
      const rest = names.filter((name) => !warm.has(name));
      if (rest.length === 0) done.add(names);
      else {
        device.ready(...rest);
        cold = cold.concat(rest);
      }
    },
    /** Chooses whose turn it is in this frame. */
    turn(now: number) {
      if (drawnAt !== undefined) [drawnAt, restsUntil] = [undefined, now + Math.min(now - drawnAt, MOST_REST)];
      next = cold.length === 0 || now < restsUntil ? undefined : cold.find((name) => device.ready(name));
      cold = [];
    },
    /** What the one whose turn it is paints on. */
    get on(): TargetName | undefined { return next && PIPELINES[next].on; },
    /** Draws with it in the pass that it is made for. */
    paint(on: TargetName, draw: Draw, now: number) {
      if (!next || PIPELINES[next].on !== on) return;
      const { textures: read, numbers } = PIPELINES[next];
      draw({
        pipeline: next, mesh: meshOf(next),
        textures: Object.fromEntries(read.map((name) => [name, textures[name] ?? blank])),
        numbers: Object.fromEntries(Object.entries(numbers).map(([name, size]) => [name, typeof size === 'number' ? size === 1 ? 0 : Array<number>(size).fill(0) : new Float32Array(size.rows * 4)])),
      } as unknown as DrawCall<Pipeline>);
      warm.add(next);
      [next, drawnAt] = [undefined, now];
    },
  };
}
