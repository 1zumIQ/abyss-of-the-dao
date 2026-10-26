import { readFile } from 'node:fs/promises';
import { loadFixtureManifest, seedTavernFixture } from './fixture';
const [manifest, regex] = process.argv.slice(2);
if (!manifest || !regex) throw new Error('Usage: seed-fixture.ts <isolated fixture.json> <compiled Regex JSON>');
const fixture = await loadFixtureManifest(manifest);
await seedTavernFixture(fixture, JSON.parse(await readFile(regex, 'utf8')));
console.log(`Seeded ${fixture.cards.map((card) => card.version).join(', ')} cards in ${fixture.root}. Reload the isolated Tavern to discover them.`);
