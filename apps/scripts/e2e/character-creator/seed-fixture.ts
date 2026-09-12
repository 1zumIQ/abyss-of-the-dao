import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { loadFixtureManifest, seedTavernFixture } from './fixture';
const [manifest, html] = process.argv.slice(2);
if (!manifest || !html) throw new Error('Usage: seed-fixture.ts <isolated fixture.json> <compiled Regex HTML>');
const fixture = await loadFixtureManifest(manifest);
const raw = await readFile(html, 'utf8');
await seedTavernFixture(fixture, html.endsWith('.json') ? z.record(z.string(), z.json()).parse(JSON.parse(raw)) : raw);
console.log(`Seeded ${fixture.cards.map((card) => card.version).join(', ')} cards in ${fixture.root}. Reload the isolated Tavern to discover them.`);
