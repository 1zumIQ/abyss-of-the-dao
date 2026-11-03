import { startMobileControlsFixture } from '../mobile-controls-server';

const fixture = await startMobileControlsFixture();
process.stdout.write(`Mobile controls fixture: ${fixture.origin}/?preview&locale=zh&wiki=${encodeURIComponent(fixture.wikiOrigin)}\n`);

const shutdown = () => { void fixture.close().then(() => process.exit(0)); };
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
