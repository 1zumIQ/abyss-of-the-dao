import type { Device, Mesh, Texture } from './device';
import { lengthOf, PIPELINES, type Pipeline, type RowName, type TargetName } from './pipelines';
import type { Draw, DrawCall } from './recorder';

/** As many corners as the unit square has. */
const CORNERS = 4;

/**
 * Has the driver finish shaders before they are needed. Safari does that only as something is drawn with one for the first time, and holds the page up for about a fifth of a second. So each is
 * drawn with once beforehand, where all corners fall on one spot and nothing is to be seen of it. After each of them the page has as long to itself as the driver took.
 */
export function createWarmUp({ ready, mesh }: Pick<Device, 'ready' | 'mesh'>, textures: Readonly<Partial<Record<string, Texture>>>, blank: Texture) {
  const [waiting, warm] = [new Set<Pipeline>(), new Set<Pipeline>()];
  const meshes = new Map<string, Mesh>();
  let next: Pipeline | undefined;
  let [drawnAt, restsUntil]: [number | undefined, number] = [undefined, 0];

  function meshOf(name: Pipeline): Mesh {
    const { vertices, instances }: { vertices: RowName; instances?: RowName } = PIPELINES[name];
    const key = `${vertices} ${instances ?? ''}`;
    const nothing = (row: RowName, count: number) => ({ row, data: new Float32Array(count * lengthOf(row)) });
    const made = meshes.get(key) ?? mesh(nothing(vertices, CORNERS), instances && nothing(instances, 1));
    meshes.set(key, made);
    return made;
  }

  return {
    /** Takes note of what will be drawn with soon, the first of it first. */
    ask(names: readonly Pipeline[]) {
      for (const name of names) if (!warm.has(name)) waiting.add(name);
    },
    /** Chooses whose turn it is in this frame. */
    turn(now: number) {
      if (drawnAt !== undefined) [drawnAt, restsUntil] = [undefined, now + (now - drawnAt)];
      next = undefined;
      if (now < restsUntil) return;
      for (const name of waiting) {
        if (!ready(name)) continue;
        next = name;
        return;
      }
    },
    /** Draws with it in the pass that it is made for. */
    paint(on: TargetName, draw: Draw, now: number) {
      if (!next || PIPELINES[next].on !== on) return;
      const { textures: read, numbers } = PIPELINES[next];
      draw({
        pipeline: next, mesh: meshOf(next),
        textures: Object.fromEntries(read.map((name) => [name, textures[name] ?? blank])),
        numbers: Object.fromEntries(Object.entries(numbers).map(([name, size]) => [name, typeof size === 'number' ? size === 1 ? 0 : Array<number>(size).fill(0) : new Float32Array(size.rows * 4)])),
      } as unknown as DrawCall<Pipeline>);
      waiting.delete(next);
      warm.add(next);
      [next, drawnAt] = [undefined, now];
    },
  };
}
