import type { Box } from './labels';

/** What React lays over the stage and never moves, as boxes on it: the tools, and the inscription that tells a location. */
export type Overlays = Readonly<{ mini: boolean; tools: readonly Box[]; tale: Box | null }>;

/** Measures what lies beside the stage in the element that holds both, marked `data-overlay`. */
export function overlaysOf(stage: HTMLElement): Overlays {
  const corner = stage.getBoundingClientRect();
  const host = stage.parentElement;
  const boxes = (kind: 'tools' | 'tale') => [...host?.querySelectorAll(`[data-overlay='${kind}']`) ?? []].map((element): Box => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - corner.left + width / 2, y: top - corner.top + height / 2, width, height };
  });
  return { mini: host?.dataset.size === 'mini', tools: boxes('tools'), tale: boxes('tale').at(0) ?? null };
}
