import type { Pipeline } from '../device';
import { BAND, OUTLINE, PAINT, PIECE, RING, STILL } from './shaders/cutouts';
import { AIR, BOLT, CORE, CURTAIN, DIAL, FIRE, FURNACE, GLARE, HALO, METEOR, PANEL, PATCHES, RIBBON, SOUL, STAR, STARS, SWORD, TRAIL, VEIN } from './shaders/living';
import { BIRD, BIRDS, SHEET, SHEETS, SPARK, SPARKS } from './shaders/motes';
import { HAZE, SCENE } from './shaders/scene';
import { BEACON, GLOW, PICTURE, RECTANGLE, TILE, WINDOW } from './shaders/tiles';

type Shaders = Readonly<{ vertex: string; fragment: string }>;

const under = <Name extends string>(vertex: string, fragments: Readonly<Record<Name, string>>) => (
  Object.fromEntries(Object.entries<string>(fragments).map(([name, fragment]) => [name, { vertex, fragment }])) as Record<Name, Shaders>
);

export const PIPELINES: Readonly<Record<Pipeline, Shaders>> = {
  ...under(RECTANGLE, { tile: TILE, window: WINDOW, picture: PICTURE, haze: HAZE, scene: SCENE }),
  beacon: { vertex: BEACON, fragment: GLOW },
  ...under(PIECE, { piece: PAINT, pieceMaps: STILL, pieceOutline: OUTLINE }),
  wheel: { vertex: RING, fragment: BAND },
  ...under(PANEL, { ...PATCHES, dial: DIAL, meteor: METEOR, glare: GLARE, soul: SOUL }),
  ...under(RIBBON, { trail: TRAIL, vein: VEIN, air: AIR, halo: HALO, sword: SWORD, furnace: FURNACE }),
  fire: { vertex: CURTAIN, fragment: FIRE },
  star: { vertex: STARS, fragment: STAR },
  bolt: { vertex: BOLT, fragment: CORE },
  spark: { vertex: SPARKS, fragment: SPARK },
  sheet: { vertex: SHEETS, fragment: SHEET },
  bird: { vertex: BIRDS, fragment: BIRD },
};
