/**
 * Writes down what the programs of the deer have to know of the map, out of the map's own code: how long its films are and
 * what they show, how the ground swells and trembles under them, which windows of the land have maps of how it moves, and
 * the numbers that `measures.py` found for the map.
 *
 *     pnpm exec tsx packages/world-map/tooling/deer/known.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CHANGED_MOTION, EYES, FILMED, LANDS, MOTION, SCENES, STANDS_ON, SWELLS, TREMBLES, WONDERS } from '@daoyuan/world-map/ui/tooling';
import { MADE } from '../browser';

const folder = path.join(MADE, 'deer/made');
const { 'wide-e10': west, 'wide-e20': east } = MOTION;
const known = {
  scenes: SCENES, swells: SWELLS, trembles: TREMBLES,
  windows: { 'wide-e10': west, 'wide-e20': east, 'deer-west': CHANGED_MOTION['deer-west'], 'deer-east': CHANGED_MOTION['deer-east'] },
  shows: { films: FILMED, lands: LANDS, standing: STANDS_ON },
  eyes: EYES, outline: WONDERS.deer.changed?.line,
};
mkdirSync(folder, { recursive: true });
writeFileSync(path.join(folder, 'known.json'), `${JSON.stringify(known, null, 2)}\n`);
console.log(`the films are ${Object.values(SCENES).join(', ')} seconds long`);
